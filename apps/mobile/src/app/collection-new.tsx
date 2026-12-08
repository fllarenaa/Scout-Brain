import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { collectionData } from "@scout/core";
import { Button, Input } from "@/components/ui";
import { useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function NewCollection() {
  const t = useTheme();
  const router = useRouter();
  const { engine } = useScout();
  const [name, setName] = useState("");
  const create = async () => {
    if (!name.trim()) return;
    await engine?.create("collection", collectionData({ name: name.trim() }));
    router.back();
  };
  return (
    <View style={{ flex: 1, padding: 20, gap: 16, backgroundColor: t.c.background }}>
      <Input autoFocus value={name} onChangeText={setName} placeholder="e.g. Research, Recipes, Clients" onSubmitEditing={() => void create()} returnKeyType="done" />
      <Button title="Create collection" onPress={() => void create()} disabled={!name.trim()} />
    </View>
  );
}
