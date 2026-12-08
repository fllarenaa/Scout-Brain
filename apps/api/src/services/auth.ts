import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import type { AuthTokens, User, UserSettings } from "@scout/types";
import type { Db, Queryable } from "../db";

const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_MS = 60 * 24 * 3600 * 1000;

export const DEFAULT_SETTINGS: UserSettings = { aiProvider: null, aiModel: null, dailySummary: false, reminderLeadMinutes: 30 };

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  settings: Partial<UserSettings>;
  created_at: Date | string;
}

const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();

export function toUser(r: UserRow): User {
  return { id: r.id, email: r.email, name: r.name, createdAt: iso(r.created_at), settings: { ...DEFAULT_SETTINGS, ...r.settings } };
}

let DUMMY_HASH: string | undefined;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export class AuthService {
  constructor(
    private db: Db,
    private secret: Uint8Array,
  ) {}

  hashPassword(pw: string) {
    return bcrypt.hash(pw, 11);
  }

  async findByEmail(email: string) {
    const { rows } = await this.db.query<UserRow>("SELECT * FROM users WHERE email = $1", [email]);
    return rows[0] ?? null;
  }

  async getUser(id: string): Promise<User | null> {
    const { rows } = await this.db.query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
    return rows[0] ? toUser(rows[0]) : null;
  }

  async register(email: string, password: string, name: string): Promise<User> {
    const id = randomUUID();
    const hash = await this.hashPassword(password);
    const { rows } = await this.db.query<UserRow>(
      "INSERT INTO users(id, email, name, password_hash, settings) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING RETURNING *",
      [id, email, name, hash, JSON.stringify(DEFAULT_SETTINGS)],
    );
    if (!rows[0]) throw Object.assign(new Error("An account with this email already exists."), { statusCode: 409, code: "EMAIL_TAKEN" });
    return toUser(rows[0]);
  }

  async verify(email: string, password: string): Promise<User | null> {
    const row = await this.findByEmail(email);
    // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
    const ok = await bcrypt.compare(password, row?.password_hash ?? (DUMMY_HASH ??= bcrypt.hashSync("timing-equalizer", 11)));
    return row && ok ? toUser(row) : null;
  }

  async updateSettings(userId: string, patch: Partial<UserSettings> & { name?: string }): Promise<User> {
    const { name, ...settings } = patch;
    const { rows } = await this.db.query<UserRow>(
      `UPDATE users SET settings = settings || $2::jsonb, name = COALESCE($3, name) WHERE id = $1 RETURNING *`,
      [userId, JSON.stringify(settings), name ?? null],
    );
    if (!rows[0]) throw Object.assign(new Error("User not found"), { statusCode: 404 });
    return toUser(rows[0]);
  }

  async issueTokens(userId: string, userAgent: string | undefined, q: Queryable = this.db): Promise<AuthTokens> {
    const expiresAt = Date.now() + ACCESS_TTL_S * 1000;
    const accessToken = await new SignJWT({ typ: "access" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt / 1000))
      .sign(this.secret);
    const refreshToken = randomBytes(32).toString("base64url");
    await q.query("INSERT INTO refresh_tokens(id, user_id, token_hash, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5)", [
      randomUUID(),
      userId,
      sha(refreshToken),
      userAgent?.slice(0, 300) ?? null,
      new Date(Date.now() + REFRESH_TTL_MS).toISOString(),
    ]);
    return { accessToken, refreshToken, expiresAt };
  }

  /** Rotates a refresh token. Re-use of a revoked token revokes the whole family (theft detection). */
  async refresh(refreshToken: string, userAgent?: string): Promise<{ user: User; tokens: AuthTokens } | null> {
    return this.db.tx(async (q) => {
      const { rows } = await q.query<{ id: string; user_id: string; expires_at: Date | string; revoked_at: Date | string | null }>(
        "SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE",
        [sha(refreshToken)],
      );
      const row = rows[0];
      if (!row) return null;
      if (row.revoked_at) {
        await q.query("UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [row.user_id]);
        return null;
      }
      if (new Date(row.expires_at).getTime() < Date.now()) return null;
      await q.query("UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1", [row.id]);
      const { rows: users } = await q.query<UserRow>("SELECT * FROM users WHERE id = $1", [row.user_id]);
      if (!users[0]) return null;
      return { user: toUser(users[0]), tokens: await this.issueTokens(row.user_id, userAgent, q) };
    });
  }

  async revoke(refreshToken: string) {
    await this.db.query("UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [sha(refreshToken)]);
  }

  async verifyAccess(token: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.secret, { algorithms: ["HS256"] });
      return payload.typ === "access" && typeof payload.sub === "string" ? payload.sub : null;
    } catch {
      return null;
    }
  }

  /** Short-lived token for opening a file without auth headers (image/PDF viewers). */
  async fileToken(userId: string, fileId: string): Promise<string> {
    return new SignJWT({ typ: "file", fid: fileId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(this.secret);
  }

  async verifyFileToken(token: string, fileId: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.secret, { algorithms: ["HS256"] });
      return payload.typ === "file" && payload.fid === fileId && typeof payload.sub === "string" ? payload.sub : null;
    } catch {
      return null;
    }
  }
}
