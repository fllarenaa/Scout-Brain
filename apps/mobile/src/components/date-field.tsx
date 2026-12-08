import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { formatDue } from "@scout/core";
import { Text, type IconName } from "@/components/ui";
import { useTheme } from "@/lib/theme";

/** Date + time picker row. iOS shows an inline datetime picker; Android asks for the date, then the time. */
export function DateField({ value, onChange, placeholder, icon = "calendar-outline" }: { value: string | null; onChange: (iso: string | null) => void; placeholder: string; icon?: IconName }) {
  const t = useTheme();
  const [step, setStep] = useState<null | "date" | "time">(null);
  const [draft, setDraft] = useState<Date | null>(null);
  const current = value ? new Date(value) : new Date(Date.now() + 3600_000);
  return (
    <View>
      <Pressable
        onPress={() => setStep("date")}
        accessibilityLabel={placeholder}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch, paddingHorizontal: 14, borderRadius: 12, backgroundColor: t.c.surface, borderWidth: 0.5, borderColor: t.c.borderStrong }}
      >
        <Ionicons name={icon} size={20} color={value ? t.c.accent : t.c.textMuted} />
        <Text style={{ flex: 1 }} muted={!value}>{value ? `${formatDue(value)} · ${new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : placeholder}</Text>
        {value ? (
          <Pressable onPress={() => onChange(null)} hitSlop={10} accessibilityLabel="Clear">
            <Ionicons name="close-circle" size={18} color={t.c.textSubtle} />
          </Pressable>
        ) : null}
      </Pressable>
      {step && Platform.OS === "ios" && (
        <View style={{ alignItems: "flex-start", marginTop: 8 }}>
          <DateTimePicker value={current} mode="datetime" display="compact" onChange={(_, d) => d && onChange(d.toISOString())} />
          <Pressable onPress={() => setStep(null)} style={{ padding: 8 }}><Text color={t.c.accent}>Done</Text></Pressable>
        </View>
      )}
      {step === "date" && Platform.OS !== "ios" && (
        <DateTimePicker
          value={current}
          mode="date"
          onChange={(e, d) => {
            if (e.type !== "set" || !d) return setStep(null);
            setDraft(d);
            setStep("time");
          }}
        />
      )}
      {step === "time" && Platform.OS !== "ios" && (
        <DateTimePicker
          value={current}
          mode="time"
          onChange={(e, d) => {
            setStep(null);
            if (e.type !== "set" || !d || !draft) return;
            const out = new Date(draft);
            out.setHours(d.getHours(), d.getMinutes(), 0, 0);
            onChange(out.toISOString());
          }}
        />
      )}
    </View>
  );
}
