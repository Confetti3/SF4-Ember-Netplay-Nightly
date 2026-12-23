// Leagues: seasons of tournaments with standings across them
// (docs/design/BRACKET_SITE.md, "Leagues", and LEAGUES_SEASONS_TEAMS.md
// §4). Pure functions; standings are worked out from the season's finished
// tournaments, and frozen into the season only when it is closed.
import { champion, countedScores, outPlace, type BracketSet } from "./bracket.ts";
import { groupPlaces, isDouble } from "./group.ts";
import type { FeedItem } from "./live.ts";
import type { Tournament } from "./tournament.ts";

/** The keys that break a tie on points, in the season's order; the name always comes last. */
export type Tiebreaker = "events_won" | "head_to_head" | "best_result" | "set_ratio" | "game_diff";
export const TIEBREAKERS: Tiebreaker[] = ["events_won", "head_to_head", "best_result", "set_ratio", "game_diff"];

export interface Adjustment {
  discord: string;
  name: string;
  /** Added, or taken away when negative. */
  points: number;
  reason: string;
  by: string;
  at: string;
  /** The event it is about, if any. */
  tournament?: string;
}

export interface Season {
  /** Unique across leagues: a tournament names it in `season`. */
  id: string;
  title: string;
  /** Points by placement; `*` for any other finisher. */
  points: Record<string, number>;
  /** Only a player's best this many events count; null counts all. */
  best_of: number | null;
  /** When its organizers closed it and its awards were given. */
  closed_at?: string;
  /** An event counts only if it finished inside these (either may be absent). */
  starts_at?: string;
  ends_at?: string;
  /** A tier's own points table, for an event with that `tier` ("major"). */
  tiers?: Record<string, Record<string, number>>;
  /** An event with fewer players gives no points. */
  min_entrants?: number;
  /** After points; `TIEBREAKERS` when absent. */
  tiebreakers?: Tiebreaker[];
  adjustments?: Adjustment[];
  /** At the close, the top `qualify` are entered into this tournament. */
  finals?: { tournament: string; qualify: number };
  /** The standings as they were at the close. */
  final?: Standing[];
}

export interface League {
  id: string;
  title: string;
  /** The Discord user IDs who may manage it. */
  organizers: string[];
  seasons: Season[];
  /** Its news, such as a closed season's awards (`live.ts`). */
  feed?: FeedItem[];
}

/** A new season's smallest event that gives points (`Season.min_entrants`); a season made before it has none. */
export const DEFAULT_MIN_ENTRANTS = 4;

export const DEFAULT_POINTS: Record<string, number> = { "1": 100, "2": 70, "3": 50, "5": 30, "9": 15, "*": 5 };

export interface Standing {
  discord: string;
  name: string;
  points: number;
  /** Events counted, and won. */
  events: number;
  won: number;
  /** The best placement, the sets and games of the season's events. */
  best: number;
  sets_won: number;
  sets_lost: number;
  games_won: number;
  games_lost: number;
}

export type SeasonState = "upcoming" | "running" | "ended" | "closed";

export function seasonState(season: Season, now: string): SeasonState {
  if (season.closed_at) return "closed";
  if (season.starts_at && now < season.starts_at) return "upcoming";
  if (season.ends_at && now >= season.ends_at) return "ended";
  return "running";
}

/** The season a league shows first: the one running now, else the last that has begun, else the first to come. */
export function currentSeason(league: Pick<League, "seasons">, now: string): Season | undefined {
  const seasons = [...league.seasons].sort((a, b) => (a.starts_at ?? "").localeCompare(b.starts_at ?? ""));
  return seasons.find((each) => seasonState(each, now) === "running") ?? seasons.findLast((each) => seasonState(each, now) !== "upcoming") ?? seasons[0];
}

/** The season a new event counts for: `shown` unless it is over, else the one running, else the next to come; none when all are over. */
export function seasonForNew(league: Pick<League, "seasons">, shown: Season | undefined, now: string): Season | undefined {
  const open = (each: Season) => ["running", "upcoming"].includes(seasonState(each, now));
  if (shown && open(shown)) return shown;
  const seasons = league.seasons.filter(open).sort((a, b) => (a.starts_at ?? "").localeCompare(b.starts_at ?? ""));
  return seasons.find((each) => seasonState(each, now) === "running") ?? seasons[0];
}

/** The 1v1 sets a tournament's players played: a team event's legs, or its bracket. */
export function playedSets(tournament: Tournament): BracketSet[] {
  return tournament.team ? (tournament.ties ?? []).flatMap((tie) => tie.legs) : tournament.sets;
}

/** When it finished ("" when no record says), or null while it has not. */
export function finishedAt(tournament: Tournament): string | null {
  if (tournament.state !== "finished" && tournament.state !== "archived") return null;
  return tournament.report?.finished_at ?? tournament.log.findLast((change) => change.to === "finished")?.at ?? "";
}

/**
 * Each entrant's placement: the winner 1, the final's loser 2, then one
 * place for everyone out in the same round (`outPlace`), by the round they
 * lost. In a team event the team is placed, and each member who played a
 * leg gets its place.
 */
export function placements(tournament: Tournament): Map<string, number> {
  if (tournament.group) {
    // Swiss and round robin: the cut's places, then the group standings (`group.ts`).
    const places = new Map<string, number>();
    for (const [ember, place] of groupPlaces(tournament)) {
      const who = tournament.entrants.find((entrant) => entrant.ember_id === ember)?.discord;
      if (who) places.set(who, place);
    }
    return places;
  }
  const byEntry = new Map<string, number>();
  for (const set of tournament.sets) {
    if (!set.winner) continue;
    const loser = set.entries.find((entry) => entry && entry !== set.winner);
    const place = outPlace(set, tournament.rounds, isDouble(tournament));
    if (loser && place !== null) byEntry.set(loser, place);
  }
  const won = champion(tournament.sets, tournament.rounds);
  if (won) byEntry.set(won, 1);
  const places = new Map<string, number>();
  if (tournament.team) {
    const played = new Set(playedSets(tournament).flatMap((leg) => leg.entries));
    for (const entrant of tournament.entrants) {
      const place = entrant.team && byEntry.get(entrant.team);
      if (place && played.has(entrant.ember_id)) places.set(entrant.discord, place);
    }
    return places;
  }
  for (const [ember, place] of byEntry) {
    const who = tournament.entrants.find((entrant) => entrant.ember_id === ember)?.discord;
    if (who) places.set(who, place);
  }
  return places;
}

/** The tournaments that count for the season: its own, finished inside its dates, big enough. */
export function counted(season: Season, tournaments: Tournament[]): Tournament[] {
  return tournaments.filter((tournament) => {
    const at = finishedAt(tournament);
    if (tournament.season !== season.id || at === null) return false;
    if ((season.starts_at && at < season.starts_at) || (season.ends_at && at >= season.ends_at)) return false;
    return !season.min_entrants || new Set(tournament.entrants.map((entrant) => entrant.team ?? entrant.discord)).size >= season.min_entrants;
  });
}

/** A placement's points in the season's table for the tournament's tier. */
export function pointsFor(season: Season, tier: string | undefined, place: number): number {
  const table = (tier && season.tiers?.[tier]) || season.points;
  return table[String(place)] ?? table["*"] ?? 0;
}

/**
 * The season's standings: points (best `best_of` events, then adjustments),
 * then the season's tiebreakers, then name. A closed season's are frozen.
 */
export function standings(season: Season, tournaments: Tournament[]): Standing[] {
  if (season.final) return season.final;
  interface Row extends Standing {
    scores: number[];
  }
  const rows = new Map<string, Row>();
  const row = (discord: string, name: string) => {
    const found = rows.get(discord) ?? { discord, name, points: 0, events: 0, won: 0, best: Infinity, sets_won: 0, sets_lost: 0, games_won: 0, games_lost: 0, scores: [] };
    found.name = name;
    rows.set(discord, found);
    return found;
  };
  /** Sets won, by winner and then loser. */
  const beat = new Map<string, Map<string, number>>();
  for (const tournament of counted(season, tournaments)) {
    const nameOf = (discord: string) => tournament.entrants.find((entrant) => entrant.discord === discord)!.name;
    for (const [discord, place] of placements(tournament)) {
      const entrant = tournament.entrants.find((each) => each.discord === discord)!;
      // A disqualified player earns nothing from the event; one who withdrew keeps the place they reached.
      if (entrant.out?.why === "dq") continue;
      const each = row(discord, entrant.name);
      each.scores.push(pointsFor(season, tournament.tier, place));
      each.best = Math.min(each.best, place);
      if (place === 1) each.won += 1;
    }
    const discord = (ember: string | null) => tournament.entrants.find((entrant) => entrant.ember_id === ember)?.discord;
    for (const set of playedSets(tournament)) {
      const scores = countedScores(set, tournament.games_to_win);
      if (!set.winner || !scores) continue;
      const winnerSlot = set.entries[0] === set.winner ? 0 : 1;
      const winner = discord(set.winner);
      const loser = discord(set.entries[1 - winnerSlot] ?? null);
      if (!winner || !loser) continue;
      const against = beat.get(winner) ?? new Map<string, number>();
      against.set(loser, (against.get(loser) ?? 0) + 1);
      beat.set(winner, against);
      // Only players on the table get set and game counts: one who played and placed nowhere has no row.
      const [w, l] = [rows.get(winner) ?? row(winner, nameOf(winner)), rows.get(loser) ?? row(loser, nameOf(loser))];
      w.sets_won += 1;
      l.sets_lost += 1;
      w.games_won += scores[winnerSlot]!;
      w.games_lost += scores[1 - winnerSlot]!;
      l.games_won += scores[1 - winnerSlot]!;
      l.games_lost += scores[winnerSlot]!;
    }
  }
  for (const adjustment of season.adjustments ?? []) row(adjustment.discord, rows.get(adjustment.discord)?.name ?? adjustment.name);
  const table: Standing[] = [...rows.values()]
    .filter((each) => each.scores.length || season.adjustments?.some((adjustment) => adjustment.discord === each.discord))
    .map(({ scores, ...each }) => {
      const kept = scores.sort((a, b) => b - a).slice(0, season.best_of ?? undefined);
      const adjusted = (season.adjustments ?? []).filter((adjustment) => adjustment.discord === each.discord).reduce((sum, adjustment) => sum + adjustment.points, 0);
      return { ...each, points: kept.reduce((sum, points) => sum + points, 0) + adjusted, events: kept.length, best: Number.isFinite(each.best) ? each.best : 0 };
    });
  return rank(table, season.tiebreakers ?? TIEBREAKERS, beat);
}

/**
 * Sorts by points, then each tiebreaker in turn. Head-to-head counts the
 * sets won against exactly those still tied with the row on every key
 * before it, as chess's direct encounter.
 */
function rank(rows: Standing[], keys: Tiebreaker[], beat: Map<string, Map<string, number>>): Standing[] {
  const ratio = (row: Standing) => (row.sets_won + row.sets_lost ? row.sets_won / (row.sets_won + row.sets_lost) : 0);
  const simple: Record<Exclude<Tiebreaker, "head_to_head">, (row: Standing) => number> = {
    events_won: (row) => row.won,
    // A lower placement is better; none at all is worst.
    best_result: (row) => (row.best ? -row.best : -Infinity),
    set_ratio: ratio,
    game_diff: (row) => row.games_won - row.games_lost,
  };
  const compareUpTo = (a: Standing, b: Standing, upTo: number): number => {
    if (a.points !== b.points) return b.points - a.points;
    for (const key of keys.slice(0, upTo)) {
      const order = key === "head_to_head" ? headToHead(a, b, keys.indexOf(key)) : simple[key](b) - simple[key](a);
      if (order) return order;
    }
    return 0;
  };
  const headToHead = (a: Standing, b: Standing, at: number) => {
    const tied = rows.filter((other) => compareUpTo(a, other, at) === 0);
    const wins = (row: Standing) => tied.reduce((sum, other) => sum + (beat.get(row.discord)?.get(other.discord) ?? 0), 0);
    return wins(b) - wins(a);
  };
  return rows.sort((a, b) => compareUpTo(a, b, keys.length) || a.name.localeCompare(b.name));
}
