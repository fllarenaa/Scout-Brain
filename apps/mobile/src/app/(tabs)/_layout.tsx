import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { Platform, StyleSheet } from "react-native";
import { useTheme } from "@/lib/theme";
import type { IconName } from "@/components/ui";

const icon = (name: IconName, active: IconName) =>
  function TabIcon({ color, focused, size }: { color: import("react-native").ColorValue; focused: boolean; size: number }) {
    return <Ionicons name={focused ? active : name} color={color as string} size={size} />;
  };

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.c.accent,
        tabBarInactiveTintColor: t.c.textSubtle,
        tabBarStyle: { backgroundColor: t.c.surface, borderTopColor: t.c.border, borderTopWidth: StyleSheet.hairlineWidth, height: Platform.OS === "ios" ? 86 : 64, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "500", marginBottom: Platform.OS === "android" ? 8 : 0 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline", "home") }} />
      <Tabs.Screen name="assistant" options={{ title: "Assistant", tabBarIcon: icon("sparkles-outline", "sparkles") }} />
      <Tabs.Screen name="knowledge" options={{ title: "Knowledge", tabBarIcon: icon("library-outline", "library") }} />
      <Tabs.Screen name="tasks" options={{ title: "Tasks", tabBarIcon: icon("checkmark-circle-outline", "checkmark-circle") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: icon("person-circle-outline", "person-circle") }} />
    </Tabs>
  );
}
