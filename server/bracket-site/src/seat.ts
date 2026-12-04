// Where a player's set stands among the stream tables (docs/design/BRACKET_SITE.md,
// "Private set rooms and the queue"): on a table now, next, waiting its turn
// in a table's queue, or on no table. The game reads it to decide whether a
// match link opens the set room now or waits in the hub for its turn.
import type { BracketSet } from "./bracket.ts";
import type { Store } from "./store.ts";
import { allStreams, streamable, tableExists } from "./stream.ts";
import type { Tournament } from "./tournament.ts";

export interface Seat {
  event: string;
  set: string;
  match_id: string | null;
  /** The table (1 to 4) and stream (0 to 3) it is on or queued at; null for none. */
  table: number | null;
  n: number | null;
  /** 0 on the table now, i + 1 at queue index i (every item ahead counts, replays too); null on no table. */
  place: number | null;
  /** `play`: go in now (on deck too: the hold keeps it from starting); `wait`: its turn is still to come; `done`: decided. */
  state: "play" | "wait" | "done";
  /** Its match may not start yet: held for the stream or by the desk. */
  held: boolean;
  release_at: string | null;
}

const OPEN = ["check_in", "live"];

export function seatOf(tournament: Tournament, set: BracketSet): Seat {
  const base = { event: tournament.id, set: set.id, match_id: set.ember_match ?? null, held: !!(set.start_held || set.held), release_at: set.release_at ?? null };
  const none = { table: null, n: null, place: null };
  if (set.winner) return { ...base, ...none, state: "done" };
  for (const { n, stream } of allStreams(tournament)) {
    if (!tableExists(tournament, n)) continue;
    if (stream.set === set.id) return { ...base, table: n + 1, n, place: 0, state: "play" };
    const i = stream.queue.indexOf(set.id);
    if (i >= 0) return { ...base, table: n + 1, n, place: i + 1, state: i === 0 ? "play" : "wait" };
  }
  return { ...base, ...none, state: "play" };
}

/** The open event and set whose Ember match is `match`, or null. */
export function findByMatch(store: Store, match: string): { tournament: Tournament; set: BracketSet } | null {
  for (const tournament of store.all()) {
    if (!OPEN.includes(tournament.state)) continue;
    const set = streamable(tournament).find((each) => each.ember_match === match);
    if (set) return { tournament, set };
  }
  return null;
}
