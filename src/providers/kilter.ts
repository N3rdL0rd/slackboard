import { auroraBle } from "./aurora";
import type { Provider } from "../core/provider";
import { KILTER_PORTAL } from "../core/kilterApi";
import { grades } from "../data/grades";

const IDP = "https://idp.kiltergrips.com/realms/kilter/protocol/openid-connect";

/**
 * Kilter Board on the service that replaced the Aurora-hosted one in March 2026 (docs/KILTER_PROVIDER.md). Sign-in is the
 * account's email address. Its difficulty numbers are the Aurora ones, so the shared grade scale applies as it is.
 *
 * Only what the app can do against the new service is switched on; a capability turns on when its requests have been checked
 * against the official app. The Bluetooth packets are Aurora's (the boards are the same hardware), with two LEDs per hold as
 * the Aurora-era app used; they have not been tried with the new app's firmware.
 */
export const kilter: Provider = {
  id: "kilter",
  kind: "remote",
  backend: "kilter",
  name: "Kilter Board",
  host: KILTER_PORTAL,
  imgHost: `${KILTER_PORTAL}/image`,
  links: {
    climb: () => "",
    circuit: () => "",
    // The reset form lives on the sign-in page of Kilter's identity server.
    forgotPassword: `${IDP}/auth?client_id=kilter&response_type=code&scope=openid&redirect_uri=${encodeURIComponent("https://portal.kiltergrips.com/")}`,
    createAccount: "https://app.kiltergrips.com/",
    terms: "https://app.kiltergrips.com/terms",
    privacy: "https://app.kiltergrips.com/privacy",
    workoutImage: () => "",
  },
  capabilities: { circuits: true, publicCircuits: false, follow: false, leaderboards: false, explore: false, setClimbs: false, workouts: false, logbook: false, litHistory: false },
  ble: auroraBle("Kilter", 2),
  commonGrade: (d) => grades.toCommon(d),
  fromCommonGrade: (g) => grades.fromCommon(g),
};
