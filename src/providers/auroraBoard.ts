import { auroraProvider } from "./aurora";

/**
 * Aurora Board (Aurora platform). The official app uses two LEDs per hold (`leds_per_hold`), so the V2 power limiter must
 * account for both; the account flow has not been exercised with a real account.
 */
export const auroraBoard = auroraProvider({ id: "aurora", name: "Aurora Board", domain: "auroraboardapp.com", bleName: "Aurora", ledsPerHold: 2 });
