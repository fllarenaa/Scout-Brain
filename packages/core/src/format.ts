/** Locale-aware date formatting shared by all apps. */

const DAY = 86_400_000;

function locale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** "Today 14:30", "Tomorrow", "Mon 12", "3 Jan 2027", or "2 days overdue". */
export function formatDue(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((d.getTime() - start.getTime()) / DAY);
  const time = d.getHours() || d.getMinutes() ? d.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "";
  if (diffDays < -1) return `${-diffDays} days overdue`;
  if (diffDays === -1) return `Yesterday${time ? ` ${time}` : ""}`;
  if (diffDays === 0) return `Today${time ? ` ${time}` : ""}`;
  if (diffDays === 1) return `Tomorrow${time ? ` ${time}` : ""}`;
  if (diffDays < 7) return d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  return d.toLocaleDateString(locale(), { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

/** "just now", "5 min ago", "3 h ago", "yesterday", or a date. */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "never";
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172_800) return "yesterday";
  return new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Converts an ISO string to the value format of <input type="datetime-local">. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v: string): string | null {
  return v ? new Date(v).toISOString() : null;
}
