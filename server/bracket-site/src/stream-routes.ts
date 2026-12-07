// The body of a stream table change (PUT /tournaments/{id}/stream and
// /streams/{n}): the item on the table, its queue, casters, link, break,
// overlay director and, for organizers only, its streamer (null removes the
// table).
import { DISCORD_ID, fail, type Json } from "./http.ts";
import { setOnStream } from "./live.ts";
import { chosenSet } from "./overlay.ts";
import { allStreams, isReplay, MAX_BREAK_SECS, MAX_CASTERS, MAX_QUEUE, parseItem, PLATES, streamable, streamAt, STREAMER_KINDS, tableExists, type Plate, type Stream, type StreamerKind } from "./stream.ts";
import type { Tournament } from "./tournament.ts";

const CASTER = /^[^\p{Cc}]{1,40}$/u;
const empty = (): Stream => ({ set: null, queue: [], casters: [] });

/** The overlay name of stream `n` (table n + 1): `stream` for 0, `stream2` to `stream4` for the others. */
export const streamKey = (n: number) => (n === 0 ? "stream" : `stream${n + 1}`);

/**
 * Checks an item token for a table: a live set still to decide, or a replay
 * of a decided set with an Ember match. Returns the token.
 */
export function knownItem(tournament: Tournament, value: unknown, what: string, unknown: 400 | 404 = 400): string {
  const item = parseItem(value);
  if (!item) fail(400, `${what}: ${String(value)} is not a set ID or replay:<set>[:<game>]`);
  const set = streamable(tournament).find((each) => each.id === item.set) ?? fail(unknown, `${what}: no set ${item.set}`);
  if (item.kind === "set" && set.winner) fail(409, `set ${set.id} is decided`);
  if (item.kind === "replay" && (!set.winner || !set.ember_match)) fail(409, `set ${set.id} has no replay yet`);
  return value as string;
}

/**
 * Removes table n (n > 0): what was on it and its queue go to the end of
 * table 1's queue, live sets already there skipped, up to MAX_QUEUE.
 */
export function removeTable(tournament: Tournament, n: number): void {
  const gone = streamAt(tournament, n);
  if (!gone || n === 0) return;
  const sets = streamable(tournament);
  const live = (token: string) => !isReplay(token) && sets.some((set) => set.id === token && !set.winner);
  const items = [gone.set, ...gone.queue].filter((token): token is string => token !== null && (isReplay(token) || live(token)));
  const first = (tournament.stream ??= empty());
  for (const token of items) {
    if (first.queue.length >= MAX_QUEUE) break;
    if (first.set === token || first.queue.includes(token)) continue;
    first.queue.push(token);
  }
  tournament.streams![n - 1] = empty();
}

/**
 * Applies a stream change to stream `n` of `tournament`, creating it when it
 * is missing. `asStreamer`: the stream's own streamer asks, who may change
 * everything but who the streamer is. `nameOf` names a Discord user who may
 * be made streamer (an entrant, an organizer or someone in the hub), or
 * undefined for anyone else.
 */
export function applyStreamBody(tournament: Tournament, n: number, body: Json, asStreamer: boolean, nameOf: (discord: string) => string | undefined = () => undefined): Stream {
  // The game sends {discord, kind}, the web desk a bare ID (streams only); both name the streamer.
  // `by_id` (the web desk's Add a streamer by Discord ID): any account, whether or not it is an entrant or in the hub,
  // named by `name` when the entrant list does not know it; the ID itself otherwise.
  const named = body.streamer as { discord?: unknown; kind?: unknown; by_id?: unknown; name?: unknown } | null | undefined;
  let kind: unknown = "stream_only";
  let byId: string | null = null;
  if (named && typeof named === "object" && !Array.isArray(named)) {
    kind = named.kind ?? "stream_only";
    if (named.by_id === true) {
      if (named.name !== undefined && (typeof named.name !== "string" || !CASTER.test(named.name.trim()))) fail(400, "streamer.name is 1 to 40 characters");
      byId = typeof named.name === "string" ? named.name.trim() : "";
    }
    body = { ...body, streamer: named.discord };
  }
  const sets = streamable(tournament);
  const known = (value: unknown, what: string) => knownItem(tournament, value, what);
  if (n > 0 && body.streamer === null && !asStreamer) {
    // Taking the streamer away removes their table; the rest of the body is ignored.
    removeTable(tournament, n);
    return streamAt(tournament, n)!;
  }
  if (n > 0 && (body.set !== undefined || body.queue !== undefined) && !tableExists(tournament, n) && !(typeof body.streamer === "string")) fail(404, `no table ${n + 1}`);
  const current = streamAt(tournament, n);
  const stream: Stream = { ...(current ?? empty()) };
  if (body.set !== undefined) stream.set = body.set === null ? null : known(body.set, "set");
  if (body.queue !== undefined) {
    if (!Array.isArray(body.queue) || body.queue.length > MAX_QUEUE) fail(400, `queue is a list of up to ${MAX_QUEUE} items`);
    stream.queue = [...new Set(body.queue.map((each) => known(each, "queue")))];
  }
  if (body.url !== undefined) {
    if (body.url !== null && (typeof body.url !== "string" || body.url.length > 200 || !/^https:\/\/[^\s<>]+$/.test(body.url))) fail(400, "url is an https page up to 200 characters, or null");
    stream.url = body.url as string | null;
  }
  if (body.break_secs !== undefined) {
    const secs = body.break_secs;
    if (typeof secs !== "number" || !Number.isInteger(secs) || secs < 0 || secs > MAX_BREAK_SECS) fail(400, `break_secs is whole seconds from 0 (wait for Go) to ${MAX_BREAK_SECS}`);
    stream.break_secs = secs;
  }
  if (body.casters !== undefined) {
    const casters = Array.isArray(body.casters) ? body.casters.map((each) => (typeof each === "string" ? each.trim() : "")) : null;
    if (!casters || casters.length > MAX_CASTERS || !casters.every((each) => CASTER.test(each))) fail(400, `casters is a list of up to ${MAX_CASTERS} names, each 1 to 40 characters`);
    stream.casters = casters;
  }
  if (body.streamer !== undefined) {
    if (asStreamer) fail(403, "only its organizers choose the streamer");
    if (body.streamer === null) stream.streamer = null;
    else {
      const discord = typeof body.streamer === "string" && DISCORD_ID.test(body.streamer) ? body.streamer : fail(400, "streamer is a Discord user ID, or null");
      // Their name as an entrant, else the one the organizer typed, else the one the hub knows (someone in the room, or an organizer's ID), else the ID.
      const name =
        tournament.entrants.find((each) => each.discord === discord)?.name ??
        (byId || undefined) ??
        nameOf(discord) ??
        (byId !== null ? discord : fail(400, `${discord} is not an entrant, an organizer or in the hub`));
      if (!(STREAMER_KINDS as unknown[]).includes(kind)) fail(400, 'streamer.kind is "plays" or "stream_only"');
      if (kind === "plays" && !tournament.entrants.some((each) => each.discord === discord && each.ember_id)) fail(400, "only an entrant plays");
      // The same streamer on the same table only changes kind.
      const other = allStreams(tournament).find((each) => each.n !== n && each.stream.streamer?.discord === discord);
      if (other) fail(409, `${name} already streams stream ${other.n}`);
      stream.streamer = { discord, name, kind: kind as StreamerKind };
    }
  }
  stream.queue = stream.queue.filter((each) => each !== stream.set);
  // A live set sits on one table only; a replay may be on several.
  for (const { n: other, stream: theirs } of allStreams(tournament)) {
    if (other === n) continue;
    const taken = [stream.set, ...stream.queue].find((id) => id !== null && !isReplay(id) && (theirs.set === id || theirs.queue.includes(id)));
    if (taken) fail(409, `set ${taken} is on table ${other + 1}`);
  }
  const before = current?.set ?? null;
  if (n === 0) tournament.stream = stream;
  else {
    const extra = (tournament.streams ??= []);
    while (extra.length < n - 1) extra.push(empty());
    extra[n - 1] = stream;
  }
  if (body.overlay !== undefined) {
    const o = (body.overlay ?? {}) as Record<string, unknown>;
    const plate = (value: unknown): value is Plate => (PLATES as readonly unknown[]).includes(value);
    if (o.mode !== "auto" && o.mode !== "manual") fail(400, 'overlay.mode is "auto" or "manual"');
    if (o.pin !== null && o.pin !== undefined && !plate(o.pin)) fail(400, `overlay.pin is one of ${PLATES.join(", ")}, or null`);
    if (o.hidden !== undefined && !(Array.isArray(o.hidden) && o.hidden.every(plate))) fail(400, `overlay.hidden lists plates: ${PLATES.join(", ")}`);
    const pin = (o.pin ?? null) as Plate | null;
    // A pin holds for the set on the overlays now, and ends with it.
    stream.overlay = { mode: o.mode, pin, pin_set: pin ? (chosenSet(tournament, streamKey(n))?.id ?? null) : null, hidden: [...new Set((o.hidden ?? []) as Plate[])] };
  }
  // A live set taken off the table onto no table plays off stream: its stream hold lets go.
  const left = before !== null && before !== stream.set && !isReplay(before) ? sets.find((each) => each.id === before && !each.winner) : undefined;
  if (left && !allStreams(tournament).some(({ stream: each }) => each.set === left.id || each.queue.includes(left.id))) {
    for (const flag of ["start_held", "stream_hold", "release_at", "on_deck", "queue_hold"] as const) delete left[flag];
  }
  const now = stream.set !== before && !isReplay(stream.set) ? sets.find((each) => each.id === stream.set) : undefined;
  if (now) setOnStream(tournament, now, new Date().toISOString(), stream);
  return stream;
}
