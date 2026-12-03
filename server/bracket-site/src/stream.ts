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
}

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

/** Every set a stream may show: the bracket's, and in a team event each tie's legs too. */
export function streamable(tournament: Tournament): BracketSet[] {
  return [...tournament.sets, ...(tournament.ties ?? []).flatMap((tie) => tie.legs)];
}

/**
 * Keeps the stream on sets still to play: a decided or vanished set leaves
 * the queue, and a decided stream set gives way to the first one queued,
 * which it returns.
 */
export function advanceStream(tournament: Tournament): BracketSet | undefined {
  const stream = tournament.stream;
  if (!stream) return;
  const sets = streamable(tournament);
  const toPlay = (id: string) => sets.some((set) => set.id === id && !set.winner);
  stream.queue = stream.queue.filter(toPlay);
  if (stream.set === null || toPlay(stream.set)) return;
  stream.set = stream.queue.shift() ?? null;
  return sets.find((set) => set.id === stream.set);
}

/**
 * The stream's next set waits ready: the first queued set, while a set is on
 * stream, is held (`start_held`, `on_deck`), so its players join its room and
 * ready while the stream set plays. A set that leaves that place is let go.
 * When the stream moves on to it (`moved`), its hold lets go after the break,
 * or waits for the desk's Go when the break is 0. A hold whose time has come
 * is let go here too; the bridge lets it go by itself at the same time.
 */
export function holdOnDeck(tournament: Tournament, moved: BracketSet | undefined, at: string): void {
  const stream = tournament.stream;
  const sets = streamable(tournament);
  for (const set of sets) {
    if (set.release_at && set.release_at <= at) {
      delete set.start_held;
      delete set.release_at;
    }
  }
  if (!stream) return;
  if (moved?.on_deck) {
    delete moved.on_deck;
    const secs = stream.break_secs ?? DEFAULT_BREAK_SECS;
    if (moved.start_held && secs > 0) moved.release_at = new Date(Date.parse(at) + secs * 1000).toISOString();
  }
  const next = stream.set === null ? undefined : stream.queue[0];
  for (const set of sets) {
    if (!set.on_deck || set.id === next) continue;
    delete set.on_deck;
    delete set.start_held;
    delete set.release_at;
  }
  const deck = sets.find((set) => set.id === next && !set.winner);
  if (deck && !deck.on_deck && !deck.held) {
    deck.on_deck = true;
    deck.start_held = true;
  }
}
