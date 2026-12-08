import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { timeAgo } from "@scout/core";
import { useScout, useSyncStatus } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export type IconName = ComponentProps<typeof Ionicons>["name"];

type Variant = "title" | "heading" | "body" | "small" | "caption" | "label";

export function Text({ v = "body", muted, subtle, color, style, children, numberOfLines }: { v?: Variant; muted?: boolean; subtle?: boolean; color?: string; style?: StyleProp<TextStyle>; children: ReactNode; numberOfLines?: number }) {
  const t = useTheme();
  const base: TextStyle =
    v === "title" ? { fontSize: 28, fontWeight: "700", letterSpacing: -0.6 }
    : v === "heading" ? { fontSize: 17, fontWeight: "600", letterSpacing: -0.2 }
    : v === "small" ? { fontSize: 14 }
    : v === "caption" ? { fontSize: 12 }
    : v === "label" ? { fontSize: 13, fontWeight: "600" }
    : { fontSize: 16, lineHeight: 23 };
  return (
    <RNText numberOfLines={numberOfLines} style={[base, { color: color ?? (subtle ? t.c.textSubtle : muted ? t.c.textMuted : t.c.text) }, style]}>
      {children}
    </RNText>
  );
}

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const t = useTheme();
  return <View style={[{ backgroundColor: t.c.surface, borderRadius: t.radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.borderStrong, padding: padded ? 16 : 0, overflow: "hidden" }, style]}>{children}</View>;
}

export function Button({ title, icon, onPress, variant = "primary", disabled, loading, style, small }: { title: string; icon?: IconName; onPress: () => void; variant?: "primary" | "secondary" | "ghost" | "danger"; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const t = useTheme();
  const bg = variant === "primary" ? t.c.accent : variant === "secondary" ? t.c.surface : "transparent";
  const fg = variant === "primary" ? t.c.accentText : variant === "danger" ? t.c.danger : variant === "ghost" ? t.c.textMuted : t.c.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      disabled={disabled || loading}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => [
        {
          minHeight: small ? 36 : t.touch,
          paddingHorizontal: small ? 12 : 18,
          borderRadius: t.radius.md,
          backgroundColor: bg,
          borderWidth: variant === "secondary" ? StyleSheet.hairlineWidth : 0,
          borderColor: t.c.borderStrong,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} /> : null}
      <RNText style={{ color: fg, fontSize: small ? 14 : 16, fontWeight: "600" }}>{title}</RNText>
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, color, size = 22, style }: { icon: IconName; onPress: () => void; label: string; color?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [{ width: t.touch - 4, height: t.touch - 4, alignItems: "center", justifyContent: "center", borderRadius: 999, opacity: pressed ? 0.6 : 1 }, style]}
    >
      <Ionicons name={icon} size={size} color={color ?? t.c.text} />
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string }) {
  const t = useTheme();
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text v="label" muted>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.c.textSubtle}
        {...rest}
        style={[{ minHeight: t.touch, borderRadius: t.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.borderStrong, backgroundColor: t.c.surface, paddingHorizontal: 14, fontSize: 16, color: t.c.text }, style]}
      />
    </View>
  );
}

export function Row({ title, subtitle, left, right, onPress, onLongPress, last }: { title: string; subtitle?: string | null; left?: ReactNode; right?: ReactNode; onPress?: () => void; onLongPress?: PressableProps["onLongPress"]; last?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 56, paddingVertical: 10, backgroundColor: pressed && onPress ? t.c.background : t.c.surface, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderColor: t.c.border })}
    >
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1}>{title}</Text>
        {subtitle ? <Text v="caption" muted numberOfLines={2} style={{ marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 999, backgroundColor: active ? t.c.accent : t.c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: active ? t.c.accent : t.c.borderStrong }}
    >
      {icon ? <Ionicons name={icon} size={14} color={active ? t.c.accentText : t.c.textMuted} /> : null}
      <RNText style={{ fontSize: 14, fontWeight: "500", color: active ? t.c.accentText : t.c.text }}>{label}</RNText>
    </Pressable>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 32, gap: 8 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.c.accentSoft, alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
        <Ionicons name={icon} size={24} color={t.c.accent} />
      </View>
      <Text v="heading" style={{ textAlign: "center" }}>{title}</Text>
      <Text v="small" muted style={{ textAlign: "center", lineHeight: 20 }}>{body}</Text>
      {action ? <View style={{ marginTop: 12 }}>{action}</View> : null}
    </View>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 28, marginBottom: 10 }}>
      <Text v="label" muted>{title}</Text>
      {action ? (
        <Pressable onPress={action.onPress} hitSlop={10}>
          <RNText style={{ color: t.c.accent, fontSize: 14, fontWeight: "500" }}>{action.label}</RNText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function SyncPill() {
  const s = useSyncStatus();
  const { engine } = useScout();
  const t = useTheme();
  const { icon, label, color } =
    s.state === "syncing" ? { icon: "sync" as IconName, label: "Syncing", color: t.c.textMuted }
    : s.state === "offline" ? { icon: "cloud-offline-outline" as IconName, label: s.pending ? `Offline · ${s.pending} pending` : "Offline", color: t.c.warning }
    : s.state === "error" ? { icon: "alert-circle-outline" as IconName, label: "Sync error", color: t.c.danger }
    : s.pending ? { icon: "sync" as IconName, label: `${s.pending} pending`, color: t.c.textMuted }
    : { icon: "checkmark-circle-outline" as IconName, label: `Synced ${timeAgo(s.lastSyncedAt)}`, color: t.c.textSubtle };
  return (
    <Pressable onPress={() => void engine?.sync()} hitSlop={8} accessibilityLabel={`Sync status: ${label}. Tap to sync now`} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Ionicons name={icon} size={14} color={color} />
      <RNText style={{ fontSize: 12, color }}>{label}</RNText>
    </Pressable>
  );
}

export function Skeleton({ height = 18, width = "100%" as const, style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height, width, borderRadius: 6, backgroundColor: t.c.border }, style]} />;
}

export function Badge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "accent" | "danger" | "success" }) {
  const t = useTheme();
  const bg = tone === "accent" ? t.c.accentSoft : tone === "danger" ? `${t.c.danger}1A` : tone === "success" ? `${t.c.success}1A` : t.c.background;
  const fg = tone === "accent" ? t.c.accent : tone === "danger" ? t.c.danger : tone === "success" ? t.c.success : t.c.textMuted;
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: bg }}>
      <RNText style={{ fontSize: 11, fontWeight: "600", color: fg }}>{label}</RNText>
    </View>
  );
}
