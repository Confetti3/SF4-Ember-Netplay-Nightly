// The body of a stream change (PUT /tournaments/{id}/stream and
// /streams/{n}): the set on stream, its queue, casters, link, break, overlay
// director and, for organizers only, its streamer.
import { DISCORD_ID, fail, type Json } from "./http.ts";
import { setOnStream } from "./live.ts";
import { chosenSet } from "./overlay.ts";
import { allStreams, MAX_BREAK_SECS, MAX_CASTERS, MAX_QUEUE, PLATES, streamable, streamAt, type Plate, type Stream } from "./stream.ts";
import type { Tournament } from "./tournament.ts";

const CASTER = /^[^\p{Cc}]{1,40}$/u;
const empty = (): Stream => ({ set: null, queue: [], casters: [] });

/** The overlay name of stream `n`: `stream` for 0, `stream2` for 1. */
export const streamKey = (n: number) => (n === 0 ? "stream" : `stream${n + 1}`);

/**
 * Applies a stream change to stream `n` of `tournament`, creating it when it
 * is missing. `asStreamer`: the stream's own streamer asks, who may change
 * everything but who the streamer is. `nameOf` names a Discord user who may
 * be made streamer (an entrant, an organizer or someone in the hub), or
 * undefined for anyone else.
 */
export function applyStreamBody(tournament: Tournament, n: number, body: Json, asStreamer: boolean, nameOf: (discord: string) => string | undefined = () => undefined): Stream {
  const sets = streamable(tournament);
  const known = (value: unknown, what: string): string => {
    const set = typeof value === "string" ? sets.find((each) => each.id === value) : undefined;
    if (!set) fail(400, `${what}: no set ${String(value)}`);
    if (set.winner) fail(409, `set ${set.id} is decided`);
    return set.id;
  };
  const current = streamAt(tournament, n);
  const stream: Stream = { ...(current ?? empty()) };
  if (body.set !== undefined) stream.set = body.set === null ? null : known(body.set, "set");
  if (body.queue !== undefined) {
    if (!Array.isArray(body.queue) || body.queue.length > MAX_QUEUE) fail(400, `queue is a list of up to ${MAX_QUEUE} set IDs`);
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
      const name = nameOf(discord) ?? fail(400, `${discord} is not an entrant, an organizer or in the hub`);
      const other = allStreams(tournament).find((each) => each.n !== n && each.stream.streamer?.discord === discord);
      if (other) fail(409, `${name} already streams stream ${other.n}`);
      stream.streamer = { discord, name };
    }
  }
  stream.queue = stream.queue.filter((each) => each !== stream.set);
  // A set sits on one stream only.
  for (const { n: other, stream: theirs } of allStreams(tournament)) {
    if (other === n) continue;
    const taken = [stream.set, ...stream.queue].find((id) => id !== null && (theirs.set === id || theirs.queue.includes(id)));
    if (taken) fail(409, `set ${taken} is on stream ${other}`);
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
  const now = stream.set !== before ? sets.find((each) => each.id === stream.set) : undefined;
  if (now) setOnStream(tournament, now, new Date().toISOString(), stream);
  return stream;
}
