import { auroraProvider } from "./aurora";

/**
 * Touchstone Board (Aurora platform). The BLE name substring and LEDs per hold were read from the official app's resources
 * (`led_kit_name_substring`, `leds_per_hold`); the account flow has not been exercised with a real account.
 */
export const touchstone = auroraProvider({ id: "touchstone", name: "Touchstone Board", domain: "touchstoneboardapp.com", bleName: "Touchstone" });
