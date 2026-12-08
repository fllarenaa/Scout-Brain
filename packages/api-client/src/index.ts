import type {
  AIProviderInfo,
  AuthResponse,
  AuthTokens,
  ChatMessage,
  ChatRequest,
  ChatStreamEvent,
  Conversation,
  FileRecord,
  HealthResponse,
  SearchHit,
  SyncPullResponse,
  SyncPushRequest,
  SyncPushResponse,
  TranscriptionResponse,
  UploadResponse,
  User,
  UserSettings,
} from "@scout/types";

export interface TokenStore {
  get(): Promise<AuthTokens | null> | AuthTokens | null;
  set(tokens: AuthTokens): Promise<void> | void;
  clear(): Promise<void> | void;
}

export interface ClientOptions {
  baseUrl: string | (() => string);
  tokens: TokenStore;
  /** Custom fetch (e.g. `expo/fetch` for streaming on React Native). */
  fetch?: typeof fetch;
  /** Called when refresh fails and the user must sign in again. */
  onAuthLost?: () => void;
  timeoutMs?: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Network-level failure (offline, DNS, timeout). Sync treats these as retryable. */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkError";
  }
}

export function isRetryable(err: unknown): boolean {
  return err instanceof NetworkError || (err instanceof ApiError && (err.status >= 500 || err.status === 429 || err.status === 408));
}

type Json = Record<string, unknown> | unknown[];

export function createApiClient(opts: ClientOptions) {
  const doFetch: typeof fetch = opts.fetch ?? ((...a) => globalThis.fetch(...a));
  const base = () => (typeof opts.baseUrl === "function" ? opts.baseUrl() : opts.baseUrl).replace(/\/+$/, "");
  let refreshing: Promise<AuthTokens | null> | null = null;

  async function raw(path: string, init: RequestInit = {}, timeoutMs = opts.timeoutMs ?? 30_000): Promise<Response> {
    const ctrl = new AbortController();
    const outer = init.signal;
    if (outer) {
      if (outer.aborted) ctrl.abort();
      else outer.addEventListener("abort", () => ctrl.abort(), { once: true });
    }
    const timer = timeoutMs > 0 ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await doFetch(`${base()}${path}`, { ...init, signal: ctrl.signal });
    } catch (e) {
      if (outer?.aborted) throw e;
      throw new NetworkError(e instanceof Error ? e.message : "Network request failed");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function refresh(): Promise<AuthTokens | null> {
    if (!refreshing) {
      refreshing = (async () => {
        const current = await opts.tokens.get();
        if (!current) return null;
        const res = await raw("/auth/refresh", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        });
        if (!res.ok) {
          if (res.status === 401) {
            await opts.tokens.clear();
            opts.onAuthLost?.();
          }
          return null;
        }
        const body = (await res.json()) as { tokens: AuthTokens };
        await opts.tokens.set(body.tokens);
        return body.tokens;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function authHeader(): Promise<Record<string, string>> {
    let t = await opts.tokens.get();
    if (t && t.expiresAt - Date.now() < 30_000) t = await refresh();
    return t ? { authorization: `Bearer ${t.accessToken}` } : {};
  }

  /** Authenticated request with one transparent refresh-and-retry on 401. */
  async function authed(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
    const send = async () => raw(path, { ...init, headers: { ...(init.headers as Record<string, string>), ...(await authHeader()) } }, timeoutMs);
    let res = await send();
    if (res.status === 401 && (await opts.tokens.get())) {
      const t = await refresh();
      if (t) res = await send();
    }
    return res;
  }

  async function parse<T>(res: Response): Promise<T> {
    if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
    let message = `${res.status} ${res.statusText}`;
    let code: string | undefined;
    try {
      const b = (await res.json()) as { error?: string; message?: string; code?: string };
      message = b.message ?? b.error ?? message;
      code = b.code;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status, code);
  }

  const json = <T>(method: string, path: string, body?: Json, auth = true) =>
    (auth ? authed : raw)(path, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then((r) => parse<T>(r));

  return {
    baseUrl: base,

    health: () => json<HealthResponse>("GET", "/health", undefined, false),

    auth: {
      async register(input: { email: string; password: string; name: string }) {
        const r = await json<AuthResponse>("POST", "/auth/register", input, false);
        await opts.tokens.set(r.tokens);
        return r;
      },
      async login(input: { email: string; password: string }) {
        const r = await json<AuthResponse>("POST", "/auth/login", input, false);
        await opts.tokens.set(r.tokens);
        return r;
      },
      async logout() {
        const t = await opts.tokens.get();
        if (t) await json("POST", "/auth/logout", { refreshToken: t.refreshToken }, false).catch(() => undefined);
        await opts.tokens.clear();
      },
      me: () => json<{ user: User }>("GET", "/auth/me").then((r) => r.user),
      updateSettings: (patch: Partial<UserSettings> & { name?: string }) =>
        json<{ user: User }>("PATCH", "/auth/me", patch).then((r) => r.user),
      isSignedIn: async () => !!(await opts.tokens.get()),
    },

    sync: {
      push: (req: SyncPushRequest) => json<SyncPushResponse>("POST", "/sync/push", req as unknown as Json),
      pull: (cursor: number, limit = 500) => json<SyncPullResponse>("GET", `/sync/pull?cursor=${cursor}&limit=${limit}`),
    },

    search: (q: string, limit = 20) =>
      json<{ hits: SearchHit[] }>("GET", `/search?q=${encodeURIComponent(q)}&limit=${limit}`).then((r) => r.hits),

    ai: {
      providers: () => json<{ providers: AIProviderInfo[] }>("GET", "/ai/providers").then((r) => r.providers),
      conversations: () => json<{ conversations: Conversation[] }>("GET", "/ai/conversations").then((r) => r.conversations),
      messages: (conversationId: string) =>
        json<{ messages: ChatMessage[] }>("GET", `/ai/conversations/${conversationId}/messages`).then((r) => r.messages),
      deleteConversation: (id: string) => json<void>("DELETE", `/ai/conversations/${id}`),

      /**
       * Streams a chat completion over SSE. Falls back to buffered parsing when the
       * platform fetch has no readable body stream (older React Native).
       */
      async chat(req: ChatRequest, onEvent: (e: ChatStreamEvent) => void, signal?: AbortSignal): Promise<ChatMessage | null> {
        const res = await authed(
          "/ai/chat",
          { method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify(req), signal },
          0,
        );
        if (!res.ok) await parse(res);
        let final: ChatMessage | null = null;
        const handle = (e: ChatStreamEvent) => {
          if (e.type === "done") final = e.message;
          onEvent(e);
        };
        const reader = res.body && typeof res.body.getReader === "function" ? res.body.getReader() : null;
        if (!reader) {
          parseSse(await res.text(), handle);
          return final;
        }
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const cut = buf.lastIndexOf("\n\n");
          if (cut >= 0) {
            parseSse(buf.slice(0, cut + 2), handle);
            buf = buf.slice(cut + 2);
          }
        }
        if (buf.trim()) parseSse(buf, handle);
        return final;
      },

      /** Short daily briefing of tasks and deadlines; `ai` asks the configured model to phrase it. */
      summary: (ai = false) => json<{ summary: string; provider: string }>("GET", `/ai/summary${ai ? "?ai=1" : ""}`),

      async transcribe(form: FormData) {
        const res = await authed("/ai/transcribe", { method: "POST", body: form }, 120_000);
        return parse<TranscriptionResponse>(res);
      },
    },

    files: {
      async upload(form: FormData) {
        const res = await authed("/files", { method: "POST", body: form }, 180_000);
        return parse<UploadResponse & { warnings?: string[] }>(res);
      },
      list: () => json<{ files: FileRecord[] }>("GET", "/files").then((r) => r.files),
      get: (id: string) => json<{ file: FileRecord }>("GET", `/files/${id}`).then((r) => r.file),
      /** Returns a short-lived signed URL usable without headers (images, PDF viewers). */
      signedUrl: (id: string) =>
        json<{ url: string }>("POST", `/files/${id}/link`).then((r) => `${base()}${r.url}`),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** Parses a chunk of Server-Sent Events text (complete events only). */
export function parseSse(text: string, onEvent: (e: ChatStreamEvent) => void): void {
  for (const block of text.split("\n\n")) {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data) continue;
    try {
      onEvent(JSON.parse(data) as ChatStreamEvent);
    } catch {
      /* ignore malformed event */
    }
  }
}
