// Swiss and round robin (docs/design/LEAGUES_SEASONS_TEAMS.md §9): a group
// stage of ordinary 1v1 sets made one round at a time, standings by match
// wins, and an optional top cut into single elimination. Pure functions;
// the sets live in `tournament.sets` beside the cut's, marked with `pool`.
import { champion, countedScores, generate, outPlace, type BracketSet } from "./bracket.ts";
import type { Tournament } from "./tournament.ts";

export type GroupFormat = "swiss" | "round_robin";

/** What an organizer sets before the start. */
export interface GroupRule {
  /** Swiss rounds; null: ceil(log2(players)). */
  rounds: number | null;
  /** Round robin pools, players spread over them by seed. */
  pools: number;
  /** The top this many go on to an elimination bracket; null: no cut. */
  cut: number | null;
  /** The cut's bracket; a rule without it (made before it existed) is single. */
  cut_format?: "single" | "double";
}

/** The group stage as it runs. */
export interface Group {
  kind: GroupFormat;
  /** Each pool's players (Ember IDs), in seed order. Swiss has one. */
  pools: string[][];
  /** Rounds each pool plays, and rounds made so far. */
  rounds: number[];
  made: number[];
  /** Who sat a round out; in Swiss a bye counts as a match won. */
  byes: { pool: number; round: number; entry: string }[];
  cut: number | null;
  /** The cut's bracket has been made. */
  cut_made: boolean;
  /** The cut is double elimination. */
  cut_double?: boolean;
}

/** A new event's rule: a top cut, when set, is double elimination, the fighting game norm. */
export const DEFAULT_RULE: GroupRule = { rounds: null, pools: 1, cut: null, cut_format: "double" };

/** Double elimination: the format, or a Swiss or round robin event's cut. */
export const isDouble = (tournament: Pick<Tournament, "format" | "group">) => tournament.format === "double" || !!tournament.group?.cut_double;

export const isGroup = (tournament: Pick<Tournament, "format">) => tournament.format === "swiss" || tournament.format === "round_robin";

/** Starts the group stage with these players in seed order, and makes its first round. */
export function startGroup(tournament: Tournament, ids: string[]): void {
  const rule = tournament.group_rule ?? { ...DEFAULT_RULE, cut_format: "single" };
  const kind = tournament.format as GroupFormat;
  const count = kind === "swiss" ? 1 : Math.max(1, Math.min(rule.pools, Math.floor(ids.length / 2)));
  // Snake order, so each pool gets a fair share of the seeds: 1 2 3 3 2 1 ...
  const pools: string[][] = Array.from({ length: count }, () => []);
  ids.forEach((id, i) => {
    const lap = Math.floor(i / count);
    pools[lap % 2 ? count - 1 - (i % count) : i % count]!.push(id);
  });
  const rounds = pools.map((pool) =>
    kind === "swiss" ? Math.min(pool.length - 1, rule.rounds ?? Math.ceil(Math.log2(pool.length))) : pool.length % 2 ? pool.length : pool.length - 1,
  );
  tournament.group = { kind, pools, rounds, made: pools.map(() => 0), byes: [], cut: rule.cut === null ? null : Math.min(rule.cut, ids.length), cut_made: false, ...(rule.cut_format === "double" ? { cut_double: true } : {}) };
  tournament.rounds = 0;
  tournament.sets = [];
  step(tournament);
}

/** Is out: withdrew or was disqualified. */
const outOf = (tournament: Tournament, ember: string) => !!tournament.entrants.find((each) => each.ember_id === ember)?.out;

/**
 * Makes what the group stage needs next: each pool's next round once its
 * last is decided, then the cut. Whether it made anything.
 */
export function step(tournament: Tournament): boolean {
  const group = tournament.group!;
  let made = false;
  group.pools.forEach((pool, index) => {
    if (group.made[index]! >= group.rounds[index]!) return;
    if (poolSets(tournament, index).some((set) => !set.winner)) return;
    const round = group.made[index]! + 1;
    const pairs = group.kind === "swiss" ? pairSwiss(tournament) : circle(pool, round);
    if (!pairs) {
      // Fewer than two players left to pair: the pool is over.
      group.rounds[index] = group.made[index]!;
      return;
    }
    group.made[index] = round;
    if (pairs.bye) group.byes.push({ pool: index, round, entry: pairs.bye });
    const label = group.kind === "swiss" ? `Swiss round ${round}` : group.pools.length > 1 ? `Pool ${String.fromCharCode(65 + index)}, round ${round}` : `Round robin, round ${round}`;
    pairs.pairs.forEach(([a, b], position) => {
      const id = group.kind === "swiss" ? `s${round}-${position + 1}` : `p${index + 1}-${round}-${position + 1}`;
      tournament.sets.push({ id, round, position, entries: [a, b], winner: null, scores: null, underway: false, key: null, pool: index, label });
    });
    made = true;
  });
  if (!made && group.cut !== null && !group.cut_made && groupDone(tournament)) {
    const order = cutSeeds(overall(tournament).filter((row) => !row.out).slice(0, group.cut));
    if (order.length >= 2) {
      const { rounds, sets } = generate(order, !!group.cut_double);
      tournament.rounds = rounds;
      tournament.sets.push(...sets);
    }
    group.cut_made = true;
    made = true;
  }
  return made;
}

/**
 * The cut's seeds: pool winners first, by record; every lower place then
 * follows the winners' pool order, so seed 1 meets the last pool's
 * runner-up and no one meets a pool mate in the cut's first round.
 */
function cutSeeds(chosen: (Row & { rank: number })[]): string[] {
  const firsts = chosen.filter((row) => row.rank === 0).map((row) => row.pool);
  const place = (row: Row & { rank: number }) => (row.rank === 0 ? 0 : firsts.indexOf(row.pool) < 0 ? firsts.length : firsts.indexOf(row.pool));
  return [...chosen].sort((a, b) => a.rank - b.rank || (a.rank ? place(a) - place(b) : 0)).map((row) => row.ember);
}

const poolSets = (tournament: Tournament, pool: number) => tournament.sets.filter((set) => set.pool === pool);

/** Every pool has played all its rounds. */
export function groupDone(tournament: Tournament): boolean {
  const group = tournament.group!;
  return group.pools.every((_, index) => group.made[index]! >= group.rounds[index]! && poolSets(tournament, index).every((set) => set.winner));
}

/** The whole event is decided: the group stage, then the cut's final if it has one. */
export function groupOver(tournament: Tournament): boolean {
  const group = tournament.group!;
  if (!groupDone(tournament)) return false;
  if (group.cut === null || (group.cut_made && tournament.rounds === 0)) return true;
  return group.cut_made && champion(tournament.sets, tournament.rounds) !== null;
}

/** The round robin circle: the first stays, the rest turn one place a round; an odd pool's sitter sits out. */
function circle(pool: string[], round: number): { pairs: [string, string][]; bye: string | null } {
  const ring: (string | null)[] = pool.length % 2 ? [...pool, null] : [...pool];
  const rest = ring.slice(1);
  const turned = [ring[0]!, ...rest.slice(rest.length - (round - 1)), ...rest.slice(0, rest.length - (round - 1))];
  const pairs: [string, string][] = [];
  let bye: string | null = null;
  for (let i = 0; i < turned.length / 2; i++) {
    const [a, b] = [turned[i]!, turned[turned.length - 1 - i]!];
    if (a && b) pairs.push([a, b]);
    else bye = a ?? b;
  }
  return { pairs, bye };
}

/**
 * A Swiss round's pairs: players still in, ranked, paired within their
 * score group (upper half against lower half), never twice the same pair
 * while another pairing exists. With an odd count, the lowest-ranked player
 * who has had no bye gets it (start.gg gives each round's bye to a
 * different player of the lowest score group). Null with fewer than two.
 */
export function pairSwiss(tournament: Tournament): { pairs: [string, string][]; bye: string | null } | null {
  const group = tournament.group!;
  const ranked = table(tournament, 0).filter((row) => !row.out).map((row) => row.ember);
  if (ranked.length < 2) return null;
  let bye: string | null = null;
  if (ranked.length % 2) {
    const had = new Set(group.byes.map((each) => each.entry));
    bye = [...ranked].reverse().find((ember) => !had.has(ember)) ?? ranked.at(-1)!;
    ranked.splice(ranked.indexOf(bye), 1);
  }
  const met = new Set(poolSets(tournament, 0).map((set) => [...set.entries].sort().join(" ")));
  const wins = new Map(table(tournament, 0).map((row) => [row.ember, row.wins]));
  // A rematch only when no pairing without one exists.
  const pairs = pairUp(ranked, wins, met) ?? pairUp(ranked, wins, new Set())!;
  return { pairs, bye };
}

/** Pairs `ranked` in order, trying the preferred partner first and backing off on a rematch. */
function pairUp(ranked: string[], wins: Map<string, number>, met: Set<string>): [string, string][] | null {
  let budget = 100_000;
  const go = (rest: string[]): [string, string][] | null => {
    if (!rest.length) return [];
    if (--budget < 0) return null;
    const [me, ...others] = rest as [string, ...string[]];
    const mine = wins.get(me)!;
    const same = others.filter((other) => wins.get(other) === mine);
    // Dutch: the top of a score group meets the one half the group below (1 v 3 of four, 1 v 2 of two).
    const target = Math.floor((same.length + 1) / 2) - 1;
    const order = [...others].sort((a, b) => {
      const gap = Math.abs(wins.get(a)! - mine) - Math.abs(wins.get(b)! - mine);
      if (gap) return gap;
      return Math.abs(same.indexOf(a) - target) - Math.abs(same.indexOf(b) - target) || others.indexOf(a) - others.indexOf(b);
    });
    for (const partner of order) {
      if (met.has([me, partner].sort().join(" "))) continue;
      const after = go(others.filter((other) => other !== partner));
      if (after) return [[me, partner], ...after];
    }
    return null;
  };
  return go(ranked);
}

export interface Row {
  ember: string;
  discord: string;
  name: string;
  pool: number;
  /** Matches won (a Swiss bye counts), and lost. */
  wins: number;
  losses: number;
  byes: number;
  /** Swiss: the sum of opponents' match wins in sets played, byes left out. Round robin: sets won against those level on wins. */
  buchholz: number;
  head_to_head: number;
  set_diff: number;
  game_diff: number;
  out: boolean;
}

/**
 * A pool's standings: match wins, then Buchholz (Swiss) or head-to-head
 * (round robin), then set and game difference, then seed. A walkover
 * counts as a match won and lost, with no games.
 */
export function table(tournament: Tournament, pool: number): Row[] {
  const group = tournament.group!;
  const sets = poolSets(tournament, pool).filter((set) => set.winner);
  const rows = new Map<string, Row>();
  for (const ember of group.pools[pool]!) {
    const entrant = tournament.entrants.find((each) => each.ember_id === ember);
    rows.set(ember, { ember, discord: entrant?.discord ?? "", name: entrant?.name ?? "?", pool, wins: 0, losses: 0, byes: 0, buchholz: 0, head_to_head: 0, set_diff: 0, game_diff: 0, out: !!entrant?.out });
  }
  for (const bye of group.byes.filter((each) => each.pool === pool)) {
    const row = rows.get(bye.entry)!;
    row.byes += 1;
    if (group.kind === "swiss") row.wins += 1;
  }
  for (const set of sets) {
    set.entries.forEach((entry, slot) => {
      const row = rows.get(entry!)!;
      if (entry === set.winner) row.wins += 1;
      else row.losses += 1;
      const scores = countedScores(set, tournament.games_to_win);
      if (scores) row.game_diff += scores[slot]! - scores[1 - slot]!;
    });
  }
  for (const row of rows.values()) row.set_diff = row.wins - row.losses;
  const opponents = (ember: string) => sets.filter((set) => set.entries.includes(ember)).map((set) => set.entries.find((entry) => entry !== ember)!);
  for (const row of rows.values()) {
    // A bye is left out of Buchholz, as at Magic and Pokémon: it is no opponent, and its win does not count for those who met its player.
    row.buchholz = opponents(row.ember).reduce((sum, other) => sum + rows.get(other)!.wins - (group.kind === "swiss" ? rows.get(other)!.byes : 0), 0);
    row.head_to_head = sets.filter((set) => set.winner === row.ember && rows.get(set.entries.find((entry) => entry !== row.ember)!)!.wins === row.wins).length;
  }
  const seed = (row: Row) => group.pools[pool]!.indexOf(row.ember);
  const second = group.kind === "swiss" ? (row: Row) => row.buchholz : (row: Row) => row.head_to_head;
  return [...rows.values()].sort((a, b) => b.wins - a.wins || second(b) - second(a) || b.set_diff - a.set_diff || b.game_diff - a.game_diff || seed(a) - seed(b));
}

/** Everyone in one order: by their place in their pool, then wins, set and game difference across pools. */
export function overall(tournament: Tournament): (Row & { rank: number })[] {
  const ranked = tournament.group!.pools.flatMap((_, pool) => table(tournament, pool).map((row, rank) => ({ ...row, rank })));
  return ranked.sort((a, b) => a.rank - b.rank || b.wins - a.wins || b.set_diff - a.set_diff || b.game_diff - a.game_diff || a.pool - b.pool);
}

/**
 * Each player's final place (Ember ID to place): the cut's places for those
 * in it (1, 2, 3, 5, ...), then everyone else in overall order after them.
 * Without a cut, the overall order is the place, one each.
 */
export function groupPlaces(tournament: Tournament): Map<string, number> {
  const group = tournament.group!;
  const places = new Map<string, number>();
  const cut = group.cut_made && tournament.rounds > 0 ? tournament.sets.filter((set) => set.pool === undefined) : [];
  for (const set of cut) {
    if (!set.winner) continue;
    const loser = set.entries.find((entry) => entry && entry !== set.winner);
    const place = outPlace(set, tournament.rounds, isDouble(tournament));
    if (loser && place !== null) places.set(loser, place);
  }
  const won = cut.length ? champion(tournament.sets, tournament.rounds) : null;
  if (won) places.set(won, 1);
  const inCut = new Set(cut.flatMap((set: BracketSet) => set.entries).filter((entry) => entry !== null));
  let next = inCut.size;
  for (const row of overall(tournament)) {
    if (inCut.has(row.ember)) continue;
    places.set(row.ember, ++next);
  }
  return places;
}
