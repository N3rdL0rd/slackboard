import type { Provider, ProviderId } from "../core/provider";
import { auroraBoard } from "./auroraBoard";
import { decoy } from "./decoy";
import { grasshopper } from "./grasshopper";
import { kilter } from "./kilter";
import { moonboard } from "./moonboard";
import { soill } from "./soill";
import { tension } from "./tension";
import { touchstone } from "./touchstone";

/** Every service the app can talk to. Adding another Aurora brand or a different backend is one more entry here. */
export const providers: Provider[] = [tension, decoy, grasshopper, soill, touchstone, auroraBoard, kilter, moonboard];

export const DEFAULT_PROVIDER: Provider = tension;

export function getProvider(id: ProviderId | undefined | null): Provider {
  return providers.find((p) => p.id === id) ?? DEFAULT_PROVIDER;
}
