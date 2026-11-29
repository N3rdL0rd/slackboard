/**
 * Client for the Kilter Board service that replaced the Aurora-hosted one (see docs/KILTER_PROVIDER.md). Sign-in is Keycloak
 * (`idp.kiltergrips.com`), data is the portal REST API plus a PowerSync stream. Everything takes a `fetch` so tests and the app
 * (which needs streaming) choose their own.
 */
import { SyncError } from "./sync";

export const KILTER_IDP = "https://idp.kiltergrips.com/realms/kilter/protocol/openid-connect/token";
export const KILTER_PORTAL = "https://portal.kiltergrips.com/api";
export const KILTER_SYNC = "https://sync1.kiltergrips.com";
export const KILTER_CLIENT_ID = "kilter";
/**
 * Kilter tells its app and its admin portal apart partly by user agent. Slackboard is an app client, so it sends the app's agent.
 * PLACEHOLDER: the app is a Flutter build and sends Dart's default agent; the exact string must be confirmed from its traffic.
 */
export const KILTER_USER_AGENT = "Dart/3.9 (dart:io)";

export interface KilterTokens {
  access: string;
  /** Offline refresh token: the only secret kept on the device. */
  refresh: string;
  /** Epoch milliseconds the access token stops working. */
  expiresAt: number;
  /** The account's id (the token's `sub`). */
  sub: string;
}

export type KilterSignIn = { ok: true; tokens: KilterTokens; username: string } | { ok: false; reason: "invalid" | "rate_limited" | "network" | "server" };

const headers = (extra: Record<string, string> = {}) => ({ Accept: "application/json", "User-Agent": KILTER_USER_AGENT, ...extra });

/** Claims of a JWT's payload, without verifying it (the server does that). */
export function jwtClaims(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  try {
    return JSON.parse(decodeURIComponent(Array.from(atob(b64), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""))) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function tokensFrom(body: Record<string, unknown>, now: number): KilterTokens {
  const access = String(body.access_token);
  return { access, refresh: String(body.refresh_token), expiresAt: now + Number(body.expires_in ?? 300) * 1000, sub: String(jwtClaims(access).sub ?? "") };
}

async function tokenRequest(form: Record<string, string>, fetchImpl: typeof fetch): Promise<Response> {
  return fetchImpl(KILTER_IDP, {
    method: "POST",
    credentials: "omit",
    headers: headers({ "Content-Type": "application/x-www-form-urlencoded" }),
    body: Object.entries(form).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&"),
  });
}

/**
 * Signs in with the account's email address and password. The official app uses the browser flow, which only accepts the
 * official app's redirect, so the password grant is the one route open to another client. The password is not kept.
 */
export async function kilterSignIn(email: string, password: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<KilterSignIn> {
  let res: Response;
  try {
    res = await tokenRequest({ grant_type: "password", client_id: KILTER_CLIENT_ID, scope: "openid offline_access", username: email, password }, fetchImpl);
  } catch {
    return { ok: false, reason: "network" };
  }
  if (res.status === 401 || res.status === 400) return { ok: false, reason: "invalid" };
  if (res.status === 429) return { ok: false, reason: "rate_limited" };
  if (!res.ok) return { ok: false, reason: "server" };
  const tokens = tokensFrom((await res.json()) as Record<string, unknown>, now);
  const claims = jwtClaims(tokens.access);
  return { ok: true, tokens, username: String(claims.preferred_username ?? email) };
}

/** Trades the refresh token for a fresh access token. A refresh the server refuses means the user must sign in again (401). */
export async function kilterRefresh(refresh: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<KilterTokens> {
  let res: Response;
  try {
    res = await tokenRequest({ grant_type: "refresh_token", client_id: KILTER_CLIENT_ID, refresh_token: refresh }, fetchImpl);
  } catch (e) {
    throw new SyncError(`Network error: ${(e as Error).message}`);
  }
  if (res.status === 400 || res.status === 401) throw new SyncError("Session expired", 401);
  if (!res.ok) throw new SyncError(`Sign-in service failed (${res.status})`, res.status);
  const t = tokensFrom((await res.json()) as Record<string, unknown>, now);
  // The server may or may not rotate the refresh token; keep the old one when it sent none.
  return { ...t, refresh: t.refresh === "undefined" ? refresh : t.refresh };
}

/** Access tokens in use, so each sync run and each request does not hit the identity server. */
const cache = new Map<string, KilterTokens>();
/** Refresh this long before expiry. */
const SKEW_MS = 60_000;

/**
 * A usable access token for a stored refresh token. `onRotate` is told when the server issued a new refresh token, which the
 * caller must store in place of the old one.
 */
export async function kilterAccess(refresh: string, fetchImpl: typeof fetch = fetch, onRotate?: (t: KilterTokens) => void, now = Date.now()): Promise<KilterTokens> {
  const hit = cache.get(refresh);
  if (hit && hit.expiresAt - SKEW_MS > now) return hit;
  const t = await kilterRefresh(refresh, fetchImpl, now);
  cache.set(refresh, t);
  if (t.refresh !== refresh) {
    cache.set(t.refresh, t);
    onRotate?.(t);
  }
  return t;
}

export const forgetKilterAccess = (refresh: string) => { cache.delete(refresh); };

// ---- portal -----------------------------------------------------------------------------------

async function portal<T>(access: string, path: string, init: { method?: string; body?: unknown } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${KILTER_PORTAL}${path}`, {
      method: init.method ?? "GET",
      credentials: "omit",
      headers: headers({ Authorization: `Bearer ${access}`, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) }),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (e) {
    throw new SyncError(`Network error: ${(e as Error).message}`);
  }
  if (res.status === 401) throw new SyncError("Session expired", 401);
  if (!res.ok) throw new SyncError(`Kilter request failed (${res.status})`, res.status);
  return (await res.json()) as T;
}

export interface KilterClimb {
  climbUuid: string;
  climbConcat: string;
  name: string;
  description: string;
  edgeLeft: number;
  edgeRight: number;
  edgeBottom: number;
  edgeTop: number;
  frameCount: number;
  framesPace: number;
  userUuid: string;
  username: string;
  productName: string;
  productLayoutUuid: string;
  allowMatch: boolean;
  isDraft: boolean;
  isListed: boolean;
  accumulatedHoldSetValue: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClimbQuery {
  productName: string;
  edgeLeft: number;
  edgeRight: number;
  edgeBottom: number;
  edgeTop: number;
}

const EDGES = "/climbs/climbdetails/productName/edges";

/** How many climbs the service has for a product inside these edges (every layout of it counts). */
export const kilterClimbCount = (access: string, q: ClimbQuery, f?: typeof fetch) => portal<number>(access, `${EDGES}/count`, { method: "POST", body: q }, f);

/** One page, oldest first. Without a limit the service sends everything in one response, so a limit is always sent. */
export const kilterClimbPage = (access: string, q: ClimbQuery, limit: number, offset: number, f?: typeof fetch) =>
  portal<KilterClimb[]>(access, EDGES, { method: "POST", body: { ...q, limit, offset } }, f);

export interface KilterStat {
  climbUuid: string;
  angle: number;
  ascentCount: number;
  currentDifficultyId: number;
  difficultyAverage: number;
  qualityAverage: number;
  officialKilterDifficulty?: number | null;
  faUsername?: string | null;
  faAt?: string | null;
}

/** Per-angle stats of one climb. */
export const kilterClimbStats = (access: string, climbUuid: string, f?: typeof fetch) => portal<KilterStat[]>(access, `/climb-stat/${encodeURIComponent(climbUuid)}`, {}, f);

/**
 * Every stat row for one product layout, in one response (tens of MB for the biggest layouts). Public, like the climb
 * endpoint: it answers without a token, so this also works while a session is being refreshed.
 */
export const kilterLayoutStats = (access: string, layoutUuid: string, f?: typeof fetch) =>
  portal<KilterStat[]>(access, `/climb-stat/all/${encodeURIComponent(layoutUuid)}`, {}, f);

export interface KilterLog {
  logUuid: string;
  climbUuid: string;
  climbName?: string;
  angle: number;
  attempts: number;
  topped: boolean;
  flashed?: boolean;
  currentDifficultyId?: number | null;
  createdAt: string;
  climbRating?: { angle?: number; difficultyGradeId?: number | null; rating?: number | null; comment?: string | null } | null;
}

/** Every log of the signed-in user, newest first. A log is the attempts at one angle, topped or not. */
export const kilterLogs = (access: string, f?: typeof fetch) => portal<KilterLog[]>(access, "/logs", {}, f);

export interface KilterClimbAction {
  climbUuid: string;
  action: "DELETED" | "CHANGED_TO_DRAFT";
  createdAt: string;
}

/** Climbs that were deleted or taken back to draft since 2026-06 (the whole list every time: it takes no date). A few MB. */
export const kilterClimbActions = (access: string, f?: typeof fetch) => portal<KilterClimbAction[]>(access, "/climbs/customactions", {}, f);

/** The curated climbs with their stats (one response of a few MB). Only the stats are used here. */
export const kilterCuratedStats = async (access: string, f?: typeof fetch) => (await portal<{ climbStats?: KilterStat[] }>(access, "/climbs/curated", {}, f)).climbStats ?? [];

// ---- sync stream ------------------------------------------------------------------------------

export interface StreamOp {
  op: "PUT" | "REMOVE" | "CLEAR" | "MOVE";
  object_type?: string;
  object_id?: string;
  data?: Record<string, unknown> | null;
}

export type StreamMessage =
  | { kind: "checkpoint"; lastOp: string; buckets: { name: string; count: number }[] }
  | { kind: "data"; bucket: string; ops: StreamOp[]; nextAfter: string }
  | { kind: "complete" };

/** The lines of the stream as they arrive. */
interface WireLine {
  checkpoint?: { last_op_id?: string | number; buckets?: { bucket: string; count?: number }[] };
  data?: { bucket: string; data?: StreamOp[]; next_after?: string | number };
  checkpoint_complete?: unknown;
}

/**
 * An open sync response: its status, its body as pieces of text as they arrive, and a way to hang up. The service keeps the
 * connection open after the last checkpoint, so the reader must be able to stop on its own.
 */
export interface SyncResponse {
  status: number;
  chunks: AsyncIterable<string>;
  close: () => void;
}
export type SyncTransport = (url: string, init: { headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<SyncResponse>;

/** A transport over `fetch` with a streaming body (Node, and anywhere `fetch` streams). The phone uses XMLHttpRequest instead (state/kilterStream.ts). */
export const fetchTransport = (fetchImpl: typeof fetch = fetch): SyncTransport => async (url, init) => {
  const res = await fetchImpl(url, { method: "POST", credentials: "omit", headers: init.headers, body: init.body, signal: init.signal });
  const reader = res.body?.getReader();
  async function* chunks() {
    if (!reader) throw new SyncError("The sync service sent no stream");
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (value) yield decoder.decode(value, { stream: true });
      if (done) return;
    }
  }
  return { status: res.status, chunks: chunks(), close: () => void reader?.cancel().catch(() => undefined) };
};

/** Splits the body into lines and yields each message, stopping at the first checkpoint_complete. */
export async function* readSyncStream(chunks: AsyncIterable<string>): AsyncGenerator<StreamMessage> {
  let buf = "";
  for await (const piece of chunks) {
    buf += piece;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const m = JSON.parse(line) as WireLine;
      if (m.checkpoint) yield { kind: "checkpoint", lastOp: String(m.checkpoint.last_op_id), buckets: (m.checkpoint.buckets ?? []).map((b) => ({ name: String(b.bucket), count: Number(b.count ?? 0) })) };
      else if (m.data) yield { kind: "data", bucket: String(m.data.bucket), ops: m.data.data ?? [], nextAfter: String(m.data.next_after ?? "") };
      else if (m.checkpoint_complete) {
        yield { kind: "complete" };
        return;
      }
    }
  }
  throw new SyncError("The sync stream ended before it was complete");
}

/** Opens the sync stream, asking only for what is newer than the last operation held for each bucket. */
export async function openSyncStream(access: string, after: Record<string, string>, clientId: string, transport: SyncTransport = fetchTransport(), signal?: AbortSignal): Promise<SyncResponse> {
  let res: SyncResponse;
  try {
    res = await transport(`${KILTER_SYNC}/sync/stream`, {
      headers: headers({ Authorization: `Bearer ${access}`, "Content-Type": "application/json", Accept: "application/x-ndjson" }),
      signal,
      body: JSON.stringify({ buckets: Object.entries(after).map(([name, a]) => ({ name, after: a })), include_checksum: true, raw_data: false, client_id: clientId, parameters: {} }),
    });
  } catch (e) {
    throw new SyncError(`Network error: ${(e as Error).message}`);
  }
  if (res.status === 401 || res.status === 403) {
    res.close();
    throw new SyncError("Session expired", 401);
  }
  if (res.status < 200 || res.status >= 300) {
    res.close();
    throw new SyncError(`Kilter sync failed (${res.status})`, res.status);
  }
  return res;
}
