/**
 * Bridge to native desktop features when running inside the Tauri shell.
 * In a normal browser every function degrades to the web equivalent.
 */
export const isDesktop = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function notify(title: string, body: string): Promise<void> {
  if (isDesktop()) {
    const n = await import("@tauri-apps/plugin-notification");
    let ok = await n.isPermissionGranted();
    if (!ok) ok = (await n.requestPermission()) === "granted";
    if (ok) n.sendNotification({ title, body });
    return;
  }
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") await Notification.requestPermission();
  if (Notification.permission === "granted") new Notification(title, { body, icon: "/icon.png" });
}

export async function notificationsAllowed(): Promise<boolean> {
  if (isDesktop()) return (await import("@tauri-apps/plugin-notification")).isPermissionGranted();
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}

export async function requestNotifications(): Promise<boolean> {
  if (isDesktop()) return (await (await import("@tauri-apps/plugin-notification")).requestPermission()) === "granted";
  if (typeof Notification === "undefined") return false;
  return (await Notification.requestPermission()) === "granted";
}

/** Listens for the global quick-capture shortcut / tray item emitted by the Rust side. */
export async function onDesktopEvent(name: "quick-capture" | "open-route", fn: (payload: string | null) => void): Promise<() => void> {
  if (!isDesktop()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string | null>(name, (e) => fn(e.payload));
}

/** Native file drops (Tauri gives paths; we read the bytes through the shell). */
export async function onNativeFileDrop(fn: (files: File[]) => void): Promise<() => void> {
  if (!isDesktop()) return () => undefined;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  const { invoke } = await import("@tauri-apps/api/core");
  return getCurrentWebview().onDragDropEvent(async (e) => {
    if (e.payload.type !== "drop") return;
    const files: File[] = [];
    for (const path of e.payload.paths) {
      const bytes = await invoke<number[]>("read_dropped_file", { path });
      const name = path.split(/[\\/]/).pop() ?? "file";
      files.push(new File([new Uint8Array(bytes)], name, { type: guessMime(name) }));
    }
    if (files.length) fn(files);
  });
}

export function guessMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
    m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm",
  };
  return map[ext] ?? "application/octet-stream";
}

/** Opens a URL in the system browser/viewer (Tauri blocks window.open). */
export async function openExternal(url: string): Promise<void> {
  if (isDesktop()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else window.open(url, "_blank", "noopener");
}

/** Desktop keeps the offline store as a file in the app data folder (no browser storage quota). */
export const desktopStore = {
  async load(key: string): Promise<string | null> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string | null>("load_store", { key });
  },
  async save(key: string, json: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("save_store", { key, json });
  },
  async remove(key: string): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("delete_store", { key });
  },
};
