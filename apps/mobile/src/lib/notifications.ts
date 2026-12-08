import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { reminderTime } from "@scout/core";
import type { Project, Task } from "@scout/types";

/**
 * Local notifications: task reminders, project deadlines and an optional morning summary.
 * Everything is scheduled on-device, so reminders fire even with no network.
 */

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let channelReady = false;
async function ensureChannel() {
  if (channelReady || Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("reminders", {
    name: "Task reminders",
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: "#4352E8",
  });
  await Notifications.setNotificationChannelAsync("summary", { name: "Daily summary", importance: Notifications.AndroidImportance.DEFAULT });
  channelReady = true;
}

export async function notificationPermission(request = false): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !request) return current.granted;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** iOS keeps at most 64 pending local notifications; stay below that. */
const MAX_SCHEDULED = 56;

export async function rescheduleReminders(tasks: Task[], projects: Project[], leadMinutes: number): Promise<number> {
  if (!(await notificationPermission())) return 0;
  await ensureChannel();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => ["task", "project"].includes(String(n.content.data?.kind)))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  const now = Date.now();
  const items: Array<{ at: Date; title: string; body: string; data: Record<string, string> }> = [];
  for (const t of tasks) {
    const at = reminderTime(t, leadMinutes);
    if (at && at.getTime() > now + 5_000)
      items.push({ at, title: t.title, body: t.dueAt ? `Due ${new Date(t.dueAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "Reminder", data: { kind: "task", id: t.id } });
  }
  for (const p of projects) {
    if (p.deleted || p.status !== "active" || !p.deadline) continue;
    const at = new Date(Date.parse(p.deadline) - 24 * 3600_000);
    at.setHours(9, 0, 0, 0);
    if (at.getTime() > now) items.push({ at, title: `Deadline tomorrow: ${p.name}`, body: "Project deadline is coming up.", data: { kind: "project", id: p.id } });
  }
  items.sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const it of items.slice(0, MAX_SCHEDULED)) {
    await Notifications.scheduleNotificationAsync({
      content: { title: it.title, body: it.body, data: it.data, sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: it.at, channelId: "reminders" },
    });
  }
  return Math.min(items.length, MAX_SCHEDULED);
}

/** Schedules tomorrow-morning's summary (text fetched now, while online). */
export async function scheduleMorningSummary(text: string | null): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter((n) => n.content.data?.kind === "summary").map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  if (!text || !(await notificationPermission())) return;
  await ensureChannel();
  const at = new Date();
  at.setDate(at.getDate() + (at.getHours() >= 8 ? 1 : 0));
  at.setHours(8, 0, 0, 0);
  await Notifications.scheduleNotificationAsync({
    content: { title: "Your day in Scout Brain", body: text, data: { kind: "summary" } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: "summary" },
  });
}
