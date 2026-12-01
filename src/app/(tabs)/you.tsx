import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { weekStartDay } from "../../core/days";
import { getProvider } from "../../providers";
import { useData } from "../../state/data";
import { useGoals } from "../../state/goals";
import { useProjects } from "../../state/projects";
import { useProfile } from "../../state/social";
import { commonLabel, useOverview } from "../../state/stats";
import { useBoard, useStore } from "../../state/store";
import { useActivities, useTodayInfo } from "../../state/today";
import { usePermissions, useUserId, useUsername } from "../../state/useActive";
import { Avatar } from "../../ui/Avatar";
import { Icon, type IconName } from "../../ui/Icon";
import { IconButton, Tap } from "../../ui/parts";
import { Dot } from "../../ui/StreakSheet";
import { Text } from "../../ui/Text";
import { UpdateBanner } from "../../ui/UpdateBanner";
import { c, r } from "../../theme";

/** You: who you are, how this week is going, your progress, and your own collections. */
export default function You() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = useUserId();
  const username = useUsername();
  const settings = useStore((s) => s.settings);
  const accounts = useStore((s) => s.accounts);
  const current = useBoard();
  const circuits = useData((d) => d.circuits);
  const projects = useProjects();
  const goals = useGoals();
  const permissions = usePermissions();
  const { profile } = useProfile(me);
  const info = useTodayInfo();
  const activities = useActivities();
  const overview = useOverview(8);

  const caps = getProvider(current?.spec.provider).capabilities;
  const canSet = permissions.has("set_boulder") || permissions.has("set_route");
  const display = settings.gradeDisplay;
  const weekStart = weekStartDay(info.today);
  const weekSessions = new Set(activities.filter((a) => a.day >= weekStart && a.day <= info.today).map((a) => a.day)).size;
  const activeGoals = goals.filter((g) => g.status === "active").length;
  const accountCount = Object.keys(accounts).length;
  const working = overview.working != null ? `Working ${commonLabel(overview.working, display)}` : "No sends yet";

  return (
    <View style={{ flex: 1, backgroundColor: c.ground, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 8 }}>
        <Text v="screenTitle" style={{ flex: 1 }}>You</Text>
        <IconButton icon="gear" label="Settings" onPress={() => router.push("/settings")} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 24 + insets.bottom }}>
        {accountCount > 1 ? (
          <Tap accessibilityRole="button" accessibilityLabel={`Multiple accounts. ${accountCount} signed in. Open accounts`} onPress={() => router.push("/accounts")}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
            <Icon name="you" size={22} color={c.text} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text v="bodyStrong">Multiple accounts</Text>
              <Text v="secondary" numberOfLines={1}>{accountCount} signed in · @{username} active</Text>
            </View>
            <Icon name="chevR" size={20} color={c.muted} />
          </Tap>
        ) : null}

        <UpdateBanner />

        <View style={{ gap: 14 }}>
          <Tap accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => me != null && router.push({ pathname: "/profile/[id]", params: { id: String(me) } })}
            style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <Avatar path={profile?.avatar} name={profile?.name || username} size={64} />
            <View style={{ flex: 1 }}>
              <Text v="climbName" numberOfLines={1}>{profile?.name || username}</Text>
              <Text v="secondary">@{username}</Text>
            </View>
            <IconButton icon="edit" label="Edit profile" onPress={() => router.push("/edit-profile")} />
          </Tap>

          {profile ? (
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Stat label="Followers" value={profile.followers} onPress={() => router.push({ pathname: "/follows/[id]", params: { id: String(profile.id), type: "followers" } })} />
              <Stat label="Following" value={profile.following} onPress={() => router.push({ pathname: "/follows/[id]", params: { id: String(profile.id), type: "followees" } })} />
            </View>
          ) : null}

          {profile && profile.followRequests > 0 ? (
            <Tap accessibilityRole="button" onPress={() => router.push("/activity")} style={{ padding: 14, borderRadius: r.card, backgroundColor: c.raised, borderWidth: 1, borderColor: c.lineStrong }}>
              <Text v="bodyStrong">{profile.followRequests} follow {profile.followRequests === 1 ? "request" : "requests"}</Text>
              <Text v="caption">Open Activity to accept or decline</Text>
            </Tap>
          ) : null}
        </View>

        <View style={{ gap: 8 }}>
          <Text v="section">This week</Text>
          <Tap accessibilityRole="button" accessibilityLabel={`${info.goal?.title ?? "No active goal"}. Open goals`} onPress={() => router.push("/goals")}
            style={{ padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, gap: 3 }}>
            {info.goal ? (
              <>
                <Text v="bodyStrong" numberOfLines={1}>{info.goal.title}</Text>
                <Text v="secondary" numberOfLines={1}>{info.goal.summary}</Text>
                <View style={{ height: 5, borderRadius: 2.5, backgroundColor: c.raised, overflow: "hidden", marginTop: 5 }}>
                  <View style={{ width: `${Math.round(info.goal.progress * 100)}%`, height: 5, backgroundColor: c.text }} />
                </View>
              </>
            ) : (
              <>
                <Text v="bodyStrong">No active goal</Text>
                <Text v="secondary">Set one to keep a target in view.</Text>
              </>
            )}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 9 }}>
              <Text v="bodyStrong" style={{ fontSize: 14 }}>{info.streak.current > 0 ? `${info.streak.current} ${info.streak.current === 1 ? "day" : "days"}` : "No streak yet"}</Text>
              {info.streak.current > 0 ? (
                <View style={{ flexDirection: "row", gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {info.dots.map((d) => <Dot key={d.day} mark={d.mark} size={7} />)}
                </View>
              ) : null}
              <View style={{ flex: 1 }} />
              <Text v="secondary" style={{ fontSize: 12 }}>{weekSessions} {weekSessions === 1 ? "session" : "sessions"}</Text>
            </View>
          </Tap>
        </View>

        <View style={{ gap: 8 }}>
          <Text v="section">Progress</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <ProgressCard icon="chart" title="Stats" sub={working} onPress={() => router.push("/stats")} />
            <ProgressCard icon="target" title="Goals" sub={activeGoals ? `${activeGoals} active` : "No active goals"} onPress={() => router.push("/goals")} />
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <ProgressCard icon="climb" title="Projects" sub="Working climbs" onPress={() => router.push("/projects")} />
            <ProgressCard icon="calendar" title="Reviews" sub="Weekly · Yearly" onPress={() => router.push("/review")} />
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text v="section">Your climbing</Text>
          <YourRow icon="rope" title="Circuits" sub={`${circuits.length} ${circuits.length === 1 ? "list" : "lists"}`} onPress={() => router.push("/circuits")} />
          {canSet ? <YourRow icon="edit" title="Drafts you set" sub="Climbs you set" onPress={() => router.push("/drafts")} /> : null}
        </View>

        {!settings.trainTab ? (
          <View style={{ gap: 8 }}>
            <Text v="section">Training</Text>
            <YourRow icon="timer" title="Interval timer" sub="A simple timer for sets" onPress={() => router.push("/timer")} />
            {caps.workouts ? <YourRow icon="climb" title="Climb workouts" sub="Ready-made board sessions" onPress={() => router.push("/climb-workouts")} /> : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, onPress }: { label: string; value: number; onPress: () => void }) {
  return (
    <Tap accessibilityRole="button" onPress={onPress} style={{ flex: 1, backgroundColor: c.card, borderRadius: r.card, padding: 12, borderWidth: 1, borderColor: c.line }}>
      <Text v="numeral" style={{ fontSize: 22 }}>{value}</Text>
      <Text v="caption">{label}</Text>
    </Tap>
  );
}

function ProgressCard({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  return (
    <Tap accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={onPress}
      style={{ flex: 1, minHeight: 76, padding: 12, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Icon name={icon} size={22} color={c.text} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text v="bodyStrong" style={{ fontSize: 15 }} numberOfLines={1}>{title}</Text>
        <Text v="secondary" style={{ fontSize: 12 }} numberOfLines={1}>{sub}</Text>
      </View>
    </Tap>
  );
}

function YourRow({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  return (
    <Tap accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`} onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: r.card, backgroundColor: c.card, borderWidth: 1, borderColor: c.line }}>
      <Icon name={icon} size={22} color={c.text} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text v="bodyStrong" style={{ fontSize: 15 }} numberOfLines={1}>{title}</Text>
        <Text v="secondary" style={{ fontSize: 12 }} numberOfLines={1}>{sub}</Text>
      </View>
      <Icon name="chevR" size={20} color={c.muted} />
    </Tap>
  );
}
