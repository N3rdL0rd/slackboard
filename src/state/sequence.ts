import type { ClimbRef } from "../core/provider";

/**
 * The run of climbs a climb screen pages through when you swipe or tap next/previous: a circuit, a workout, search
 * results. A route token ties the run to the detail screen opened from it. A run can mix providers, so each
 * climb's provider is kept beside its id.
 */
interface Sequence {
  token: string | null;
  ids: string[] | null;
  /** Provider of each climb in `ids`, when it is not the open board's. */
  providers: Record<string, string>;
  /** Shown on the climb screen, e.g. the circuit's name. */
  label: string | null;
}

const NO_SEQUENCE: Sequence = { ids: null, providers: {}, label: null, token: null };
let activeSequence = NO_SEQUENCE;
let lastToken = 0;

export function sequenceFor(token: string | undefined): Sequence {
  return activeSequence.token === token ? activeSequence : NO_SEQUENCE;
}

/** Items are ids (the open board's provider) or refs (any provider). Pass the returned token to the climb route. */
export function setSequence(items: (string | ClimbRef)[] | null, label: string | null = null): string | undefined {
  const providers: Record<string, string> = {};
  const ids = items ? items.map((x) => { if (typeof x === "string") return x.toUpperCase(); providers[x.id.toUpperCase()] = x.provider; return x.id.toUpperCase(); }) : null;
  const token = ids ? String(++lastToken) : undefined;
  activeSequence = token ? { ids, providers, label, token } : NO_SEQUENCE;
  return token;
}
