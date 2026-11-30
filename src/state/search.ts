import { useEffect, useState } from "react";
import type { ProviderId } from "../core/provider";
import { searchClimbs } from "../core/repo";
import type { Climb } from "../core/types";
import { getDb } from "../data/sqlite";
import { useStore } from "./store";

export interface ClimbHit {
  provider: ProviderId;
  climb: Climb;
}

/** Search every signed-in provider's climbs by name. Waits for a pause in typing, and drops a result the query has moved past. */
export function useClimbSearch(query: string): { hits: ClimbHit[]; loading: boolean } {
  const accounts = useStore((s) => s.accounts);
  const [hits, setHits] = useState<ClimbHit[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (!q) { setHits([]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      void (async () => {
        const groups = await Promise.all(Object.keys(accounts).map(async (provider) => {
          try {
            const db = await getDb(provider);
            return (await searchClimbs(db, q, 30)).map((climb) => ({ provider, climb }));
          } catch { return []; }
        }));
        if (!alive) return;
        setHits(groups.flat());
        setLoading(false);
      })();
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [query, accounts]);
  return { hits, loading };
}
