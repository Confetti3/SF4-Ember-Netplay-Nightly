// Handing items to a stream table and moving a table on (POST
// /tournaments/{id}/streams/{n}/items and /advance). An item is a live set or
// a replay of a decided one (stream.ts, parseItem). A live set sits on one
// table at most, so handing it to a table takes it off any other.
import type { BracketSet } from "./bracket.ts";
import { fail } from "./http.ts";
import { allStreams, isReplay, MAX_QUEUE, setStarted, streamable, streamAt, tableExists, type Stream } from "./stream.ts";
import { knownItem } from "./stream-routes.ts";
import type { Tournament } from "./tournament.ts";

export type Place = "end" | "next" | "now";
export const PLACES: Place[] = ["end", "next", "now"];

/** Table n, or 404 when it does not exist. */
export function tableAt(tournament: Tournament, n: number): Stream {
  if (!tableExists(tournament, n)) fail(404, `no table ${n + 1}`);
  return (n === 0 ? (tournament.stream ??= { set: null, queue: [], casters: [] }) : streamAt(tournament, n))!;
}

/** Whether an item stays on a table once it gives way: a live set still to play, or a replay. */
function keeps(tournament: Tournament, token: string | null): token is string {
  if (token === null) return false;
  return isReplay(token) || streamable(tournament).some((set) => set.id === token && !set.winner);
}

/**
 * Hands `token` to table n at `at`: the end of its queue, next in it, or on
 * the table now with what was on it first in the queue. A table with nothing
 * on it takes the item at once. Returns the live set each table moved on to,
 * for the call-out and the on-deck hold. A set that has started on another
 * table, or is on it now, stays there when `keepStarted` (409), as moveItem
 * already refuses it.
 */
export function addItem(tournament: Tournament, n: number, token: unknown, at: Place, keepStarted = false): Map<number, BracketSet> {
  const table = tableAt(tournament, n);
  const item = knownItem(tournament, token, "item", 404);
  const moved = new Map<number, BracketSet>();
  // `keepStarted` (a streamer showing a set on their own table): a set that has started stays on the table it is
  // on, and so does the one on another table now (moveItem), started or not. A waiting set queued there may be taken.
  const shown = keepStarted && !isReplay(item) ? streamable(tournament).find((set) => set.id === item) : undefined;
  const started = !!shown && (setStarted(shown) || shown.underway);
  const there = shown && allStreams(tournament).find((each) => each.n !== n && (each.stream.set === item || (started && each.stream.queue.includes(item))));
  if (there) fail(409, `it is on table ${there.n + 1}${started ? " and has started" : " now"}`);
  if (isReplay(item)) table.queue = table.queue.filter((each) => each !== item);
  else {
    for (const { n: other, stream } of allStreams(tournament)) {
      stream.queue = stream.queue.filter((each) => each !== item);
      if (other === n || stream.set !== item) continue;
      stream.set = stream.queue.shift() ?? null;
      const set = liveSet(tournament, stream.set);
      if (set) moved.set(other, set);
    }
    if (table.set === item) return moved;
  }
  if (table.set === null || at === "now") {
    if (keeps(tournament, table.set) && table.set !== item) table.queue.unshift(table.set);
    table.set = item;
    const set = liveSet(tournament, item);
    if (set) moved.set(n, set);
  } else if (at === "next") table.queue.unshift(item);
  else table.queue.push(item);
  if (table.queue.length > MAX_QUEUE) fail(409, "queue full");
  return moved;
}

/**
 * Moves table n on when `after` is still what is on it: the first queued item
 * takes its place (`after` null starts an empty table on its queue). Anything
 * else is a stale ask and changes nothing. Returns
 * the live set it moved on to, if any.
 */
export function advanceTable(tournament: Tournament, n: number, after: unknown): Map<number, BracketSet> {
  const table = tableAt(tournament, n);
  const moved = new Map<number, BracketSet>();
  if ((after !== null && typeof after !== "string") || table.set !== after) return moved;
  table.set = table.queue.shift() ?? null;
  const set = liveSet(tournament, table.set);
  if (set) moved.set(n, set);
  return moved;
}

/**
 * Moves an item queued on table n, not started yet, to table `to` (`end` or
 * `next` in its queue; an empty table takes it at once). A replay already on
 * `to` stays there once. 404 when it is not queued on n, 409 when it has
 * started (on n now, or setStarted) or when `to`'s queue is full (nothing changes).
 */
export function moveItem(tournament: Tournament, n: number, token: unknown, to: number, at: "end" | "next"): Map<number, BracketSet> {
  const from = tableAt(tournament, n);
  const target = tableAt(tournament, to);
  if (typeof token === "string" && from.set === token) fail(409, "it has started");
  if (typeof token !== "string" || !from.queue.includes(token)) fail(404, `item is not queued on table ${n + 1}`);
  const set = isReplay(token) ? undefined : streamable(tournament).find((each) => each.id === token);
  if (set && setStarted(set)) fail(409, "it has started");
  const there = isReplay(token) && (target.set === token || target.queue.includes(token));
  if (!there && target.set !== null && target.queue.length >= MAX_QUEUE) fail(409, "queue full");
  from.queue = from.queue.filter((each) => each !== token);
  return there ? new Map() : addItem(tournament, to, token, at);
}

const liveSet = (tournament: Tournament, token: string | null) =>
  token === null || isReplay(token) ? undefined : streamable(tournament).find((set) => set.id === token && !set.winner);
