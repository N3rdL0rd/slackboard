import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getProvider } from "../providers";
import { useData } from "../state/data";
import { useClimbSearch } from "../state/search";
import { IconButton, Spinner, Tap } from "../ui/parts";
import { Text } from "../ui/Text";
import { c, r } from "../theme";

/** Search every signed-in provider's climbs at once; a hit opens on the board it belongs to. */
export default function Search() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const boards = useData((d) => d.boards);
  const [query, setQuery] = useState("");
  const { hits, loading } = useClimbSearch(query);
  const rows = useMemo(() => [...hits].sort((a, b) =>
    getProvider(a.provider).name.localeCompare(getProvider(b.provider).name) || a.climb.name.localeCompare(b.climb.name)), [hits]);

  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 56, paddingHorizontal: 4 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text v="sheetTitle" style={{ flex: 1 }}>All boards</Text>
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <View style={{ height: 48, borderRadius: r.input, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
          <TextInput value={query} onChangeText={setQuery} autoFocus autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            placeholder="Search every board" placeholderTextColor={c.placeholder} accessibilityLabel="Search every board"
            style={{ flex: 1, color: c.text, fontSize: 16, fontFamily: "Barlow_400Regular", height: 48 }} />
          {loading ? <Spinner /> : null}
        </View>
        <Text v="caption" style={{ marginTop: 8 }}>Names, across every board you are signed in to.</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }}>
        {!query.trim() ? <Text v="secondary">Type a climb name to search Tension, Decoy, Kilter, MoonBoard and the rest together.</Text> : null}
        {query.trim() && !loading && rows.length === 0 ? <Text v="secondary">No climbs match “{query.trim()}”.</Text> : null}
        {rows.map(({ provider, climb }) => {
          const board = boards.find((b) => b.spec.provider === provider && b.spec.layoutId === climb.layoutId) ?? boards.find((b) => b.spec.provider === provider);
          const angle = board?.angle ?? 40;
          return (
            <Tap key={`${provider}:${climb.uuid}`} accessibilityRole="button" accessibilityLabel={`${climb.name}, ${getProvider(provider).name}`}
              onPress={() => router.push({ pathname: "/climb/[uuid]", params: { uuid: climb.uuid, provider, angle: String(angle) } })}
              style={{ padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, gap: 2 }}>
              <Text v="climbName" numberOfLines={1}>{climb.name}</Text>
              <Text v="secondary" numberOfLines={1}>{`${getProvider(provider).name}${board ? ` · ${board.spec.layoutName}` : ""}${climb.setter ? ` · ${climb.setter}` : ""}${climb.frameCount > 1 ? " · route" : ""}`}</Text>
            </Tap>
          );
        })}
      </ScrollView>
    </View>
  );
}
