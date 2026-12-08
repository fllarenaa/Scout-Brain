"use client";
import { AlertTriangle, Check, LogOut, Monitor, Moon, RefreshCw, Sun, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { timeAgo } from "@scout/core";
import type { ConflictNotice } from "@scout/sync-engine";
import type { AIProviderInfo } from "@scout/types";
import { SyncIndicator } from "@/components/sync-indicator";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge, Kbd } from "@/components/ui/misc";
import { isDesktop, notificationsAllowed, requestNotifications } from "@/lib/desktop";
import { useScout, useSyncStatus } from "@/lib/scout";
import { cn, safeLocal } from "@/lib/utils";

export default function SettingsPage() {
  const { user, api, engine, server, health, setUser, signOut } = useScout();
  const status = useSyncStatus();
  const router = useRouter();
  const [name, setName] = useState(user?.name ?? "");
  const [providers, setProviders] = useState<AIProviderInfo[] | null>(null);
  const [conflicts, setConflicts] = useState<ConflictNotice[]>([]);
  const [theme, setTheme] = useState(() => safeLocal("scout.theme") ?? "system");
  const [notif, setNotif] = useState<boolean | null>(null);

  useEffect(() => void api.ai.providers().then(setProviders).catch(() => setProviders([])), [api]);
  useEffect(() => void engine?.conflicts().then(setConflicts), [engine, status.conflicts]);
  useEffect(() => void notificationsAllowed().then(setNotif), []);

  function applyTheme(t: string) {
    setTheme(t);
    safeLocal("scout.theme", t);
    const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  }

  async function save(patch: Parameters<typeof api.auth.updateSettings>[0]) {
    try {
      setUser(await api.auth.updateSettings(patch));
      toast.success("Saved");
    } catch (e) {
      toast.error("Couldn't save", { description: (e as Error).message });
    }
  }

  if (!user) return null;
  return (
    <div className="mx-auto max-w-2xl space-y-12 px-6 py-10 md:px-10">
      <h1 className="text-[24px] font-semibold tracking-tight">Settings</h1>

      <Section title="Profile">
        <div className="flex items-end gap-3">
          <div className="flex-1"><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <Button onClick={() => void save({ name })} disabled={!name.trim() || name === user.name}>Save</Button>
        </div>
        <p className="mt-2 text-[12.5px] text-muted">Signed in as {user.email} · server {server}</p>
      </Section>

      <Section title="Appearance">
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: "light", label: "Light", icon: <Sun /> },
            { id: "dark", label: "Dark", icon: <Moon /> },
            { id: "system", label: "System", icon: <Monitor /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => applyTheme(t.id)}
              className={cn("flex items-center justify-center gap-2 rounded-md border py-2.5 text-[13px] [&_svg]:size-4", theme === t.id ? "border-accent bg-accent-soft text-accent" : "border-border text-muted hover:text-fg")}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Sync" id="conflicts">
        <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3">
          <div>
            <SyncIndicator />
            <p className="ml-2 mt-1 text-[12px] text-subtle">Last synced {timeAgo(status.lastSyncedAt)} · {status.pending} change(s) waiting</p>
            {status.lastError && <p className="ml-2 mt-1 text-[12px] text-danger">{status.lastError}</p>}
          </div>
          <Button size="sm" onClick={() => void engine?.sync()}><RefreshCw /> Sync now</Button>
        </div>
        {conflicts.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-[12.5px] text-muted">Conflicts are resolved automatically without losing data. Review them here:</p>
            {conflicts.map((c) => (
              <div key={c.id} className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="min-w-0 flex-1 text-[13px]">
                  <p className="font-medium">{c.title}</p>
                  <p className="mt-0.5 text-muted">{c.detail}</p>
                  <div className="mt-1.5 flex gap-3 text-[12px]">
                    <Link className="text-accent" href={c.entity === "note" ? `/notes/?id=${c.recordId}` : c.entity === "task" ? `/tasks/?id=${c.recordId}` : `/projects/?id=${c.recordId}`}>Open current</Link>
                    {c.copyId && <Link className="text-accent" href={c.entity === "note" ? `/notes/?id=${c.copyId}` : c.entity === "task" ? `/tasks/?id=${c.copyId}` : `/projects/?id=${c.copyId}`}>Open your copy</Link>}
                    <span className="text-subtle">{timeAgo(c.at)}</span>
                  </div>
                </div>
                <button aria-label="Dismiss" onClick={() => void engine?.dismissConflict(c.id)} className="text-subtle hover:text-fg"><X className="size-4" /></button>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title="AI assistant">
        <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
          Providers are configured on the server (<code className="font-mono text-[12px]">apps/api/.env</code>), so API keys never reach your devices. Every app uses the same configuration.
        </p>
        <div className="rounded-lg border border-border bg-surface">
          {providers === null ? (
            <p className="px-4 py-3 text-[13px] text-muted">Checking providers…</p>
          ) : (
            providers.map((p) => (
              <div key={p.id} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">{p.label}</span>
                  <span className="text-[12px] text-subtle">{p.configured ? `Model: ${p.defaultModel}` : "Not configured"}{p.local ? " · runs locally, free" : ""}</span>
                </span>
                {p.configured ? (p.reachable === false ? <Badge tone="danger">unreachable</Badge> : <Badge tone="success"><Check className="size-3" /> ready</Badge>) : <Badge>off</Badge>}
              </div>
            ))
          )}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label>Preferred provider</Label>
            <Select value={user.settings.aiProvider ?? ""} onChange={(e) => void save({ aiProvider: (e.target.value || null) as never, aiModel: null })}>
              <option value="">Automatic (first available)</option>
              {providers?.filter((p) => p.configured).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Model</Label>
            <Select value={user.settings.aiModel ?? ""} onChange={(e) => void save({ aiModel: e.target.value || null })} disabled={!user.settings.aiProvider}>
              <option value="">Provider default</option>
              {providers?.find((p) => p.id === user.settings.aiProvider)?.models.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-subtle">Voice transcription: {health?.transcription ? "available" : "not configured"} · Document OCR: {health?.ocr ? "available" : "off"}</p>
      </Section>

      <Section title="Notifications">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px]">{isDesktop() ? "Desktop" : "Browser"} notifications</span>
            {notif ? <Badge tone="success">allowed</Badge> : <Button size="sm" onClick={async () => setNotif(await requestNotifications())}>Allow</Button>}
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[13.5px]">Remind me before tasks are due</span>
            <Select className="w-40" value={user.settings.reminderLeadMinutes} onChange={(e) => void save({ reminderLeadMinutes: Number(e.target.value) })}>
              {[0, 10, 30, 60, 120, 1440].map((m) => <option key={m} value={m}>{m === 0 ? "At due time" : m < 60 ? `${m} minutes` : m === 1440 ? "1 day" : `${m / 60} hour(s)`}</option>)}
            </Select>
          </div>
          <label className="flex items-center justify-between">
            <span className="text-[13.5px]">AI morning summary on mobile</span>
            <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={user.settings.dailySummary} onChange={(e) => void save({ dailySummary: e.target.checked })} />
          </label>
        </div>
      </Section>

      <Section title="Keyboard shortcuts">
        <div className="grid grid-cols-2 gap-y-2 text-[13px]">
          {[
            ["Search everything", "Ctrl K  or  /"],
            ["Quick capture", "Ctrl J"],
            ["New task", "Ctrl Shift T"],
            ["Go to Home / Assistant / Notes / Tasks / Projects", "g h · g a · g n · g t · g p"],
            ["Save in capture", "Ctrl Enter"],
            ...(isDesktop() ? [["Quick capture from anywhere (desktop)", "Ctrl Shift Space"]] : []),
          ].map(([label, keys]) => (
            <div key={label} className="contents">
              <span className="text-muted">{label}</span>
              <span className="flex flex-wrap gap-1">{keys!.split("  ").map((k) => <Kbd key={k}>{k}</Kbd>)}</span>
            </div>
          ))}
        </div>
      </Section>

      <Button
        variant="danger"
        onClick={async () => {
          if (status.pending && !confirm(`${status.pending} change(s) haven't synced yet and will be lost on this device. Sign out anyway?`)) return;
          await signOut();
          router.replace("/login/");
        }}
      >
        <LogOut /> Sign out
      </Button>
    </div>
  );
}

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id}>
      <h2 className="mb-4 text-[13px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}
