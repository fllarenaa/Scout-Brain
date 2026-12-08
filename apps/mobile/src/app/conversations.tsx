import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, RefreshControl } from "react-native";
import { timeAgo } from "@scout/core";
import type { Conversation } from "@scout/types";
import { Empty, Row } from "@/components/ui";
import { useScout } from "@/lib/scout";
import { useTheme } from "@/lib/theme";

export default function Conversations() {
  const t = useTheme();
  const router = useRouter();
  const { api } = useScout();
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setLoading(true);
    api.ai
      .conversations()
      .then((c) => {
        setItems(c);
        setError(null);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [api]);
  useEffect(load, [load]);

  return (
    <FlatList
      style={{ backgroundColor: t.c.background }}
      data={items}
      keyExtractor={(c) => c.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={t.c.accent} />}
      ListEmptyComponent={
        loading ? undefined : <Empty icon="chatbubbles-outline" title={error ? "Can't load history" : "No conversations yet"} body={error ? "Conversation history needs a connection to your server." : "Chats you start on any device appear here."} />
      }
      renderItem={({ item, index }) => (
        <Row
          title={item.title}
          subtitle={timeAgo(item.updatedAt)}
          last={index === items.length - 1}
          left={<Ionicons name={item.noteId ? "document-text-outline" : "chatbubble-outline"} size={20} color={t.c.textMuted} />}
          onPress={() => {
            router.back();
            router.navigate({ pathname: "/assistant", params: { c: item.id } });
          }}
          onLongPress={() =>
            Alert.alert("Delete conversation?", item.title, [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => void api.ai.deleteConversation(item.id).then(load) },
            ])
          }
        />
      )}
    />
  );
}
