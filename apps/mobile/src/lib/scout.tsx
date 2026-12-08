import NetInfo from "@react-native-community/netinfo";
import Constants from "expo-constants";
import { fetch as expoFetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import Storage from "expo-sqlite/kv-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import { createApiClient, type ApiClient } from "@scout/api-client";
import { uuid } from "@scout/core";
import { SyncEngine } from "@scout/sync-engine";
import type { AuthTokens, EntityMap, HealthResponse, Project, SyncEntity, SyncStatus, Task, User } from "@scout/types";
import { drainUploads } from "./files";
import { rescheduleReminders, scheduleMorningSummary } from "./notifications";
import { openSqliteStore } from "./sqlite-store";

const K = { server: "scout.server", user: "scout.user", device: "scout.deviceId", tokens: "scout.tokens" };

export function defaultServer(): string {
  return Storage.getItemSync(K.server) || (Constants.expoConfig?.extra?.apiUrl as string | undefined) || process.env.EXPO_PUBLIC_API_URL || "http://192.168.0.10:4000";
}

/**
 * expo/fetch supports streamed response bodies (needed for AI streaming). RN's built-in fetch
 * handles multipart uploads of local files ({ uri, name, type }), so uploads use that.
 */
const hybridFetch: typeof fetch = (input, init) =>
  init?.body instanceof FormData ? globalThis.fetch(input, init) : (expoFetch(input as string, init as never) as unknown as Promise<Response>);

interface ScoutCtx {
  api: ApiClient;
  engine: SyncEngine | null;
  user: User | null;
  ready: boolean;
  server: string;
  health: HealthResponse | null;
  online: boolean;
  setServer(url: string): void;
  signIn(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  setUser(u: User): void;
}

const Ctx = createContext<ScoutCtx | null>(null);

export function ScoutProvider({ children }: { children: ReactNode }) {
  const serverRef = useRef(defaultServer());
  const [server, setServerState] = useState(serverRef.current);
  const tokensRef = useRef<AuthTokens | null>(null);
  const [user, setUserState] = useState<User | null>(null);
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [online, setOnline] = useState(true);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: () => serverRef.current,
        fetch: hybridFetch,
        tokens: {
          get: () => tokensRef.current,
          set: async (t) => {
            tokensRef.current = t;
            await SecureStore.setItemAsync(K.tokens, JSON.stringify(t));
          },
          clear: async () => {
            tokensRef.current = null;
            await SecureStore.deleteItemAsync(K.tokens);
          },
        },
        onAuthLost: () => {
          Storage.removeItemSync(K.user);
          setUserState(null);
        },
      }),
    [],
  );

  const startEngine = useCallback(
    async (u: User) => {
      let deviceId = Storage.getItemSync(K.device);
      if (!deviceId) {
        deviceId = `${Platform.OS}-${uuid()}`;
        Storage.setItemSync(K.device, deviceId);
      }
      const store = await openSqliteStore(`scout-${u.id}.db`);
      const e = new SyncEngine({ store, api, deviceId, deviceLabel: Platform.OS === "ios" ? "iPhone" : "Android" });
      e.start(30_000);
      setEngine((prev) => {
        prev?.stop();
        return e;
      });
    },
    [api],
  );

  // Boot: restore session from secure storage; the app works offline with cached data.
  useEffect(() => {
    (async () => {
      const raw = await SecureStore.getItemAsync(K.tokens);
      tokensRef.current = raw ? (JSON.parse(raw) as AuthTokens) : null;
      const cached = Storage.getItemSync(K.user);
      if (cached && tokensRef.current) {
        const u = JSON.parse(cached) as User;
        setUserState(u);
        await startEngine(u);
        api.auth
          .me()
          .then((fresh) => {
            setUserState(fresh);
            Storage.setItemSync(K.user, JSON.stringify(fresh));
          })
          .catch(() => undefined);
      }
      setReady(true);
    })();
  }, [api, startEngine]);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
  }, [api, server, user]);

  // Connectivity and foreground → sync.
  useEffect(() => {
    if (!engine) return;
    const offNet = NetInfo.addEventListener((s) => {
      const up = !!s.isConnected && s.isInternetReachable !== false;
      setOnline(up);
      if (up) {
        engine.notifyOnline();
        void drainUploads(api, engine);
      } else engine.notifyOffline();
    });
    const offApp = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        void engine.sync();
        void drainUploads(api, engine);
      }
    });
    return () => {
      offNet();
      offApp.remove();
      engine.stop();
    };
  }, [engine, api]);

  // Keep on-device reminders in step with tasks/projects (including changes from other devices).
  useEffect(() => {
    if (!engine || !user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        const [tasks, projects] = await Promise.all([engine.list("task"), engine.list("project")]);
        await rescheduleReminders(tasks as Task[], projects as Project[], user.settings.reminderLeadMinutes).catch(() => undefined);
      }, 1500);
    };
    run();
    const off = engine.onData((set) => (set.has("task") || set.has("project")) && run());
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [engine, user]);

  // Optional AI morning summary (prepared while online, delivered at 08:00 by the OS).
  useEffect(() => {
    if (!user) return;
    if (!user.settings.dailySummary) {
      void scheduleMorningSummary(null).catch(() => undefined);
      return;
    }
    api.ai
      .summary(true)
      .then((s) => scheduleMorningSummary(s.summary))
      .catch(() => undefined);
  }, [api, user]);

  const afterAuth = useCallback(
    async (u: User) => {
      Storage.setItemSync(K.user, JSON.stringify(u));
      setUserState(u);
      await startEngine(u);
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
    online,
    setServer(url) {
      const clean = url.trim().replace(/\/+$/, "");
      serverRef.current = clean;
      Storage.setItemSync(K.server, clean);
      setServerState(clean);
    },
    async signIn(email, password) {
      await afterAuth((await api.auth.login({ email, password })).user);
    },
    async register(name, email, password) {
      await afterAuth((await api.auth.register({ name, email, password })).user);
    },
    async signOut() {
      await api.auth.logout();
      await engine?.reset();
      await scheduleMorningSummary(null).catch(() => undefined);
      Storage.removeItemSync(K.user);
      setEngine(null);
      setUserState(null);
    },
    setUser(u) {
      Storage.setItemSync(K.user, JSON.stringify(u));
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
