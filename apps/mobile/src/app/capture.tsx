import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { extractTags, noteData, splitTitle, taskData } from "@scout/core";
import type { Project } from "@scout/types";
import { DateField } from "@/components/date-field";
import { Button, Chip, Text } from "@/components/ui";
import { queueUpload, uploadAsset } from "@/lib/files";
import { useVoiceRecorder } from "@/lib/recorder";
import { useRecords, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

type Mode = "note" | "idea" | "task" | "voice";

export default function Capture() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: Mode; text?: string }>();
  const { engine, api, health } = useScout();
  const { items: projects } = useRecords("project");
  const [mode, setMode] = useState<Mode>(params.mode ?? "note");
  const [text, setText] = useState(params.text ?? "");
  const [due, setDue] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const voice = useVoiceRecorder();

  useEffect(() => {
    if (params.mode === "voice") void voice.start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    if (!engine || !text.trim()) return;
    if (mode === "task") {
      const [first, ...rest] = text.trim().split("\n");
      await engine.create("task", taskData({ title: first!.slice(0, 500), details: rest.join("\n"), dueAt: due, projectId }));
    } else {
      const { title, body } = splitTitle(text);
      await engine.create("note", noteData({ title, body, kind: mode === "idea" ? "idea" : "note", tags: extractTags(text) }));
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  }

  /** Stops recording. Voice mode saves a voice note (server transcribes); other modes dictate into the text. */
  async function stopVoice() {
    const uri = await voice.stop();
    if (!uri) return;
    const asset = { uri, name: `Voice note ${new Date().toLocaleString()}.m4a`, mimeType: "audio/m4a" };
    setBusy(true);
    try {
      if (mode === "voice") {
        const r = await uploadAsset(api, engine, asset);
        router.back();
        if (r.note) router.push(`/note/${r.note.id}`);
      } else {
        const form = new FormData();
        form.append("file", { uri, name: "dictation.m4a", type: "audio/m4a" } as unknown as Blob);
        const { text: said } = await api.ai.transcribe(form);
        setText((p) => (p ? `${p} ${said}` : said));
      }
    } catch (e) {
      if ((e as Error).name === "NetworkError" && mode === "voice") {
        queueUpload(asset);
        Alert.alert("Saved on this device", "You're offline. The voice note will upload and sync automatically when you're back online.");
        router.back();
      } else Alert.alert("Couldn't process recording", (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const modes: Array<{ id: Mode; label: string; icon: "create-outline" | "bulb-outline" | "checkbox-outline" | "mic-outline" }> = [
    { id: "note", label: "Note", icon: "create-outline" },
    { id: "idea", label: "Idea", icon: "bulb-outline" },
    { id: "task", label: "Task", icon: "checkbox-outline" },
    { id: "voice", label: "Voice", icon: "mic-outline" },
  ];

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: t.c.background }}>
      <Stack.Screen
        options={{
          headerLeft: () => <Pressable onPress={() => router.back()} hitSlop={10}><Text color={t.c.accent}>Cancel</Text></Pressable>,
          headerRight: () =>
            mode === "voice" ? null : (
              <Pressable onPress={() => void save()} disabled={!text.trim()} hitSlop={10}>
                <Text color={text.trim() ? t.c.accent : t.c.textSubtle} style={{ fontWeight: "600" }}>Save</Text>
              </Pressable>
            ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {modes.map((m) => <Chip key={m.id} label={m.label} icon={m.icon} active={mode === m.id} onPress={() => setMode(m.id)} />)}
        </ScrollView>

        {mode === "voice" ? (
          <View style={{ alignItems: "center", paddingVertical: 40, gap: 18 }}>
            <Pressable
              accessibilityLabel={voice.recording ? "Stop recording" : "Start recording"}
              onPress={() => (voice.recording ? void stopVoice() : void voice.start())}
              disabled={busy}
              style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: voice.recording ? t.c.danger : t.c.accent, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name={voice.recording ? "stop" : "mic"} size={40} color="#fff" />
            </Pressable>
            <Text v="heading">{busy ? "Saving…" : voice.recording ? `Recording ${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, "0")}` : "Tap to record"}</Text>
            <Text v="small" muted style={{ textAlign: "center", maxWidth: 280 }}>
              {health?.transcription ? "Your recording is transcribed into a note that syncs to all your devices." : "Your recording is saved as a voice note. Enable transcription on the server to get text."}
            </Text>
          </View>
        ) : (
          <>
            <TextInput
              autoFocus
              multiline
              value={text}
              onChangeText={setText}
              placeholder={mode === "task" ? "What needs doing?" : mode === "idea" ? "Capture the idea…" : "Write a note. Use [[Title]] to link and #tags"}
              placeholderTextColor={t.c.textSubtle}
              style={{ minHeight: mode === "task" ? 90 : 220, fontSize: 17, lineHeight: 24, color: t.c.text, textAlignVertical: "top", backgroundColor: t.c.surface, borderRadius: 14, padding: 16, borderWidth: 0.5, borderColor: t.c.borderStrong }}
            />
            {health?.transcription && (
              <Button
                small
                variant="secondary"
                icon={voice.recording ? "stop-circle-outline" : "mic-outline"}
                title={voice.recording ? `Stop dictation (${voice.seconds}s)` : "Dictate"}
                loading={busy}
                onPress={() => (voice.recording ? void stopVoice() : void voice.start())}
                style={{ alignSelf: "flex-start" }}
              />
            )}
            {mode === "task" && (
              <View style={{ gap: 12 }}>
                <DateField value={due} onChange={setDue} placeholder="Add due date" />
                {(projects as Project[]).length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    <Chip label="No project" active={!projectId} onPress={() => setProjectId(null)} />
                    {(projects as Project[]).map((p) => <Chip key={p.id} label={p.name} active={projectId === p.id} onPress={() => setProjectId(p.id)} />)}
                  </ScrollView>
                )}
              </View>
            )}
            <Button title={mode === "task" ? "Add task" : "Save note"} onPress={() => void save()} disabled={!text.trim()} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
