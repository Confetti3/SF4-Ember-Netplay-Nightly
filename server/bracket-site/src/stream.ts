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
}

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
