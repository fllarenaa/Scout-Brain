import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { timeAgo } from "@scout/core";
import type { ConflictNotice } from "@scout/sync-engine";
import type { AIProviderId, AIProviderInfo } from "@scout/types";
import { Badge, Button, Card, Chip, Row, SectionHeader, SyncPill, Text } from "@/components/ui";
import { pendingUploads } from "@/lib/files";
import { notificationPermission } from "@/lib/notifications";
import { useScout, useSyncStatus } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

const LEADS = [0, 10, 30, 60, 1440];

export default function Profile() {
  const t = useTheme();
  const router = useRouter();
  const { user, api, engine, server, health, setUser, signOut, online } = useScout();
  const status = useSyncStatus();
  const [providers, setProviders] = useState<AIProviderInfo[] | null>(null);
  const [conflicts, setConflicts] = useState<ConflictNotice[]>([]);
  const [notif, setNotif] = useState<boolean | null>(null);

  useEffect(() => void api.ai.providers().then(setProviders).catch(() => setProviders(null)), [api, online]);
  useEffect(() => void engine?.conflicts().then(setConflicts), [engine, status.conflicts]);
  useEffect(() => void notificationPermission().then(setNotif), []);

  async function save(patch: Parameters<typeof api.auth.updateSettings>[0]) {
    try {
      setUser(await api.auth.updateSettings(patch));
    } catch (e) {
      Alert.alert("Couldn't save", (e as Error).name === "NetworkError" ? "Settings are stored on your server — connect and try again." : (e as Error).message);
    }
  }

  if (!user) return null;
  const queued = pendingUploads();

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.c.background }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: t.c.accentSoft, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 22, fontWeight: "700" }} color={t.c.accent}>{user.name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text v="heading">{user.name}</Text>
            <Text v="small" muted>{user.email}</Text>
          </View>
        </View>

        <SectionHeader title="Sync" />
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <SyncPill />
            <Button small variant="secondary" icon="sync" title="Sync now" onPress={() => void engine?.sync()} />
          </View>
          <Text v="caption" muted style={{ marginTop: 10 }}>
            Last synced {timeAgo(status.lastSyncedAt)} · {status.pending} change(s) waiting{queued ? ` · ${queued} file(s) waiting to upload` : ""}
          </Text>
          <Text v="caption" subtle style={{ marginTop: 4 }}>Server: {server}</Text>
          {status.lastError ? <Text v="caption" color={status.state === "offline" ? t.c.warning : t.c.danger} style={{ marginTop: 6 }}>{status.lastError}</Text> : null}
        </Card>
        {conflicts.length > 0 && (
          <Card padded={false} style={{ marginTop: 12 }}>
            {conflicts.map((c, i) => (
              <Row
                key={c.id}
                title={c.title}
                subtitle={c.detail}
                last={i === conflicts.length - 1}
                left={<Ionicons name="git-compare-outline" size={20} color={t.c.warning} />}
                onPress={() => {
                  const id = c.copyId ?? c.recordId;
                  if (c.entity === "note") router.push(`/note/${id}`);
                  else if (c.entity === "task") router.push(`/task/${id}`);
                  else if (c.entity === "project") router.push(`/project/${id}`);
                }}
                right={<Pressable hitSlop={10} onPress={() => void engine?.dismissConflict(c.id)} accessibilityLabel="Dismiss"><Ionicons name="close" size={18} color={t.c.textSubtle} /></Pressable>}
              />
            ))}
          </Card>
        )}

        <SectionHeader title="AI assistant" />
        <Card>
          <Text v="small" muted>Providers are configured on your server, so API keys never live on this phone. All your devices share the same setup.</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
            <Chip label="Automatic" active={!user.settings.aiProvider} onPress={() => void save({ aiProvider: null, aiModel: null })} />
            {providers?.filter((p) => p.configured).map((p) => (
              <Chip key={p.id} label={p.label.replace(/ \(.*\)$/, "")} active={user.settings.aiProvider === p.id} onPress={() => void save({ aiProvider: p.id as AIProviderId, aiModel: null })} />
            ))}
          </View>
          {providers ? (
            <View style={{ marginTop: 14, gap: 8 }}>
              {providers.map((p) => (
                <View key={p.id} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text v="small">{p.label}</Text>
                  {p.configured ? <Badge label={p.reachable === false ? "unreachable" : "ready"} tone={p.reachable === false ? "danger" : "success"} /> : <Badge label="off" />}
                </View>
              ))}
            </View>
          ) : (
            <Text v="caption" subtle style={{ marginTop: 10 }}>Connect to your server to see providers.</Text>
          )}
          <Text v="caption" subtle style={{ marginTop: 12 }}>Voice transcription: {health?.transcription ? "available" : "not configured"} · Document OCR: {health?.ocr ? "on" : "off"}</Text>
        </Card>

        <SectionHeader title="Notifications" />
        <Card>
          {notif === false && (
            <Button
              small
              variant="secondary"
              icon="notifications-outline"
              title="Allow notifications"
              onPress={async () => {
                const ok = await notificationPermission(true);
                setNotif(ok);
                if (!ok) Alert.alert("Notifications are off", "Enable them for Scout Brain in system settings.", [{ text: "Cancel" }, { text: "Open settings", onPress: () => void Linking.openSettings() }]);
                else void engine?.sync();
              }}
              style={{ marginBottom: 14 }}
            />
          )}
          <Text v="label" muted>Remind me before tasks are due</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            {LEADS.map((m) => (
              <Chip key={m} label={m === 0 ? "At due time" : m === 1440 ? "1 day" : m >= 60 ? `${m / 60} h` : `${m} min`} active={user.settings.reminderLeadMinutes === m} onPress={() => void save({ reminderLeadMinutes: m })} />
            ))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18 }}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text>Morning summary</Text>
              <Text v="caption" muted>An AI briefing of today's tasks and deadlines at 8:00.</Text>
            </View>
            <Switch value={user.settings.dailySummary} onValueChange={(v) => void save({ dailySummary: v })} trackColor={{ true: t.c.accent }} />
          </View>
        </Card>

        <SectionHeader title="About" />
        <Card padded={false}>
          <Row title="Projects" left={<Ionicons name="folder-open-outline" size={20} color={t.c.textMuted} />} onPress={() => router.push("/projects")} right={<Ionicons name="chevron-forward" size={18} color={t.c.textSubtle} />} />
          <Row title={`Scout Brain ${Constants.expoConfig?.version ?? ""}`} subtitle="Web · Android · iOS · Desktop — one account, synced." last left={<Ionicons name="information-circle-outline" size={20} color={t.c.textMuted} />} />
        </Card>

        <Button
          variant="danger"
          icon="log-out-outline"
          title="Sign out"
          style={{ marginTop: 28 }}
          onPress={() =>
            Alert.alert("Sign out?", status.pending ? `${status.pending} change(s) haven't synced yet and will be removed from this phone.` : "Your data stays safe on your server.", [
              { text: "Cancel", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}
