import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { planActions, useCurrentPlan, usePlannerStore } from "../state/planner";
import { Button, LinkButton, Sheet } from "./parts";
import { Text } from "./Text";

/** The plan's management actions: pause, rebuild, tests, delete. Shared by the Train tab and the main menu's dial. */
export function PlanOptionsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const plan = useCurrentPlan();
  const actions = planActions();
  const [confirm, setConfirm] = useState(false);
  const close = () => { setConfirm(false); onClose(); };
  return (
    <Sheet visible={visible} onClose={close} title={confirm ? "Delete this plan?" : "Plan options"}
      footer={confirm && plan ? <Button variant="danger" label="Delete" onPress={() => { void usePlannerStore.getState().removePlan(plan.id); close(); }} /> : undefined}>
      {confirm ? <Text v="secondary">The plan and its sessions are removed. Training you logged stays in your log.</Text> : (
        <View style={{ gap: 8 }}>
          {plan?.status === "active" ? <Button variant="secondary" label="Pause the plan" onPress={() => { void actions.setStatus("paused"); close(); }} /> : null}
          <Button variant="secondary" label="Rebuild the plan" onPress={() => { close(); router.push("/plan-setup"); }} />
          <Button variant="secondary" label="Tests" onPress={() => { close(); router.push("/plan-test"); }} />
          <LinkButton label="Delete the plan" icon="trash" danger onPress={() => setConfirm(true)} />
        </View>
      )}
    </Sheet>
  );
}
