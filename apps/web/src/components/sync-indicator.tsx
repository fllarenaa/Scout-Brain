"use client";
import { AlertTriangle, Check, CloudOff, RefreshCw } from "lucide-react";
import Link from "next/link";
import { timeAgo } from "@scout/core";
import { useScout, useSyncStatus } from "@/lib/scout";
import { cn } from "@/lib/utils";

export function SyncIndicator({ compact }: { compact?: boolean }) {
  const s = useSyncStatus();
  const { engine } = useScout();
  const { icon, label, tone } =
    s.state === "syncing"
      ? { icon: <RefreshCw className="size-3.5 animate-spin" />, label: "Syncing…", tone: "text-muted" }
      : s.state === "offline"
        ? { icon: <CloudOff className="size-3.5" />, label: s.pending ? `Offline · ${s.pending} pending` : "Offline", tone: "text-warning" }
        : s.state === "error"
          ? { icon: <AlertTriangle className="size-3.5" />, label: "Sync error", tone: "text-danger" }
          : s.pending
            ? { icon: <RefreshCw className="size-3.5" />, label: `${s.pending} pending`, tone: "text-muted" }
            : { icon: <Check className="size-3.5" />, label: `Synced ${timeAgo(s.lastSyncedAt)}`, tone: "text-subtle" };
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => void engine?.sync()}
        title={s.lastError ?? "Sync now"}
        className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] hover:bg-background", tone)}
      >
        {icon}
        {!compact && <span>{label}</span>}
      </button>
      {s.conflicts > 0 && (
        <Link href="/settings/#conflicts" className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning">
          {s.conflicts} conflict{s.conflicts > 1 ? "s" : ""}
        </Link>
      )}
    </div>
  );
}
