"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createApiClient, type ApiClient } from "@scout/api-client";
import { reminderTime, uuid } from "@scout/core";
import { createMemoryStore, SyncEngine } from "@scout/sync-engine";
import type { AuthTokens, EntityMap, HealthResponse, SyncEntity, SyncStatus, Task, User } from "@scout/types";
import { desktopStore, isDesktop, notify } from "./desktop";
import { safeLocal } from "./utils";

const K = {
  server: "scout.server",
  tokens: "scout.tokens",
  user: "scout.user",
  device: "scout.deviceId",
  store: (uid: string) => `scout.store.${uid}`,
  notified: "scout.notified",
};

export function defaultServer(): string {
  const saved = safeLocal(K.server);
  if (saved) return saved;
  if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== "undefined" && !isDesktop() && window.location.port !== "3000" && window.location.protocol.startsWith("http"))
    return window.location.origin; // web build served by the API itself
  return "http://localhost:4000";
}

interface ScoutCtx {
  api: ApiClient;
  engine: SyncEngine | null;
  user: User | null;
  ready: boolean;
  server: string;
  health: HealthResponse | null;
  setServer(url: string): void;
  signIn(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  setUser(u: User): void;
}

const Ctx = createContext<ScoutCtx | null>(null);

export function ScoutProvider({ children }: { children: ReactNode }) {
  const [server, setServerState] = useState<string>("http://localhost:4000");
  const serverRef = useRef(server);
  const [user, setUserState] = useState<User | null>(null);
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: () => serverRef.current,
        tokens: {
          get: () => {
            const raw = safeLocal(K.tokens);
            return raw ? (JSON.parse(raw) as AuthTokens) : null;
          },
          set: (t) => void safeLocal(K.tokens, JSON.stringify(t)),
          clear: () => void safeLocal(K.tokens, null),
        },
        onAuthLost: () => {
          safeLocal(K.user, null);
          setUserState(null);
        },
      }),
    [],
  );

  const startEngine = useCallback(
    async (u: User) => {
      let deviceId = safeLocal(K.device);
      if (!deviceId) deviceId = safeLocal(K.device, `${isDesktop() ? "desktop" : "web"}-${uuid()}`)!;
      const key = `store-${u.id}`;
      const store = isDesktop()
        ? createMemoryStore({ load: ((raw) => () => raw)(await desktopStore.load(key).catch(() => null)), save: (json) => void desktopStore.save(key, json).catch(() => undefined) })
        : createMemoryStore({ load: () => safeLocal(K.store(u.id)), save: (json) => void safeLocal(K.store(u.id), json) });
      const e = new SyncEngine({ store, api, deviceId, deviceLabel: isDesktop() ? "Desktop" : "Web" });
      e.start(20_000);
      setEngine((prev) => {
        prev?.stop();
        return e;
      });
    },
    [api],
  );

  // Boot: restore server + session, then verify the session in the background (works offline).
  useEffect(() => {
    const s = defaultServer();
    serverRef.current = s;
    setServerState(s);
    const cached = safeLocal(K.user);
    if (cached && safeLocal(K.tokens)) {
      const u = JSON.parse(cached) as User;
      setUserState(u);
      void startEngine(u);
      api.auth
        .me()
        .then((fresh) => {
          setUserState(fresh);
          safeLocal(K.user, JSON.stringify(fresh));
        })
        .catch(() => undefined);
    }
    setReady(true);
  }, [api, startEngine]);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, [api, server, user]);

  // Connectivity → sync engine.
  useEffect(() => {
    if (!engine) return;
    const on = () => engine.notifyOnline();
    const off = () => engine.notifyOffline();
    const vis = () => document.visibilityState === "visible" && void engine.sync();
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      document.removeEventListener("visibilitychange", vis);
      engine.stop();
    };
  }, [engine]);

  // Task reminders while the app (or the desktop tray app) is running.
  useEffect(() => {
    if (!engine || !user) return;
    const check = async () => {
      const notified = new Set<string>(JSON.parse(safeLocal(K.notified) ?? "[]") as string[]);
      const tasks = (await engine.list("task")) as Task[];
      const now = Date.now();
      for (const t of tasks) {
        const at = reminderTime(t, user.settings.reminderLeadMinutes);
        const key = `${t.id}@${at?.toISOString()}`;
        if (!at || notified.has(key) || at.getTime() > now || now - at.getTime() > 3_600_000) continue;
        notified.add(key);
        await notify(t.dueAt ? "Task due soon" : "Reminder", t.title);
      }
      safeLocal(K.notified, JSON.stringify([...notified].slice(-500)));
    };
    void check();
    const id = setInterval(() => void check(), 30_000);
    return () => clearInterval(id);
  }, [engine, user]);

  const afterAuth = useCallback(
    (u: User) => {
      safeLocal(K.user, JSON.stringify(u));
      setUserState(u);
      void startEngine(u);
    },
    [startEngine],
  );

  const value: ScoutCtx = {
    api,
    engine,
    user,
    ready,
    server,
    health,
    setServer(url) {
      const clean = url.trim().replace(/\/+$/, "");
      serverRef.current = clean;
      safeLocal(K.server, clean);
      setServerState(clean);
    },
    async signIn(email, password) {
      afterAuth((await api.auth.login({ email, password })).user);
    },
    async register(name, email, password) {
      afterAuth((await api.auth.register({ name, email, password })).user);
    },
    async signOut() {
      await api.auth.logout();
      if (engine && user) {
        await engine.reset();
        safeLocal(K.store(user.id), null);
        if (isDesktop()) await desktopStore.remove(`store-${user.id}`).catch(() => undefined);
      }
      safeLocal(K.user, null);
      setEngine(null);
      setUserState(null);
    },
    setUser(u) {
      safeLocal(K.user, JSON.stringify(u));
      setUserState(u);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useScout(): ScoutCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useScout outside ScoutProvider");
  return c;
}

/** Live list of records of one entity, re-rendering on local edits and sync. */
export function useRecords<E extends SyncEntity>(entity: E): { items: EntityMap[E][]; loading: boolean } {
  const { engine } = useScout();
  const [items, setItems] = useState<EntityMap[E][]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!engine) return;
    let alive = true;
    const load = () =>
      engine.list(entity).then((r) => {
        if (alive) {
          setItems(r);
          setLoading(false);
        }
      });
    void load();
    const off = engine.onData((set) => set.has(entity) && void load());
    return () => {
      alive = false;
      off();
    };
  }, [engine, entity]);
  return { items, loading };
}

const idle: SyncStatus = { state: "idle", pending: 0, lastSyncedAt: null, lastError: null, conflicts: 0 };

export function useSyncStatus(): SyncStatus {
  const { engine } = useScout();
  return useSyncExternalStore(
    (cb) => engine?.subscribe(cb) ?? (() => undefined),
    () => engine?.status ?? idle,
    () => idle,
  );
}
