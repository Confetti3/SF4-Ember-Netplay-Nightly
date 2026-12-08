// A single or double elimination bracket: seeding with byes, results and
// who moves on. Pure functions over a bracket's sets, each entry an
// entrant's Ember ID. In double elimination the winners rounds are 1 to
// `rounds`, the losers rounds -1, -2, ... (as the connector numbers them),
// the grand final `rounds + 1` and its reset `rounds + 2`, made only when
// the losers side wins the grand final.
import type { GameFacts } from "./live.ts";

export interface BracketSet {
  /** `r<round>-<position>` (`l<round>-` in the losers rounds), from 1. A set with a bye is never made. */
  id: string;
  round: number;
  /** Where in its round, from 0: its winner goes to `position / 2` of the next. */
  position: number;
  entries: [string | null, string | null];
  winner: string | null;
  /** Games won, in `entries` order. */
  scores: [number, number] | null;
  underway: boolean;
  /** Its organizers hold it: the connector waits to start its match. */
  held?: boolean;
  /**
   * Its match's next game is held for the stream (the bridge's start hold):
   * its players may join and ready, and nobody starts a game until it lets go.
   */
  start_held?: boolean;
  /** When the hold lets go by itself: the break after the set on stream ended. None waits for the desk's Go. */
  release_at?: string;
  /** Held as the stream's next set (`stream.ts`), not by the desk's hold. */
  on_deck?: boolean;
  /** Its `start_held` is the stream's own (on deck, queued, or the table moved on to it), not the desk's: only these a table's streamer may let go. */
  stream_hold?: true;
  /** Held because it is queued 2nd or later on a stream table (`stream.ts`), the counterpart of `on_deck`. */
  queue_hold?: true;
  /** The stream a playing streamer's own set was queued to once (`queueOwnSets`); it is never queued by itself again. */
  auto_table?: number;
  /** The hold last sent to the bridge for its match ("free", or "held:" and the release time), so each change is sent once. */
  hold_sent?: string;
  /** When both players were known, so a set waiting long for a no-show stands out. */
  open_since?: string;
  /** Decided without being played: the loser did not show, was disqualified, withdrew or forfeited it. Its `scores` are null. */
  forfeit?: Forfeit;
  /** When its player forfeited it on the site (`conceded`), for the organizers' desk. */
  forfeited_at?: string;
  /** A Swiss or round robin set (`group.ts`): which pool, from 0. Its result moves no one on. */
  pool?: number;
  /** Its name where the round's number alone does not say ("Swiss round 2", "Pool B, round 1"). */
  label?: string;
  /** The Idempotency-Key the result came with; null when an organizer entered it. */
  key: string | null;
  /** From the connector's report: each game's winning entry in order, its facts, and the Ember match. */
  games?: string[];
  facts?: (GameFacts | null)[];
  ember_match?: string;
  /** How its latest match's private messages went, per player, as the bot's notifier reports them. */
  dms?: SetDms;
  /** Who pressed Ready in their Discord message for its latest match (`set-discord.ts`), by Discord user ID. */
  ready?: { ember_match: string; players: string[] };
  /**
   * Its latest match's Ready at the table (`both-ready.ts`). `at`: when both players were first ready, which its organizers are told once per match.
   * `now`: both are ready right now and no game has started. `started`: a game of the match has, so it is not read again.
   */
  both_ready?: { ember_match: string; at: string; now?: true; started?: true };
  /** While it is played: each game the bridge has so far (`overlay.ts`), so a stream's score moves per game. */
  live_games?: LiveGame[];
  /** While it is played: a game is running now (a bridge attempt is `permitted`), so the overlays know a game from the gap between games. */
  live_playing?: boolean;
  /** Reset by its organizers to be played again: the connector makes a new match for it even for the same players. Cleared once under way. */
  replay?: boolean;
}

/** A set's private match messages for one Ember match. */
export interface SetDms {
  ember_match: string;
  players: { discord: string; state: DmState }[];
}
/** Sent; refused by Discord (no shared server, or messages closed); too late to send; a test player's. */
export type DmState = "delivered" | "refused" | "stale" | "test";
export const DM_STATES: DmState[] = ["delivered", "refused", "stale", "test"];

/** One game of a set being played, in `entries` order. A game in review counts for no one yet. */
export interface LiveGame {
  winner: 0 | 1 | null;
  /** Each side's fighter code (`RYU`), where both fighters' reports agreed. */
  characters: [string | null, string | null];
  review: boolean;
  /** Each side's connection to the other as its own game measured it, where its report said (`reports.played`). */
  links?: [GameLink | null, GameLink | null];
}

/** One fighter's path to the other in a game and its round trip. */
export interface GameLink {
  path: "direct" | "relayed";
  rtt_ms: number;
}

export type Status = "pending" | "open" | "decided";
/** `conceded`: the player gave this set up themself; they stay in the event. */
export type Forfeit = "no_show" | "dq" | "withdrew" | "conceded";
export const FORFEITS: Forfeit[] = ["no_show", "dq", "withdrew", "conceded"];

/**
 * The games a decided set counts in standings: its scores, or for a set its
 * player forfeited a full win for the other, as if played (first to 2: 2-0).
 * Other walkovers count no games.
 */
export function countedScores(set: BracketSet, gamesToWin: number): [number, number] | null {
  if (set.scores) return set.scores;
  if (set.forfeit !== "conceded" || !set.winner) return null;
  return set.entries[0] === set.winner ? [gamesToWin, 0] : [0, gamesToWin];
}

export function status(set: Pick<BracketSet, "winner" | "entries">): Status {
  if (set.winner) return "decided";
  return set.entries[0] && set.entries[1] ? "open" : "pending";
}

/** A set's name: its own label, or its bracket round's. */
export function setLabel(set: Pick<BracketSet, "round" | "label">, rounds: number, double = false): string {
  return set.label ?? roundLabel(set.round, rounds, double);
}

export function roundLabel(round: number, rounds: number, double = false): string {
  const label = ["Final", "Semifinals", "Quarterfinals"][rounds - round] ?? `Round ${round}`;
  if (!double) return label;
  if (round > rounds) return round === rounds + 1 ? "Grand final" : "Grand final reset";
  if (round > 0) return `Winners ${label.toLowerCase()}`;
  const left = losersRounds(rounds) + round;
  return left === 0 ? "Losers final" : left === 1 ? "Losers semifinal" : `Losers round ${-round}`;
}

const losersRounds = (rounds: number) => 2 * (rounds - 1);
/** Sets in losers round `j` (from 1) of a bracket of `2 ** rounds`: each pair of rounds halves. */
const losersSets = (rounds: number, j: number) => 2 ** rounds >> (((j + 1) >> 1) + 1);

type Slot = [round: number, position: number, slot: 0 | 1];

/** Where a set's winner goes, or null when it is the last. */
function winnerTo(rounds: number, double: boolean, round: number, position: number): Slot | null {
  if (round > 0 && round < rounds) return [round + 1, position >> 1, (position & 1) as 0 | 1];
  if (!double || round > rounds) return null;
  if (round === rounds || -round === losersRounds(rounds)) return [rounds + 1, 0, round > 0 ? 0 : 1];
  // An odd losers round meets the next round's players dropping down, one to one.
  return -round % 2 ? [round - 1, position, 0] : [round - 1, position >> 1, (position & 1) as 0 | 1];
}

/** Where a winners set's loser drops to in double elimination. Every other round drops in reverse order, so rematches come late. */
function loserTo(rounds: number, round: number, position: number): Slot {
  if (rounds === 1) return [2, 0, 1];
  if (round === 1) return [-1, position >> 1, (position & 1) as 0 | 1];
  const j = 2 * (round - 1);
  return [-j, round % 2 ? position : losersSets(rounds, j) - 1 - position, 1];
}

/** Puts `who` in a slot. A set that is not made had one player only: they move on through it. */
function put(sets: BracketSet[], rounds: number, double: boolean, [round, position, slot]: Slot, who: string): void {
  const set = sets.find((each) => each.pool === undefined && each.round === round && each.position === position);
  if (set) set.entries[slot] = who;
  else if (round < 0) {
    const next = winnerTo(rounds, double, round, position);
    if (next) put(sets, rounds, double, next, who);
  }
}

/** Seed numbers (from 1) in bracket order, so seed 1 and 2 meet last: 4 is 1, 4, 2, 3. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) order = order.flatMap((seed) => [seed, order.length * 2 + 1 - seed]);
  return order;
}

/** The sets of a bracket for `ids` in seed order. Byes go to the top seeds. */
export function generate(ids: string[], double = false): { rounds: number; sets: BracketSet[] } {
  if (ids.length < 2) throw new Error("a bracket needs at least two entrants");
  const rounds = Math.ceil(Math.log2(ids.length));
  const sets: BracketSet[] = [];
  for (let round = 2; round <= rounds; round++) {
    for (let position = 0; position < 2 ** (rounds - round); position++) sets.push(blank(round, position, [null, null]));
  }
  const order = seedOrder(2 ** rounds).map((seed) => ids[seed - 1] ?? null);
  for (let position = 0; position < order.length / 2; position++) {
    const pair: [string | null, string | null] = [order[position * 2]!, order[position * 2 + 1]!];
    if (pair[0] && pair[1]) sets.push(blank(1, position, pair));
    else put(sets, rounds, false, [2, position >> 1, (position & 1) as 0 | 1], pair[0] ?? pair[1]!);
  }
  if (double) losers(sets, rounds);
  sets.sort((a, b) => a.round - b.round || a.position - b.position);
  return { rounds, sets };
}

/**
 * Adds the losers rounds and the grand final. A losers set gets a player
 * from each of its two feeds; one fed by first round byes alone is not
 * made, and one with a single real feed is not made either: its player
 * moves on through it (`put`).
 */
function losers(sets: BracketSet[], rounds: number): void {
  const firstRound = new Set(sets.filter((set) => set.round === 1).map((set) => set.position));
  let fed = (position: number) => firstRound.has(position);
  for (let j = 1; j <= losersRounds(rounds); j++) {
    const live: boolean[] = [];
    for (let position = 0; position < losersSets(rounds, j); position++) {
      // An even round's second player drops from the winners side, who are always there.
      const feeds = j % 2 ? [fed(2 * position), fed(2 * position + 1)] : [fed(position), true];
      live.push(feeds.some(Boolean));
      if (feeds.every(Boolean)) sets.push(blank(-j, position, [null, null]));
    }
    fed = (position) => live[position] ?? false;
  }
  sets.push(blank(rounds + 1, 0, [null, null]));
}

function blank(round: number, position: number, entries: [string | null, string | null]): BracketSet {
  const id = round < 0 ? `l${-round}-${position + 1}` : `r${round}-${position + 1}`;
  return { id, round, position, entries, winner: null, scores: null, underway: false, key: null };
}

export class Conflict extends Error {}
export class Invalid extends Error {}

export interface Result {
  winner: string;
  /** Games won by each entry, by entry ID. */
  scores: Record<string, number>;
  key: string | null;
}

/**
 * Records a set's result and moves its winner on. A repeat of the result
 * already recorded under the same key is `"repeat"` and changes nothing; any
 * other result for a decided or pending set is a Conflict.
 */
export function report(sets: BracketSet[], setId: string, result: Result, rounds = 0, double = false): "recorded" | "repeat" {
  const set = sets.find((set) => set.id === setId);
  if (!set) throw new Invalid(`no set ${setId}`);
  const scores = set.entries.map((entry) => (entry ? result.scores[entry] : undefined));
  if (set.winner) {
    const same = result.key !== null && result.key === set.key && result.winner === set.winner && scores.every((games, i) => games === set.scores![i]);
    if (same) return "repeat";
    throw new Conflict(`set ${setId} already has a result`);
  }
  if (status(set) !== "open") throw new Conflict(`set ${setId} does not have both players yet`);
  if (!set.entries.includes(result.winner)) throw new Invalid(`${result.winner} is not in set ${setId}`);
  if (!scores.every((games) => Number.isInteger(games) && games! >= 0)) throw new Invalid("scores need a whole number of games for each entry");
  const [mine, theirs] = set.entries[0] === result.winner ? [scores[0]!, scores[1]!] : [scores[1]!, scores[0]!];
  if (mine <= theirs) throw new Invalid("the winner must have won more games");
  set.winner = result.winner;
  set.scores = [scores[0]!, scores[1]!];
  set.key = result.key;
  advance(sets, set, rounds, double);
  return "recorded";
}

/** An open set given to `winner` unplayed: the other did not show, was disqualified or withdrew. */
export function walkover(sets: BracketSet[], setId: string, winner: string, why: Forfeit, rounds = 0, double = false): void {
  const set = sets.find((set) => set.id === setId);
  if (!set) throw new Invalid(`no set ${setId}`);
  if (set.winner) throw new Conflict(`set ${setId} already has a result`);
  if (status(set) !== "open") throw new Conflict(`set ${setId} does not have both players yet`);
  if (!set.entries.includes(winner)) throw new Invalid(`${winner} is not in set ${setId}`);
  set.winner = winner;
  set.scores = null;
  set.key = null;
  set.forfeit = why;
  advance(sets, set, rounds, double);
}

/** Moves a decided set's winner on, and in double elimination its loser down. */
function advance(sets: BracketSet[], set: BracketSet, rounds: number, double: boolean): void {
  if (set.pool !== undefined) return;
  const result = { winner: set.winner! };
  const next = winnerTo(rounds || set.round + 1, double, set.round, set.position);
  if (next) put(sets, rounds, double, next, result.winner);
  const loser = set.entries.find((entry) => entry !== result.winner)!;
  if (double && set.round > 0 && set.round <= rounds) put(sets, rounds, double, loserTo(rounds, set.round, set.position), loser);
  // The losers side won the grand final: both have lost once, so they play again.
  if (double && set.round === rounds + 1 && result.winner === set.entries[1]) sets.push(blank(rounds + 2, 0, [...set.entries]));
}

/** The set and slot a player put in `slot` lands in: through sets never made, as `put` goes. */
function landing(sets: BracketSet[], rounds: number, double: boolean, [round, position, slot]: Slot): [BracketSet, 0 | 1] | null {
  const set = sets.find((each) => each.pool === undefined && each.round === round && each.position === position);
  if (set) return [set, slot];
  if (round >= 0) return null;
  const next = winnerTo(rounds, double, round, position);
  return next ? landing(sets, rounds, double, next) : null;
}

/**
 * An admin's correction of a decided set. The same winner with other games
 * changes only the score. Another winner moves both players' next places too,
 * so it is taken only while those sets have not started; a grand final's
 * reset comes or goes with it the same way.
 */
export function correct(sets: BracketSet[], setId: string, result: Result, rounds: number, double = false): void {
  const set = sets.find((each) => each.id === setId);
  if (!set) throw new Invalid(`no set ${setId}`);
  if (!set.winner) throw new Conflict(`set ${setId} has no result to correct; report one`);
  const scores = set.entries.map((entry) => (entry ? result.scores[entry] : undefined));
  if (!set.entries.includes(result.winner)) throw new Invalid(`${result.winner} is not in set ${setId}`);
  if (!scores.every((games) => Number.isInteger(games) && games! >= 0)) throw new Invalid("scores need a whole number of games for each entry");
  const [mine, theirs] = set.entries[0] === result.winner ? [scores[0]!, scores[1]!] : [scores[1]!, scores[0]!];
  if (mine <= theirs) throw new Invalid("the winner must have won more games");
  // A group set moves no one on: only its own result changes.
  if (result.winner !== set.winner && set.pool === undefined) {
    const oldWinner = set.winner;
    const oldLoser = set.entries.find((entry) => entry !== oldWinner)!;
    // Each later place: the set, its slot, who is there now and who goes there instead.
    const moves: [BracketSet, 0 | 1, string, string][] = [];
    const next = winnerTo(rounds || set.round + 1, double, set.round, set.position);
    const toNext = next && landing(sets, rounds, double, next);
    if (toNext) moves.push([...toNext, oldWinner, result.winner]);
    if (double && set.round > 0 && set.round <= rounds) {
      const down = landing(sets, rounds, double, loserTo(rounds, set.round, set.position));
      if (down) moves.push([...down, oldLoser, oldWinner]);
    }
    const reset = double && set.round === rounds + 1 ? sets.find((each) => each.pool === undefined && each.round === rounds + 2) : undefined;
    for (const [later, slot, was] of moves) {
      if (later.winner || later.underway) throw new Conflict(`set ${later.id} has started; correct it first`);
      if (later.entries[slot] !== was) throw new Conflict(`set ${later.id} does not hold the old result's player`);
    }
    if (reset && (reset.winner || reset.underway)) throw new Conflict(`set ${reset.id} has started; correct it first`);
    for (const [later, slot, , who] of moves) later.entries[slot] = who;
    if (double && set.round === rounds + 1) {
      if (reset) sets.splice(sets.indexOf(reset), 1);
      if (result.winner === set.entries[1]) sets.push(blank(rounds + 2, 0, [...set.entries]));
    }
  }
  set.winner = result.winner;
  set.scores = [scores[0]!, scores[1]!];
  set.key = null;
  delete set.forfeit;
  delete set.forfeited_at;
}

/**
 * An organizer's reset of a set, to play it again: its result goes, and the
 * places its players took after it are emptied. Taken only while those later
 * sets have not started; a grand final's reset goes with it.
 */
export function reopen(sets: BracketSet[], setId: string, rounds: number, double = false): void {
  const set = sets.find((each) => each.id === setId);
  if (!set) throw new Invalid(`no set ${setId}`);
  if (status(set) !== "open" && !set.winner) throw new Conflict(`set ${setId} does not have both players yet`);
  if (set.winner && set.pool === undefined) {
    const winner = set.winner;
    const loser = set.entries.find((entry) => entry !== winner)!;
    const places: [BracketSet, 0 | 1, string][] = [];
    const next = winnerTo(rounds || set.round + 1, double, set.round, set.position);
    const toNext = next && landing(sets, rounds, double, next);
    if (toNext) places.push([...toNext, winner]);
    if (double && set.round > 0 && set.round <= rounds) {
      const down = landing(sets, rounds, double, loserTo(rounds, set.round, set.position));
      if (down) places.push([...down, loser]);
    }
    const reset = double && set.round === rounds + 1 ? sets.find((each) => each.pool === undefined && each.round === rounds + 2) : undefined;
    for (const [later, slot, was] of places) {
      if (later.winner || later.underway) throw new Conflict(`set ${later.id} has started; reset it first`);
      if (later.entries[slot] !== was) throw new Conflict(`set ${later.id} does not hold this set's player`);
    }
    if (reset && (reset.winner || reset.underway)) throw new Conflict(`set ${reset.id} has started; reset it first`);
    for (const [later, slot] of places) later.entries[slot] = null;
    if (reset) sets.splice(sets.indexOf(reset), 1);
  }
  set.winner = null;
  set.scores = null;
  set.key = null;
  set.underway = false;
  set.replay = true;
  for (const key of ["forfeit", "forfeited_at", "games", "facts", "ember_match", "dms", "ready", "both_ready", "live_games", "live_playing", "hold_sent"] as const) delete set[key];
}

/** The set that ends the bracket, or will: the final, or the grand final or its reset. */
export function lastSet(sets: BracketSet[], rounds: number): BracketSet | undefined {
  return sets.filter((set) => set.pool === undefined && set.round >= rounds).sort((a, b) => b.round - a.round)[0];
}

/** Who won the whole bracket, or null while it runs. */
export function champion(sets: BracketSet[], rounds: number): string | null {
  const last = lastSet(sets, rounds);
  // A grand final the losers side won has a reset still to play.
  return last?.winner && (last.round !== rounds + 1 || last.winner === last.entries[0]) ? last.winner : null;
}

export function decided(sets: BracketSet[], rounds: number): boolean {
  return champion(sets, rounds) !== null;
}

/**
 * The place of a set's loser when they are out, or null when they are not
 * (a winners set's loser in double elimination): one place for everyone
 * out in the same round, counting those who can still be in after it.
 */
export function outPlace(set: BracketSet, rounds: number, double: boolean): number | null {
  if (!double) return 2 ** (rounds - set.round) + 1;
  if (set.round > rounds) return set.round === rounds + 1 && set.winner === set.entries[1] ? null : 2;
  if (set.round > 0) return null;
  const j = -set.round;
  let still = losersSets(rounds, j) + 1;
  for (let round = 2; round <= rounds; round++) if (2 * (round - 1) > j) still += 2 ** rounds >> round;
  return still + 1;
}

/** Sorts a player's sets in the order they played them: winners rounds, then losers rounds, then the grand final. */
export function stage(round: number, rounds: number): number {
  return round < 0 ? rounds - round : round > rounds ? 3 * rounds + round : round;
}
