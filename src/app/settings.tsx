import { DEFAULT_PROVIDER } from "../providers";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { GradeDisplay } from "../core/grades";
import { signOutAll } from "../state/auth";
import { useData } from "../state/data";
import { useStore } from "../state/store";
import type { NudgeLevel } from "../core/settings";
import { deleteUserReq, submit } from "../core/api";
import { sessionFor } from "../state/session";
import { Slider } from "../ui/Slider";
import { Button, IconButton, Segmented, SectionLabel, Sheet, SwitchRow } from "../ui/parts";
import { NotificationSettings } from "../ui/NotificationSettings";
import { Stepper } from "../ui/Stepper";
import { ROPED_GRADES, ropedLabel } from "../data/ropedGrades";
import { MAX_V } from "../core/ropedEquivalence";
import { useRopedLogs } from "../state/roped";
import { commonLabel } from "../state/stats";
import { Text } from "../ui/Text";
import { CrashLogSettings } from "../ui/CrashLogSettings";
import { WidgetSettings } from "../ui/WidgetSettings";
import { UpdateSettings } from "../ui/UpdateSettings";
import { c, r, role as roleTokens, type RoleName } from "../theme";

export default function Settings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const s = useStore((x) => x.settings);
  const patch = useStore((x) => x.patchSettings);
  // Seven quick taps on About unlock the developer menu.
  const aboutTaps = useRef({ n: 0, at: 0 });
  const [aboutNote, setAboutNote] = useState("");
  const tapAbout = () => {
    const now = Date.now();
    const t = aboutTaps.current;
    t.n = now - t.at < 1500 ? t.n + 1 : 1;
    t.at = now;
    if (s.developer) return;
    if (t.n >= 7) { patch({ developer: true }); setAboutNote("Developer menu unlocked."); }
    else if (t.n >= 4) setAboutNote(`${7 - t.n} more taps to unlock the developer menu.`);
  };
  const ropedSystem = useRopedLogs()[0]?.gradeSystem ?? "yds";
  const accounts = useStore((x) => x.accounts);
  const blockedCount = useData((d) => d.blocked.size);
  const roles: { n: RoleName; l: string }[] = [{ n: "start", l: "Start" }, { n: "middle", l: "Middle" }, { n: "finish", l: "Finish" }, { n: "foot", l: "Foot only" }];
  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", height: 56, paddingHorizontal: 4 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <Text v="sheetTitle">Settings</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + insets.bottom }}>
        <SectionLabel>Grades</SectionLabel>
        <Segmented<GradeDisplay> options={[{ value: "both", label: "V and Font" }, { value: "v", label: "V only" }, { value: "font", label: "Font only" }]} value={s.gradeDisplay} onChange={(gradeDisplay) => patch({ gradeDisplay })} />

        <SectionLabel>Working grade</SectionLabel>
        <SwitchRow label="Count roped climbs" help="Counts roped sends toward your boulder grade, using the pair below." value={s.ropedWorking} onChange={(ropedWorking) => patch({ ropedWorking })} />
        {s.ropedWorking ? (
          <View style={{ gap: 4, marginTop: 8 }}>
            <Text v="secondary">I count these as about equal:</Text>
            <Stepper label="Roped" value={ropedLabel(s.ropedEquivalence.ircra, ropedSystem) ?? String(s.ropedEquivalence.ircra)}
              min={s.ropedEquivalence.ircra <= ROPED_GRADES[0].value} max={s.ropedEquivalence.ircra >= ROPED_GRADES[ROPED_GRADES.length - 1].value}
              onChange={(d) => patch({ ropedEquivalence: { ...s.ropedEquivalence, ircra: s.ropedEquivalence.ircra + d } })} />
            <Stepper label="Boulder" value={commonLabel(s.ropedEquivalence.v, s.gradeDisplay)} min={s.ropedEquivalence.v <= 0} max={s.ropedEquivalence.v >= MAX_V}
              onChange={(d) => patch({ ropedEquivalence: { ...s.ropedEquivalence, v: s.ropedEquivalence.v + d } })} />
            <Text v="caption">Every step up or down the roped list moves the boulder equivalent by half a V grade.</Text>
          </View>
        ) : null}

        <SectionLabel>Reading the board</SectionLabel>
        <View style={{ flexDirection: "row", justifyContent: "space-between", padding: 14, borderRadius: r.card, backgroundColor: c.board, borderWidth: 1, borderColor: c.line }}>
          {roles.map(({ n, l }) => {
            const col = s.highContrast ? roleTokens.highContrast : roleTokens[n].color;
            const shape = roleTokens[n].shape as string;
            const show = s.shapes || s.highContrast;
            return (
              <View key={n} style={{ alignItems: "center", gap: 6 }}>
                <View style={{ width: 22, height: 22, borderWidth: 3.5, borderColor: col,
                  borderRadius: !show || shape === "circle" ? 11 : shape === "square" ? 2 : 0, transform: shape === "diamond" && show ? [{ rotate: "45deg" }, { scale: 0.8 }] : [] }} />
                <Text v="caption">{l}</Text>
              </View>
            );
          })}
        </View>
        <SwitchRow label="Shapes as well as colors" value={s.shapes || s.highContrast} onChange={(shapes) => patch({ shapes })} />
        <SwitchRow label="High contrast" help="Chalk-white holds, shapes forced on" value={s.highContrast} onChange={(highContrast) => patch({ highContrast })} />
        <SwitchRow label="Haptics" help="Taps you can feel when swiping, turning the angle dial, logging and during the timer" value={s.haptics !== false} onChange={(haptics) => patch({ haptics })} />
        <SwitchRow label="Auto connect" value={s.autoConnect} onChange={(autoConnect) => patch({ autoConnect })} />
        <SwitchRow label="Train tab" help="A tab for training. Hide it if you only climb; the interval timer stays under You." value={s.trainTab} onChange={(trainTab) => patch({ trainTab })} />

        <SectionLabel>Motivation and rest</SectionLabel>
        <SwitchRow label="Motivation lines" help="A line on the Climb tab when a milestone is close." value={s.motivation} onChange={(motivation) => patch({ motivation })} />
        <SwitchRow label="Rest advice" help="A line on the Climb tab after hard days." value={s.nudges !== "off"} onChange={(on) => patch({ nudges: on ? "standard" : "off" })} />
        {s.nudges !== "off" ? (
          <>
            <Slider<NudgeLevel> label="How readily rest is suggested" stops={[{ value: "relaxed", label: "Relaxed" }, { value: "standard", label: "Standard" }, { value: "keen", label: "Keen" }]} value={s.nudges as NudgeLevel} onChange={(nudges) => patch({ nudges })} />
            <Text v="caption" style={{ marginTop: 6 }}>Relaxed speaks up after 3 days in a row. Standard also after 2 hard days in a row. Keen after any 2 in a row.</Text>
          </>
        ) : null}

        <NotificationSettings />

        <SectionLabel>Privacy</SectionLabel>
        <SwitchRow label="Log climbs I light up" help={`Each board brand keeps a Recently lit history for each controller. Turn this off and Slackboard won't add the climbs you light up to it.`} value={s.logLit} onChange={(logLit) => patch({ logLit })} />
        <Pressable accessibilityRole="button" onPress={() => router.push("/blocked")} style={{ minHeight: 56, justifyContent: "center", paddingHorizontal: 16, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, marginTop: 8 }}>
          <Text v="bodyStrong">Blocked climbs</Text>
          <Text v="caption">{blockedCount === 1 ? "1 climb hidden from lists" : `${blockedCount} climbs hidden from lists`}</Text>
        </Pressable>

        <WidgetSettings />

        <UpdateSettings />

        <CrashLogSettings />

        <SectionLabel>Accounts</SectionLabel>
        <Pressable accessibilityRole="button" onPress={() => router.push("/accounts")} style={{ minHeight: 56, justifyContent: "center", paddingHorizontal: 16, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
          <Text v="bodyStrong">Accounts and sign out</Text>
          <Text v="caption">{Object.keys(accounts).length === 1 ? "1 account" : `${Object.keys(accounts).length} accounts`}, one per board brand</Text>
        </Pressable>

        <SectionLabel>Data</SectionLabel>
        <Pressable accessibilityRole="button" onPress={() => router.push("/export")} style={{ minHeight: 56, justifyContent: "center", paddingHorizontal: 16, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
          <Text v="bodyStrong">Export your data</Text>
          <Text v="caption">A backup file of your boards, logs and settings</Text>
        </Pressable>

        <Pressable accessibilityRole="button" accessibilityLabel="About" onPress={tapAbout}><SectionLabel>About</SectionLabel></Pressable>
        <Text v="secondary">Slackboard is an independent project and is not affiliated with or endorsed by any board maker.</Text>
        {aboutNote ? <Text v="caption" aria-live="polite" style={{ marginTop: 6 }}>{aboutNote}</Text> : null}

        {s.developer ? (
          <>
            <SectionLabel>Developer</SectionLabel>
            <View style={{ gap: 8 }}>
              <Button variant="secondary" label="Developer hub" onPress={() => router.push("/dev")} />
              <Button variant="secondary" label="Hide the developer menu" onPress={() => patch({ developer: false })} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
