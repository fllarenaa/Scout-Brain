import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border-strong bg-background px-1.5 py-0.5 font-mono text-[10.5px] text-muted">{children}</kbd>;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "danger" | "success" | "warning"; className?: string }) {
  const tones = {
    neutral: "bg-background text-muted border-border",
    accent: "bg-accent-soft text-accent border-transparent",
    danger: "bg-danger/10 text-danger border-transparent",
    success: "bg-success/10 text-success border-transparent",
    warning: "bg-warning/10 text-warning border-transparent",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block size-4 animate-spin rounded-full border-2 border-border-strong border-t-accent", className)} aria-label="Loading" />;
}

export function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent [&_svg]:size-5">{icon}</div>
      <p className="text-[15px] font-semibold tracking-tight">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="text-[12px] font-medium text-muted">{children}</h2>
      {right}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-border/70", className)} />;
}
