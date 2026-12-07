// A tournament's stream tables: table 1 is the organizers' own (stream 0),
// each promoted streamer adds one more, up to 4. Each holds the item on it
// (a live set or a replay of a decided one), the items queued after it and
// the casters' names, as its organizers set them for the overlays (overlay.ts).
import type { BracketSet } from "./bracket.ts";
import type { Tournament } from "./tournament.ts";

export interface Stream {
  /** The item on this table (an item token, see parseItem), or null: table 1's overlays then show the first set being played. */
  set: string | null;
  /** The items to show next, in order; a live set moves on when decided, a replay when the table advances. */
  queue: string[];
  casters: string[];
  /** Where to watch (an https page such as its Twitch channel), which Discord's stream call-out links. */
  url?: string | null;
  /** How the overlays behave through a set (overlay-phase.ts); none is automatic with nothing pinned or hidden. */
  overlay?: Director;
  /** Seconds between the set on stream ending and the set on deck starting by itself; 0 waits for the desk's Go. */
  break_secs?: number;
  /** Who runs this stream besides its organizers (a promoted member), or none. */
  streamer?: Streamer | null;
}

export interface Streamer {
  discord: string;
  name: string;
  /** `plays`: an entrant who also plays, whose own sets join their table's queue once each; `stream_only`: streams what they are handed. */
  kind?: StreamerKind;
}

export type StreamerKind = "plays" | "stream_only";
export const STREAMER_KINDS: StreamerKind[] = ["plays", "stream_only"];
/** A streamer's kind; one stored before kinds existed streams only. */
export const kindOf = (streamer: Streamer): StreamerKind => streamer.kind ?? "stream_only";

/** Stream 0 (table 1) is `tournament.stream`; stream n > 0 is `tournament.streams[n - 1]`, a table while it has a streamer. */
export const MAX_STREAMS = 4;

export const DEFAULT_BREAK_SECS = 60;
export const MAX_BREAK_SECS = 600;

/** The overlay plates an organizer may pin or hide. */
export const PLATES = ["scoreboard", "queue", "bracket", "standings", "podium", "ticker"] as const;
export type Plate = (typeof PLATES)[number];

/**
 * The desk's say over the overlays. `auto`: each overlay page shows its plate
 * only in the phases it belongs to; `manual`: every page always shows its
 * plate, as before. A pin shows that plate alone, until the set it was made
 * on (`pin_set`, null for none) ends; hidden plates stay off in auto.
 */
export interface Director {
  mode: "auto" | "manual";
  pin: Plate | null;
  pin_set: string | null;
  hidden: Plate[];
}

export const directorOf = (stream: Stream): Director => stream.overlay ?? { mode: "auto", pin: null, pin_set: null, hidden: [] };

export const MAX_QUEUE = 12;
export const MAX_CASTERS = 4;

export const streamOf = (tournament: Tournament): Stream => tournament.stream ?? { set: null, queue: [], casters: [] };

/** Stream `n`, if it exists. */
export const streamAt = (tournament: Tournament, n: number): Stream | undefined => (n === 0 ? tournament.stream : tournament.streams?.[n - 1]);

/** Every stream the tournament has, with its number. */
export function allStreams(tournament: Tournament): { n: number; stream: Stream }[] {
  const all = tournament.stream ? [{ n: 0, stream: tournament.stream }] : [];
  (tournament.streams ?? []).forEach((stream, i) => all.push({ n: i + 1, stream }));
  return all;
}

/** The stream `discord` was made streamer of, or null. */
export function streamerOf(discord: string | null | undefined, tournament: Tournament): number | null {
  if (!discord) return null;
  return allStreams(tournament).find(({ stream }) => stream.streamer?.discord === discord)?.n ?? null;
}

/**
 * Whether `discord` streams the table a held set is the current or the on-deck
 * one of: the hold the game's Go now lets go. A set deeper in a queue, or one
 * the desk holds (no `stream_hold`, also under way), is not theirs to let go.
 */
export function letsGo(discord: string | null | undefined, tournament: Tournament, setId: string): boolean {
  const n = streamerOf(discord, tournament);
  const stream = n === null ? undefined : streamAt(tournament, n);
  const set = streamable(tournament).find((each) => each.id === setId);
  if (!stream || !set || !set.start_held || !set.stream_hold || set.winner) return false;
  return stream.set === setId || (!!set.on_deck && stream.queue.includes(setId));
}

/**
 * The held set table n's Go lets go: the one on the table when it is held,
 * else the one on deck. None when the table holds nothing.
 */
export function heldOn(tournament: Tournament, n: number): BracketSet | undefined {
  const stream = streamAt(tournament, n);
  if (!stream) return undefined;
  const sets = streamable(tournament);
  const held = (id: string | null) => sets.find((set) => set.id === id && set.start_held && !set.winner);
  return held(stream.set) ?? stream.queue.map(held).find((set) => set?.on_deck);
}

/**
 * An item on a table: a live set's ID, or "replay:<set>" for every game of a
 * decided set, "replay:<set>:<g>" for its game g (1 to 9, in archive order).
 */
export const ITEM = /^(?:[A-Za-z0-9_-]{1,64}|replay:[A-Za-z0-9_-]{1,64}(?::[1-9])?)$/;
export type Item = { kind: "set"; set: string } | { kind: "replay"; set: string; game: number | null };

export function parseItem(token: unknown): Item | null {
  if (typeof token !== "string" || !ITEM.test(token)) return null;
  if (!token.startsWith("replay:")) return { kind: "set", set: token };
  const [, set, game] = token.split(":");
  return { kind: "replay", set: set!, game: game ? Number(game) : null };
}
/** The set an item token is about, or null for a bad token. */
export const itemSet = (token: string | null | undefined): string | null => (token ? (parseItem(token)?.set ?? null) : null);
export const isReplay = (token: string | null | undefined): boolean => !!token && parseItem(token)?.kind === "replay";

/** Whether table n + 1 exists: the organizers' always, a streamer's while it has its streamer. */
export const tableExists = (tournament: Tournament, n: number): boolean => n === 0 || (n > 0 && n < MAX_STREAMS && !!streamAt(tournament, n)?.streamer);

/**
 * Whether a live set has started, so it no longer moves between tables: it
 * is decided, or has a game played or in review (a score, a game the bridge
 * has so far, a reported game). A set with its Ember match made but no game
 * yet (`underway`) has not, nor has one its organizers hold. The item on a
 * table now counts as started too (moveItem).
 */
export function setStarted(set: BracketSet): boolean {
  return !!set.winner || !!set.live_games?.length || !!set.games?.length || (!!set.scores && set.scores[0] + set.scores[1] > 0);
}

/** Every set a stream may show: the bracket's, and in a team event each tie's legs too. */
export function streamable(tournament: Tournament): BracketSet[] {
  return [...tournament.sets, ...(tournament.ties ?? []).flatMap((tie) => tie.legs)];
}

/**
 * Keeps each table on items still to show: a live set leaves the queue once
 * decided or gone, a replay only once its set is gone, and a decided live set
 * on the table gives way to the first item queued. A replay on the table
 * stays until the table advances (stream-items.ts). Returns the live set each
 * table moved on to, by stream number.
 */
export function advanceStream(tournament: Tournament): Map<number, BracketSet> {
  const moved = new Map<number, BracketSet>();
  const sets = streamable(tournament);
  const keep = (token: string) => {
    const item = parseItem(token);
    const set = item && sets.find((each) => each.id === item.set);
    return !!set && (item!.kind === "replay" || !set.winner);
  };
  for (const { n, stream } of allStreams(tournament)) {
    stream.queue = stream.queue.filter(keep);
    if (stream.set === null || isReplay(stream.set) || keep(stream.set)) continue;
    stream.set = stream.queue.shift() ?? null;
    const next = !isReplay(stream.set) && sets.find((set) => set.id === stream.set);
    if (next) moved.set(n, next);
  }
  return moved;
}

/**
 * A playing streamer's own sets join the end of their table's queue, once
 * each (`auto_table`): a set both players are known for, not started
 * (setStarted) and on no table. The organizers may move or remove it after;
 * it is never queued again. A full queue leaves it to retry. With two playing streamers
 * in one set, the lower table takes it. Returns the live set each table
 * moved on to, as advanceStream does.
 */
export function queueOwnSets(tournament: Tournament): Map<number, BracketSet> {
  const moved = new Map<number, BracketSet>();
  const streams = allStreams(tournament);
  const onTable = (id: string) => streams.some(({ stream }) => stream.set === id || stream.queue.includes(id));
  for (const { n, stream } of streams) {
    if (!stream.streamer || kindOf(stream.streamer) !== "plays" || !tableExists(tournament, n)) continue;
    const ember = tournament.entrants.find((each) => each.discord === stream.streamer!.discord)?.ember_id;
    if (!ember) continue;
    for (const set of streamable(tournament)) {
      if (set.winner || !set.entries[0] || !set.entries[1] || !set.entries.includes(ember) || setStarted(set) || set.auto_table !== undefined || onTable(set.id)) continue;
      if (stream.set === null) {
        stream.set = set.id;
        moved.set(n, set);
      } else if (stream.queue.length < MAX_QUEUE) stream.queue.push(set.id);
      else continue;
      set.auto_table = n;
    }
  }
  return moved;
}

/**
 * Every live set queued on a table waits ready: it is held (`start_held`),
 * so its players may join its room and ready but not start. The first queued
 * set of a table with something on it is on deck (`on_deck`), every other
 * one waits its turn (`queue_hold`). A set that leaves every queue is let go.
 * When a table moves on to a held set (`moved`), its hold lets go after that
 * table's break, or waits for the desk's Go when the break is 0. A hold whose
 * time has come is let go here too; the bridge lets it go by itself at the
 * same time. The desk's own holds (neither flag) are left alone.
 */
export function holdOnDeck(tournament: Tournament, moved: Map<number, BracketSet>, at: string): void {
  const streams = allStreams(tournament);
  const sets = streamable(tournament);
  for (const set of sets) {
    if (set.release_at && set.release_at <= at) {
      delete set.start_held;
      delete set.stream_hold;
      delete set.release_at;
    }
  }
  if (!streams.length) return;
  for (const [n, set] of moved) {
    if (!set.on_deck && !set.queue_hold) continue;
    delete set.on_deck;
    delete set.queue_hold;
    const secs = streamAt(tournament, n)?.break_secs ?? DEFAULT_BREAK_SECS;
    if (set.start_held && secs > 0) set.release_at = new Date(Date.parse(at) + secs * 1000).toISOString();
  }
  // Only a live set waits; a replay needs no players.
  const place = new Map<string, "on_deck" | "queue_hold">();
  for (const { stream } of streams) {
    stream.queue.forEach((token, i) => {
      if (!isReplay(token)) place.set(token, i === 0 && stream.set !== null ? "on_deck" : "queue_hold");
    });
  }
  for (const set of sets) {
    if ((!set.on_deck && !set.queue_hold) || place.has(set.id)) continue;
    delete set.on_deck;
    delete set.queue_hold;
    delete set.start_held;
    delete set.stream_hold;
    delete set.release_at;
  }
  for (const [id, flag] of place) {
    const set = sets.find((each) => each.id === id && !each.winner);
    if (!set || set.held) continue;
    const other = flag === "on_deck" ? "queue_hold" : "on_deck";
    if (set[other]) {
      // Already held in another place: only the place changes.
      delete set[other];
      set[flag] = true;
    } else if (!set[flag]) {
      set[flag] = true;
      // A hold the desk already put on the set stays the desk's.
      if (!set.start_held) set.stream_hold = true;
      set.start_held = true;
    }
  }
}
