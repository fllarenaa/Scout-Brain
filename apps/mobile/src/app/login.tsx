import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { brand } from "@scout/design-tokens";
import { Button, Input, Text } from "@/components/ui";
import { useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function Login() {
  const t = useTheme();
  const { signIn, register, server, setServer, api } = useScout();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [serverDraft, setServerDraft] = useState(server);
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reachable, setReachable] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    setReachable(null);
    api.health().then(() => alive && setReachable(true)).catch(() => alive && setReachable(false));
    return () => {
      alive = false;
    };
  }, [api, server]);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      if (serverDraft.trim() !== server) setServer(serverDraft);
      if (mode === "signin") await signIn(email.trim(), password);
      else await register(name.trim(), email.trim(), password);
    } catch (e) {
      const err = e as Error;
      setError(err.name === "NetworkError" ? `Can't reach ${serverDraft}. Is the server running and on the same network?` : err.message);
      if (err.name === "NetworkError") setShowServer(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.c.background }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 16 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", marginBottom: 20 }}>
            <View style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: t.c.accent, alignItems: "center", justifyContent: "center", marginBottom: 18 }}>
              <Svg width={36} height={36} viewBox="0 0 24 24"><Path d={brand.markPath} fill="#fff" fillRule="evenodd" /></Svg>
            </View>
            <Text v="title">{mode === "signin" ? "Welcome back" : "Create your account"}</Text>
            <Text muted style={{ marginTop: 6, textAlign: "center" }}>{brand.tagline}</Text>
          </View>
          {mode === "register" && <Input label="Name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />}
          <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === "signin" ? "current-password" : "new-password"} textContentType={mode === "signin" ? "password" : "newPassword"} onSubmitEditing={() => void submit()} />
          {showServer && (
            <Input label="Server address" value={serverDraft} onChangeText={setServerDraft} onBlur={() => setServer(serverDraft)} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.0.10:4000" />
          )}
          {error && (
            <View style={{ backgroundColor: `${t.c.danger}14`, borderRadius: 10, padding: 12 }}>
              <Text v="small" color={t.c.danger}>{error}</Text>
            </View>
          )}
          <Button title={mode === "signin" ? "Sign in" : "Create account"} onPress={() => void submit()} loading={busy} disabled={!email || !password || (mode === "register" && (!name || password.length < 8))} />
          <Pressable onPress={() => setMode(mode === "signin" ? "register" : "signin")} style={{ alignItems: "center", padding: 12 }}>
            <Text v="small" muted>
              {mode === "signin" ? "New here? " : "Have an account? "}
              <Text v="small" color={t.c.accent} style={{ fontWeight: "600" }}>{mode === "signin" ? "Create an account" : "Sign in"}</Text>
            </Text>
          </Pressable>
          <Pressable onPress={() => setShowServer((s) => !s)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, padding: 8 }} accessibilityLabel="Change server">
            <Ionicons name="server-outline" size={14} color={t.c.textSubtle} />
            <Text v="caption" subtle>{server}</Text>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: reachable ? t.c.success : reachable === false ? t.c.danger : t.c.borderStrong }} />
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
