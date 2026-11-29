import { auroraProvider } from "./aurora";

/**
 * So iLL Board (Aurora platform). The BLE name substring and LEDs per hold were read from the official app's resources
 * (`led_kit_name_substring`, `leds_per_hold`); the account flow has not been exercised with a real account.
 */
export const soill = auroraProvider({ id: "soill", name: "So iLL Board", domain: "soillboardapp.com", bleName: "So iLL" });
