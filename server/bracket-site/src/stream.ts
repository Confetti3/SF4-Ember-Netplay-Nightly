// A tournament's stream: the set on stream, the sets queued after it and the
// casters' names, as its organizers set them for the overlays (overlay.ts).
import type { BracketSet } from "./bracket.ts";
import type { Tournament } from "./tournament.ts";

export interface Stream {
  /** The set on stream, or null: the overlays then show the first set being played. */
  set: string | null;
  /** The sets to stream next, in order; the first moves up when the stream set is decided. */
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
}

/** Stream 0 is `tournament.stream`; stream n > 0 is `tournament.streams[n - 1]`. */
export const MAX_STREAMS = 2;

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

export const MAX_QUEUE = 8;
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

/** Every set a stream may show: the bracket's, and in a team event each tie's legs too. */
export function streamable(tournament: Tournament): BracketSet[] {
  return [...tournament.sets, ...(tournament.ties ?? []).flatMap((tie) => tie.legs)];
}

/**
 * Keeps each stream on sets still to play: a decided or vanished set leaves
 * the queue, and a decided stream set gives way to the first one queued.
 * Returns the set each stream moved on to, by stream number.
 */
export function advanceStream(tournament: Tournament): Map<number, BracketSet> {
  const moved = new Map<number, BracketSet>();
  const sets = streamable(tournament);
  const toPlay = (id: string) => sets.some((set) => set.id === id && !set.winner);
  for (const { n, stream } of allStreams(tournament)) {
    stream.queue = stream.queue.filter(toPlay);
    if (stream.set === null || toPlay(stream.set)) continue;
    stream.set = stream.queue.shift() ?? null;
    const next = sets.find((set) => set.id === stream.set);
    if (next) moved.set(n, next);
  }
  return moved;
}

/**
 * Each stream's next set waits ready: the first queued set, while a set is on
 * that stream, is held (`start_held`, `on_deck`), so its players join its room
 * and ready while the stream set plays. A set that leaves that place on every
 * stream is let go. When a stream moves on to it (`moved`), its hold lets go
 * after that stream's break, or waits for the desk's Go when the break is 0.
 * A hold whose time has come is let go here too; the bridge lets it go by
 * itself at the same time.
 */
export function holdOnDeck(tournament: Tournament, moved: Map<number, BracketSet>, at: string): void {
  const streams = allStreams(tournament);
  const sets = streamable(tournament);
  for (const set of sets) {
    if (set.release_at && set.release_at <= at) {
      delete set.start_held;
      delete set.release_at;
    }
  }
  if (!streams.length) return;
  for (const [n, set] of moved) {
    if (!set.on_deck) continue;
    delete set.on_deck;
    const secs = streamAt(tournament, n)?.break_secs ?? DEFAULT_BREAK_SECS;
    if (set.start_held && secs > 0) set.release_at = new Date(Date.parse(at) + secs * 1000).toISOString();
  }
  const next = new Set(streams.flatMap(({ stream }) => (stream.set !== null && stream.queue[0] ? [stream.queue[0]] : [])));
  for (const set of sets) {
    if (!set.on_deck || next.has(set.id)) continue;
    delete set.on_deck;
    delete set.start_held;
    delete set.release_at;
  }
  for (const id of next) {
    const deck = sets.find((set) => set.id === id && !set.winner);
    if (deck && !deck.on_deck && !deck.held) {
      deck.on_deck = true;
      deck.start_held = true;
    }
  }
}
