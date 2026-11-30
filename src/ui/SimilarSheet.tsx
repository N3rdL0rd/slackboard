import { useMemo } from "react";
import { View } from "react-native";
import { difficultyOf } from "../core/filters";
import { isRoute, type AngleStat, type Climb } from "../core/types";
import { similarClimbs } from "../core/similar";
import { grades } from "../data/grades";
import { useStore } from "../state/store";
import { c, r } from "../theme";
import { GradeChip, Sheet, Tap } from "./parts";
import { Text } from "./Text";

/** Climbs on this board that share holds and sit near the open climb's grade. */
export function SimilarSheet({ visible, onClose, climb, climbs, stats, onOpen }: {
  visible: boolean; onClose: () => void; climb: Climb; climbs: Climb[]; stats: Map<string, AngleStat>; onOpen: (c: Climb) => void;
}) {
  const display = useStore((s) => s.settings.gradeDisplay);
  const list = useMemo(() => similarClimbs(climb, climbs, stats, 8), [climb, climbs, stats]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Similar climbs">
      {list.length === 0 ? <Text v="secondary">No close matches on this board yet.</Text> : (
        <View style={{ gap: 8 }}>
          {list.map(({ climb: c2 }) => {
            const d = difficultyOf(stats.get(c2.uuid));
            const label = d != null ? grades.label(d, display, isRoute(c2)) : null;
            return (
              <Tap key={c2.uuid} accessibilityRole="button" accessibilityLabel={`${c2.name}${label ? `, ${label.primary}` : ""}`} onPress={() => onOpen(c2)}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text v="climbName" numberOfLines={1}>{c2.name}</Text>
                  <Text v="secondary" numberOfLines={1}>{`${c2.setter || "Unknown setter"}${isRoute(c2) ? " · route" : ""}`}</Text>
                </View>
                {label ? <GradeChip band={grades.band(d!)} label={label.primary} /> : <Text v="caption">Ungraded</Text>}
              </Tap>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}
