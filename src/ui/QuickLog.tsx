import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { randomHex } from "../core/api";
import {
  STYLE_TAGS, WALL_STOPS, draftFromCombo, draftProblem, gradeOptions, makeOutsideLog, normaliseResult, quickLabel,
  recentOutsideCombos, type OutsideDraft, type OutsideResult, type OutsideSetting, type QuickCombo, type WallStyleId,
} from "../core/outside";
import {
  RESULT_LABEL, RESULTS, ROPED_TAGS, STYLE_LABEL, STYLES, draftProblem as ropedProblem, makeRopedLog, recentCombos, repeatDraft,
  type RopedDraft, type RopedLog, type RopedResult, type RopedSetting, type RopedStyle,
} from "../core/roped";
import { localStamp } from "../core/shareCard";
import { grades } from "../data/grades";
import { ROPED_GRADES, ropedBand, type RopedSystem } from "../data/ropedGrades";
import { useOutside, useOutsideLogs } from "../state/outside";
import { useRoped, useRopedLogs } from "../state/roped";
import { useStore } from "../state/store";
import { c, r } from "../theme";
import { GradeStrip } from "./GradeStrip";
import { haptic } from "./haptics";
import { Icon } from "./Icon";
import { Slider } from "./Slider";
import { Button, Chip, Segmented, Sheet, Tap } from "./parts";
import { Text } from "./Text";

type Discipline = "boulder" | "roped";
const BOULDER_RESULTS: { value: OutsideResult; label: string }[] = [{ value: "flash", label: "Flash" }, { value: "send", label: "Sent" }, { value: "attempt", label: "Tried" }];
const STYLE_OPTIONS: { value: RopedStyle; label: string }[] = STYLES.map((s) => ({ value: s, label: STYLE_LABEL[s] }));
const stepper = { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: c.lineStrong, alignItems: "center", justifyContent: "center" } as const;

/**
 * One fast log for anything not on a board. It stays open after saving, so a session is a run of taps; "Again" repeats a recent
 * climb in one tap. Tags sit next to the result, and "More" hands the same choices to the full form.
 */
export function QuickLog({ visible, onClose, initial }: { visible: boolean; onClose: () => void; initial?: { discipline?: Discipline; setting?: "gym" | "outdoor" } }) {
  const router = useRouter();
  const logs = useOutsideLogs();
  const ropedLogs = useRopedLogs();
  const display = useStore((s) => s.settings.gradeDisplay);
  const unit = useStore((s) => s.settings.units.length);
  const system: "v" | "font" = display === "font" ? "font" : "v";
  const [discipline, setDiscipline] = useState<Discipline>(initial?.discipline ?? "boulder");
  const [setting, setSetting] = useState<"gym" | "outdoor">(initial?.setting ?? "gym");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  const [bResult, setBResult] = useState<OutsideResult>("send");
  const [bAttempts, setBAttempts] = useState(1);
  const [bWall, setBWall] = useState<WallStyleId | null>(null);
  const [bGrade, setBGrade] = useState<string | null>(null);

  const [rStyle, setRStyle] = useState<RopedStyle>("sport");
  const [rResult, setRResult] = useState<RopedResult>("redpoint");
  const [rAttempts, setRAttempts] = useState(1);
  const [rSystem, setRSystem] = useState<RopedSystem>("yds");
  const [rGrade, setRGrade] = useState<string | null>(null);

  const boulderCombos = useMemo(() => recentOutsideCombos(logs, setting, 3), [logs, setting]);
  const ropeCombos = useMemo(() => recentCombos(ropedLogs, 3), [ropedLogs]);
  const bCells = useMemo(() => gradeOptions(grades, system).map((g) => ({ key: g.label, primary: g.label, band: grades.band(g.difficulty) })), [system]);
  const rCells = useMemo(() => ROPED_GRADES.map((g) => ({ key: g[rSystem], primary: g[rSystem], secondary: rSystem === "yds" ? g.french : g.yds, band: ropedBand(g.value) })), [rSystem]);

  // Open on the last climb at this setting, so the common case is one tap.
  useEffect(() => {
    if (!visible) return;
    const d = initial?.discipline ?? "boulder";
    const s = initial?.setting ?? "gym";
    setDiscipline(d); setSetting(s); setTags([]); setSaved(""); setError("");
    const last = logs.find((l) => l.setting === s);
    setBResult("send"); setBAttempts(1); setBWall(last?.wall ?? null); setBGrade(last?.gradeSystem === system ? last.gradeLabel : null);
    const lastR = ropedLogs[0];
    setRStyle(lastR?.style ?? "sport"); setRResult("redpoint"); setRAttempts(1); setRSystem(lastR?.gradeSystem ?? "yds"); setRGrade(lastR?.gradeLabel ?? null);
  }, [visible, initial?.discipline, initial?.setting]); // eslint-disable-line react-hooks/exhaustive-deps

  const boulderDraft: OutsideDraft = { setting, name: "", venue: logs.find((l) => l.setting === setting)?.venue ?? "", link: "", wall: bWall, gradeSystem: system, gradeLabel: bGrade, result: bResult, attempts: bAttempts, tags, note: "" };
  const ropedSetting: RopedSetting = setting === "gym" ? "indoor" : "outdoor";
  const ropedDraft: RopedDraft = {
    style: rStyle, setting: ropedSetting, name: "", venue: ropedLogs.find((l) => l.setting === ropedSetting)?.venue ?? "", link: "",
    gradeSystem: rSystem, gradeLabel: rGrade, result: rResult, attempts: rAttempts, tags, length: "", pitches: 1, note: "",
  };
  const bProblem = draftProblem(boulderDraft);
  const rProblem = ropedProblem(ropedDraft, unit);

  const saveBoulder = async (d: OutsideDraft) => {
    const p = draftProblem(d);
    if (p) { setError(p); return; }
    setBusy(true); setError("");
    try {
      const log = makeOutsideLog(d, grades, randomHex(), localStamp(new Date()));
      await useOutside.getState().save(log);
      haptic.success();
      setSaved(quickLabel({ result: log.result, attempts: log.attempts, wall: log.wall, gradeSystem: log.gradeSystem, gradeLabel: log.gradeLabel, tags: log.tags }));
      setBResult("send"); setBAttempts(1);
    } catch { setError("Couldn't save that. Try again."); }
    setBusy(false);
  };
  const saveRoped = async (d: RopedDraft) => {
    const p = ropedProblem(d, unit);
    if (p) { setError(p); return; }
    setBusy(true); setError("");
    try {
      const log = makeRopedLog(d, unit, randomHex(), localStamp(new Date()));
      await useRoped.getState().save(log);
      haptic.success();
      setSaved(`${log.gradeLabel} ${STYLE_LABEL[log.style].toLowerCase()}`);
      setRResult("redpoint"); setRAttempts(1);
    } catch { setError("Couldn't save that. Try again."); }
    setBusy(false);
  };
  const save = () => discipline === "boulder" ? void saveBoulder(boulderDraft) : void saveRoped(ropedDraft);
  const more = () => {
    onClose();
    if (discipline === "boulder") {
      router.push({ pathname: "/outside", params: { setting, ...(bWall ? { wall: bWall } : {}), ...(bGrade && system === "v" ? { grade: bGrade } : {}), ...(tags[0] ? { tag: tags[0] } : {}), result: bResult } });
    } else {
      router.push({ pathname: "/roped", params: { style: rStyle, setting: ropedSetting, system: rSystem, ...(rGrade ? { grade: rGrade } : {}), ...(tags[0] ? { tag: tags[0] } : {}), result: rResult } });
    }
  };
  const step = (d: number) => discipline === "boulder" ? setBAttempts(normaliseResult("attempt", bAttempts + d).attempts) : setRAttempts(Math.max(1, Math.min(99, rAttempts + d)));
  const tagList = (discipline === "boulder" ? STYLE_TAGS : ROPED_TAGS) as readonly string[];
  const toggleTag = (t: string) => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  const pickDiscipline = (d: Discipline) => { setDiscipline(d); setSaved(""); setError(""); setTags((x) => x.filter((t) => ((d === "boulder" ? STYLE_TAGS : ROPED_TAGS) as readonly string[]).includes(t))); };
  const pickSetting = (s: "gym" | "outdoor") => {
    setSetting(s); setSaved(""); setError("");
    const last = logs.find((l) => l.setting === s);
    setBWall(last?.wall ?? null); setBGrade(last?.gradeSystem === system ? last.gradeLabel : null);
    const lastR = ropedLogs.find((l) => l.setting === (s === "gym" ? "indoor" : "outdoor"));
    setRStyle(lastR?.style ?? "sport"); setRSystem(lastR?.gradeSystem ?? "yds"); setRGrade(lastR?.gradeLabel ?? null);
  };

  const problem = discipline === "boulder" ? bProblem : rProblem;
  const bCombos = boulderCombos;
  const rCombos = ropeCombos;

  return (
    <Sheet visible={visible} onClose={onClose} title="Log a climb"
      footer={
        <View style={{ gap: 8 }}>
          {error || (problem && saved === "") ? <Text v="caption" style={{ textAlign: "center", color: error ? c.danger : c.text2 }} aria-live="polite">{error || problem}</Text> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Button label={busy ? "Saving" : "Save and another"} disabled={busy || !!problem} onPress={save} style={{ flex: 1 }} />
            <Tap accessibilityRole="button" accessibilityLabel="More options" onPress={more}
              style={{ minHeight: 48, paddingLeft: 10, paddingRight: 6, flexDirection: "row", alignItems: "center", gap: 2 }}>
              <Text v="secondary" style={{ fontSize: 14 }}>More</Text>
              <Icon name="chevR" size={16} color={c.muted} />
            </Tap>
          </View>
        </View>
      }>
      {saved ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: r.input, backgroundColor: c.raised, borderWidth: 1, borderColor: c.lineStrong, marginBottom: 12 }}>
          <Icon name="check" size={20} color={c.starOn} />
          <Text v="bodyStrong" style={{ flex: 1 }}>Saved: {saved}</Text>
        </View>
      ) : null}

      <Segmented<Discipline> options={[{ value: "boulder", label: "Boulder" }, { value: "roped", label: "Roped" }]} value={discipline} onChange={pickDiscipline} />
      <View style={{ height: 8 }} />
      <Segmented options={discipline === "boulder" ? [{ value: "gym", label: "Gym" }, { value: "outdoor", label: "Outdoor" }] : [{ value: "gym", label: "Indoor" }, { value: "outdoor", label: "Outdoor" }]}
        value={setting} onChange={(s) => pickSetting(s as "gym" | "outdoor")} />

      {discipline === "boulder" && bCombos.length ? (
        <>
          <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>Again</Text>
          <View style={{ gap: 8 }}>
            {bCombos.map((cb: QuickCombo) => (
              <Tap key={quickLabel(cb)} accessibilityRole="button" accessibilityLabel={`Log again: ${quickLabel(cb)}`} disabled={busy} onPress={() => void saveBoulder(draftFromCombo(cb, boulderDraft.venue, setting))}
                style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 14, borderRadius: r.input, borderWidth: 1.5, borderColor: c.lineStrong, backgroundColor: c.card, gap: 10 }}>
                <Text v="bodyStrong" style={{ flex: 1 }}>{quickLabel(cb)}</Text>
                <Text v="secondary">Log</Text>
                <Icon name="plus" size={18} color={c.text2} />
              </Tap>
            ))}
          </View>
        </>
      ) : null}
      {discipline === "roped" && rCombos.length ? (
        <>
          <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>Again</Text>
          <View style={{ gap: 8 }}>
            {rCombos.map((l: RopedLog) => (
              <Tap key={l.id} accessibilityRole="button" accessibilityLabel={`Log again: ${l.gradeLabel} ${STYLE_LABEL[l.style]}`} disabled={busy} onPress={() => void saveRoped(repeatDraft(l))}
                style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 14, borderRadius: r.input, borderWidth: 1.5, borderColor: c.lineStrong, backgroundColor: c.card, gap: 10 }}>
                <Text v="bodyStrong" style={{ flex: 1 }}>{`${l.gradeLabel} ${STYLE_LABEL[l.style].toLowerCase()}${l.venue ? ` \u00B7 ${l.venue}` : ""}`}</Text>
                <Text v="secondary">Log</Text>
                <Icon name="plus" size={18} color={c.text2} />
              </Tap>
            ))}
          </View>
        </>
      ) : null}

      <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>{discipline === "boulder" ? "Result" : "Style"}</Text>
      {discipline === "boulder" ? (
        <Segmented options={BOULDER_RESULTS} value={bResult} onChange={(v) => { setBResult(v); if (v === "flash") setBAttempts(1); }} />
      ) : (
        <Segmented options={STYLE_OPTIONS} value={rStyle} onChange={setRStyle} />
      )}

      {discipline === "roped" ? (
        <>
          <Text v="section" style={{ marginTop: 14, marginBottom: 8 }}>Result</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {RESULTS.map((x) => <Chip key={x} label={RESULT_LABEL[x]} selected={rResult === x} onPress={() => { setRResult(x); if (x === "onsight" || x === "flash") setRAttempts(1); }} />)}
          </View>
        </>
      ) : null}

      {(discipline === "boulder" ? bResult !== "flash" : rResult !== "onsight" && rResult !== "flash") ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12 }}>
          <Tap accessibilityRole="button" accessibilityLabel="Fewer tries" onPress={() => step(-1)} style={stepper}><Icon name="chevL" /></Tap>
          <View style={{ alignItems: "center", minWidth: 70 }}>
            <Text v="numeral" style={{ fontSize: 30 }}>{discipline === "boulder" ? bAttempts : rAttempts}</Text>
            <Text v="caption">{discipline === "boulder" ? (bAttempts === 1 ? "attempt" : "attempts") : (rAttempts === 1 ? "try" : "tries")}</Text>
          </View>
          <Tap accessibilityRole="button" accessibilityLabel="More tries" onPress={() => step(1)} style={stepper}><Icon name="chevR" /></Tap>
        </View>
      ) : null}

      <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>Tags</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {tagList.map((t) => <Chip key={t} label={t} selected={tags.includes(t)} onPress={() => toggleTag(t)} />)}
      </View>

      {discipline === "boulder" ? (
        <>
          <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>Wall angle</Text>
          <Slider<WallStyleId> label="Wall angle" stops={WALL_STOPS} value={bWall} onChange={setBWall} unsetText="Pick the closest" />
          <Text v="section" style={{ marginTop: 16, marginBottom: 4 }}>Grade</Text>
          <GradeStrip cells={bCells} value={bGrade} onChange={(k) => setBGrade(String(k))} resetKey={`b:${visible}:${system}`} />
        </>
      ) : (
        <>
          <Text v="section" style={{ marginTop: 16, marginBottom: 8 }}>Grade</Text>
          <Segmented options={[{ value: "yds", label: "YDS" }, { value: "french", label: "French" }]} value={rSystem} onChange={(s) => { setRSystem(s as RopedSystem); setRGrade(null); }} />
          <View style={{ marginTop: 6 }}><GradeStrip cells={rCells} value={rGrade} onChange={(k) => setRGrade(String(k))} resetKey={`r:${visible}:${rSystem}`} /></View>
        </>
      )}
    </Sheet>
  );
}
