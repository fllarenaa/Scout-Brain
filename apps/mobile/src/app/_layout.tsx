import "@/lib/polyfills";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { useEffect } from "react";
import { Alert } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { uploadAsset } from "@/lib/files";
import { ScoutProvider, useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ShareIntentProvider options={{ resetOnBackground: true }}>
          <ScoutProvider>
            <Navigator />
          </ScoutProvider>
        </ShareIntentProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const { ready, user } = useScout();
  const t = useTheme();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  const base = t.dark ? DarkTheme : DefaultTheme;
  const navTheme = { ...base, colors: { ...base.colors, background: t.c.background, card: t.c.surface, text: t.c.text, border: t.c.border, primary: t.c.accent } };
  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={t.dark ? "light" : "dark"} />
      {user && <ShareHandler />}
      <Stack screenOptions={{ headerTintColor: t.c.accent, headerTitleStyle: { color: t.c.text }, headerShadowVisible: false, contentStyle: { backgroundColor: t.c.background }, headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="note/[id]" options={{ title: "" }} />
          <Stack.Screen name="task/[id]" options={{ title: "Task" }} />
          <Stack.Screen name="project/[id]" options={{ title: "Project" }} />
          <Stack.Screen name="projects" options={{ title: "Projects" }} />
          <Stack.Screen name="capture" options={{ presentation: "modal", title: "Capture" }} />
          <Stack.Screen name="conversations" options={{ presentation: "modal", title: "Conversations" }} />
          <Stack.Screen name="collection-new" options={{ presentation: "formSheet", title: "New collection", sheetAllowedDetents: [0.35] }} />
        </Stack.Protected>
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}

/** Content shared into Scout Brain from other apps: text opens Capture, files are imported. */
function ShareHandler() {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const { api, engine } = useScout();
  const router = useRouter();
  useEffect(() => {
    if (!hasShareIntent) return;
    const files = shareIntent.files ?? [];
    const text = [shareIntent.text, shareIntent.webUrl].filter(Boolean).join("\n");
    resetShareIntent();
    if (files.length) {
      void (async () => {
        let ok = 0;
        for (const f of files) {
          try {
            await uploadAsset(api, engine, { uri: f.path.startsWith("file:") || f.path.startsWith("content:") ? f.path : `file://${f.path}`, name: f.fileName, mimeType: f.mimeType });
            ok++;
          } catch (e) {
            Alert.alert(`Couldn't import ${f.fileName}`, (e as Error).message);
          }
        }
        if (ok) Alert.alert("Added to Scout Brain", `${ok} file(s) imported into Knowledge.`);
      })();
    } else if (text) router.push({ pathname: "/capture", params: { text, mode: "note" } });
  }, [hasShareIntent]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
