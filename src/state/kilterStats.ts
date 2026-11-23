import { kilterAccess } from "../core/kilterApi";
import { refreshClimbStats } from "../core/kilterSync";
import { getDb } from "../data/sqlite";
import { getProvider } from "../providers";
import { saveToken, sessionFor } from "./session";

/**
 * Kilter has no call for every climb's stats at once, so a climb's stats are fetched when its screen opens (and for the logbook and
 * the curated set during sync). Resolves true when new stats were stored. Never throws: the screen just keeps what it has.
 */
export async function refreshKilterStats(provider: string, climbUuid: string): Promise<boolean> {
  if (getProvider(provider).backend !== "kilter") return false;
  const session = sessionFor(provider);
  if (!session) return false;
  try {
    const t = await kilterAccess(session.token, fetch, (n) => void saveToken(provider, n.refresh));
    return await refreshClimbStats(await getDb(provider), t.access, climbUuid);
  } catch {
    return false;
  }
}
