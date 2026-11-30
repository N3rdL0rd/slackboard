import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { doneKey } from "../core/mergedLog";
import { newProject, type Project } from "../core/projects";
import { useProjects, useProjectsStore } from "../state/projects";
import { useData } from "../state/data";
import { grades } from "../data/grades";
import { ROPED_GRADES, ropedBand, ropedValue, type RopedSystem } from "../data/ropedGrades";
import { gradeOptions, styleOfAngle, WALL_STOPS, wallStyle, type WallStyleId } from "../core/outside";
import { Button, GradeChip, IconButton, Segmented, SectionLabel, Sheet, Tap } from "../ui/parts";
import { GradeStrip } from "../ui/GradeStrip";
import { Slider } from "../ui/Slider";
import { Text } from "../ui/Text";
import { c, r } from "../theme";

type LocalKind = "boulder" | "roped";
const input = { minHeight: 48, borderRadius: r.input, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, color: c.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, fontFamily: "Barlow_400Regular" } as const;

/** Projects are climbs being worked on: board climbs added from their screen, and local boulders or routes added here. */
export default function Projects() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const projects = useProjects();
  const done = useData((d) => d.done);
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [actions, setActions] = useState<Project | null>(null);

  const finished = (p: Project) => p.doneAt != null || (p.kind === "board" && done.get(doneKey(p.provider, p.climbId, p.angle ?? 0)) === "sent");
  const active = projects.filter((p) => !finished(p));
  const doneProjects = projects.filter(finished);

  const open = (p: Project) => {
    if (p.kind === "board") router.push({ pathname: "/climb/[uuid]", params: { uuid: p.climbId, provider: p.provider, angle: String(p.angle ?? 0) } });
    else setEditing(p);
  };
  const band = (p: Project) => (p.kind === "roped" ? ropedBand(p.gradeValue) : grades.band(p.gradeValue));

  const row = (p: Project) => (
    <Tap key={p.id} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.gradeLabel}. ${finished(p) ? "Done" : "Project"}`} onPress={() => open(p)}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text v="climbName" numberOfLines={1}>{p.name}</Text>
        <Text v="secondary" numberOfLines={1}>{`${p.venue || (p.kind === "board" ? "Board" : p.kind === "roped" ? "Roped" : "Boulder")}${p.angle != null ? ` · ${p.angle}°` : ""}${p.note ? ` · ${p.note}` : ""}`}</Text>
      </View>
      <GradeChip band={band(p)} label={p.gradeLabel || "Project"} />
      <IconButton icon="more" label={`${p.name} options`} onPress={() => setActions(p)} />
    </Tap>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 56, paddingHorizontal: 4 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text v="sheetTitle" style={{ flex: 1 }}>Projects</Text>
        <IconButton icon="plus" label="Add a project" onPress={() => setEditing("new")} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 10 }}>
        <Text v="secondary">Climbs you are working on. A board project is added from the climb’s More menu.</Text>
        {active.length === 0 ? <Text v="secondary" style={{ marginTop: 12 }}>Nothing in progress. Open a climb and choose “Add to projects”.</Text> : active.map(row)}
        {doneProjects.length > 0 ? (
          <>
            <View style={{ marginTop: 12 }}><SectionLabel>Done</SectionLabel></View>
            {doneProjects.map(row)}
          </>
        ) : null}
      </ScrollView>

      <Sheet visible={!!actions} onClose={() => setActions(null)} title={actions?.name ?? ""}>
        {actions && (
          <View style={{ gap: 8 }}>
            <Button variant="secondary" label="Open" onPress={() => { const p = actions; setActions(null); open(p); }} />
            {actions.kind === "board" ? (
              <Text v="secondary">A board project is marked done when you send the climb at this angle.</Text>
            ) : (
              <Button variant="secondary" label={actions.doneAt ? "Reopen" : "Mark done"} onPress={() => { void useProjectsStore.getState().setDone(actions.id, !actions.doneAt); setActions(null); }} />
            )}
            {actions.kind !== "board" ? <Button variant="secondary" label="Edit" onPress={() => { const p = actions; setActions(null); setEditing(p); }} /> : null}
            <Button variant="danger" label="Remove" onPress={() => { void useProjectsStore.getState().remove(actions.id); setActions(null); }} />
          </View>
        )}
      </Sheet>

      {editing && <ProjectSheet existing={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </View>
  );
}

function ProjectSheet({ existing, onClose }: { existing: Project | null; onClose: () => void }) {
  const [kind, setKind] = useState<LocalKind>(existing?.kind === "roped" ? "roped" : "boulder");
  const [name, setName] = useState(existing?.name ?? "");
  const [venue, setVenue] = useState(existing?.venue ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [system, setSystem] = useState<"v" | "font" | "yds" | "french">(existing?.gradeSystem ?? "v");
  const [grade, setGrade] = useState<string | null>(existing?.gradeLabel ?? null);
  const [wall, setWall] = useState<WallStyleId | null>(existing?.angle != null ? styleOfAngle(existing.angle) : null);
  const [error, setError] = useState("");
  const roped = kind === "roped";

  const cells = useMemo(() => {
    if (roped) return ROPED_GRADES.map((g) => ({ key: g[system as RopedSystem], primary: g[system as RopedSystem], secondary: system === "yds" ? g.french : g.yds, band: ropedBand(g.value) }));
    return gradeOptions(grades, system as "v" | "font").map((g) => ({ key: g.label, primary: g.label, band: grades.band(g.difficulty) }));
  }, [roped, system]);

  const pickKind = (k: LocalKind) => {
    setKind(k);
    setSystem(k === "roped" ? "yds" : "v");
    setGrade(null);
    setWall(null);
  };
  const pickSystem = (s: "v" | "font" | "yds" | "french") => { setSystem(s); setGrade(null); };

  const save = async () => {
    if (!name.trim()) { setError("Give it a name."); return; }
    if (!grade) { setError("Pick a grade."); return; }
    const value = roped ? ropedValue(system as RopedSystem, grade) : gradeOptions(grades, system as "v" | "font").find((g) => g.label === grade)?.difficulty ?? null;
    if (value == null) { setError("Pick a grade."); return; }
    const id = existing?.id ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const project = newProject({
      id, createdAt: existing?.createdAt, kind, provider: "", climbId: existing?.climbId || id,
      name, gradeLabel: grade, gradeValue: value, gradeSystem: system, angle: roped ? null : wall ? wallStyle(wall).angle : null, venue, note,
      doneAt: existing?.doneAt ?? null,
    });
    await useProjectsStore.getState().save(project);
    onClose();
  };

  return (
    <Sheet visible onClose={onClose} title={existing ? "Edit project" : "Add a project"}
      footer={<Button label="Save" onPress={() => void save()} />}>
      <Segmented<LocalKind> options={[{ value: "boulder", label: "Boulder" }, { value: "roped", label: "Roped" }]} value={kind} onChange={pickKind} />
      <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={c.placeholder} accessibilityLabel="Project name" style={{ ...input, marginTop: 10 }} />
      <TextInput value={venue} onChangeText={setVenue} placeholder={roped ? "Gym or crag (optional)" : "Gym or crag (optional)"} placeholderTextColor={c.placeholder} accessibilityLabel="Place" style={{ ...input, marginTop: 8 }} />
      <View style={{ marginTop: 12 }}><SectionLabel>Grade</SectionLabel></View>
      <Segmented options={roped ? [{ value: "yds", label: "YDS" }, { value: "french", label: "French" }] : [{ value: "v", label: "V scale" }, { value: "font", label: "Font" }]}
        value={system} onChange={(s) => pickSystem(s as typeof system)} />
      <View style={{ marginTop: 6 }}><GradeStrip cells={cells} value={grade} onChange={(k) => setGrade(String(k))} resetKey={`${kind}:${system}`} /></View>
      {!roped ? (
        <>
          <View style={{ marginTop: 12 }}><SectionLabel>Wall angle</SectionLabel></View>
          <Slider<WallStyleId> label="Wall angle" stops={WALL_STOPS} value={wall} onChange={setWall} unsetText="Pick the closest" />
        </>
      ) : null}
      <TextInput value={note} onChangeText={setNote} placeholder="Beta or a reminder (optional)" placeholderTextColor={c.placeholder} accessibilityLabel="Note" multiline style={{ ...input, minHeight: 70, marginTop: 10, textAlignVertical: "top" }} />
      {error ? <Text v="secondary" style={{ color: c.danger, marginTop: 8 }}>{error}</Text> : null}
    </Sheet>
  );
}
