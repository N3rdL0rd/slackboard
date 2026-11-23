import { useRouter } from "expo-router";
import { View } from "react-native";
import { getProvider } from "../providers";
import { settingUpProviders, useSync, type ProviderSync } from "../state/sync";
import { useStore } from "../state/store";
import { c, r } from "../theme";
import { Text } from "./Text";
import { Spinner, Tap } from "./parts";

const count = (n: number) => n.toLocaleString("en-US");

/** One line under the status: what the download is doing, or why it stopped. No percentage: the size is not known up front. */
function detail(st: ProviderSync | undefined): string {
  if (st?.expired) return "Sign in again to finish";
  if (st?.error) return `${st.error.split(/[.\n]/)[0]}. Tap to retry`;
  if (st?.running) {
    const climbs = st.progress?.totals?.climbs;
    return climbs ? `${count(climbs)} climbs so far` : "Downloading";
  }
  return "Paused. Carries on in the background";
}

/**
 * A slim strip for a first download that is still going, shown on the Climb tab and the account list. It is a button: a stopped
 * download retries (or asks to sign in), a running one opens the progress screen.
 */
export function SyncBanner({ inset = true }: { inset?: boolean }) {
  const router = useRouter();
  const accounts = useStore((s) => s.accounts);
  const by = useSync((s) => s.by);
  const deferred = useSync((s) => s.deferred);
  const providers = settingUpProviders(accounts, by, deferred);
  if (!providers.length) return null;
  return (
    <View style={{ gap: 6, marginHorizontal: inset ? 16 : 0, marginTop: inset ? 8 : 0 }}>
      {providers.map((id) => {
        const brand = getProvider(id);
        const st = by[id];
        const stopped = !!st?.error || !!st?.expired;
        const press = () => {
          if (st?.expired) router.push({ pathname: "/welcome", params: { provider: id } });
          else if (st?.error) void useSync.getState().syncNow(id);
          else router.push({ pathname: "/sync", params: { provider: id } });
        };
        return (
          <Tap key={id} accessibilityRole="button" accessibilityLiveRegion="polite" accessibilityLabel={`${brand.name} is setting up. ${detail(st)}`} onPress={press}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingVertical: 8, paddingHorizontal: 14, borderRadius: r.input, backgroundColor: c.card, borderWidth: 1, borderColor: stopped ? c.danger : c.line }}>
            <View style={{ width: 20, alignItems: "center" }}>
              {st?.running ? <Spinner /> : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: stopped ? c.danger : c.dim }} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text v="bodyStrong" numberOfLines={1} style={{ fontSize: 15 }}>Setting up {brand.name}</Text>
              <Text v="caption" numberOfLines={1} style={stopped ? { color: c.danger } : undefined}>{detail(st)}</Text>
            </View>
          </Tap>
        );
      })}
    </View>
  );
}
