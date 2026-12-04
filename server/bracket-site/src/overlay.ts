// What a stream's overlays read (`GET /tournaments/{id}/overlay`): one
// compact, public view of a tournament for OBS browser sources. It holds
// names and what the public page shows, never a Discord ID, Ember ID,
// Ember match or webhook.
import { createHash } from "node:crypto";

import { champion, outPlace, roundLabel, setLabel, stage, status, type BracketSet, type GameLink, type LiveGame } from "./bracket.ts";
import { isDouble, overall } from "./group.ts";
import { isPrivate } from "./live.ts";
import { placements } from "./league.ts";
import { directorOf, isReplay, itemSet, parseItem, streamable, streamAt, type Plate, type Stream } from "./stream.ts";
import type { Tournament } from "./tournament.ts";

export interface PlayerView {
  name: string;
  seed: number | null;
  score: number;
  /** The fighter codes of the games played, latest last. */
  characters: string[];
  winner: boolean;
  /** A test player (staging), shown with a small tag. */
  test?: true;
}

export interface SetView {
  id: string;
  round_label: string;
  state: "waiting" | "live" | "review" | "done";
  /** Where the set is for the overlays (overlay-phase.ts): before its first game, in a game, between games, or done. */
  phase: "before" | "game" | "between" | "done";
  games_to_win: number;
  players: [PlayerView, PlayerView];
  games: LiveGame[];
}

export interface Overlay {
  version: string;
  tournament: { id: string; title: string; format: string; state: string; games_to_win: number; team: { size: number; mode: string } | null; starts_at: string | null; entrants: number };
  casters: string[];
  /** The set its organizers put on this table (a replay's set too), or null (then table 1's `set` is the first set being played). */
  stream_set: string | null;
  /** The stream table these overlays show, from 1. */
  table: number;
  /** The table shows a replay of a decided set: all its games (game null) or one. */
  replay: { game: number | null } | null;
  set: SetView | null;
  queue: SetView[];
  /** Ranked within the pool; `pool` is its letter when there are several, as the public page names them. */
  standings: { rank: number; pool: string | null; name: string; wins: number; losses: number; points: number; buchholz: number | null }[] | null;
  bracket: { rounds: { label: string; sets: SetView[] }[] } | null;
  podium: { place: number; name: string }[] | null;
  feed: { n: number; kind: string; text: string; at: string }[];
  /** The set decided last, for the result card once the set on stream ends (the stream moves on at once). */
  last_done: SetView | null;
  /** The desk's say (stream.ts Director), with a pin only while the set it was made on is still on and undecided. */
  director: { mode: "auto" | "manual"; pin: Plate | null; hidden: Plate[] };
}

const QUEUE_SHOWN = 6;
const FEED_SHOWN = 10;
/** A fighter's code as the game names it (`RYU`, `BLR`). */
const FIGHTER = /^[A-Z0-9]{2,4}$/;

/** The stream number a set key names: "stream" is 0 (table 1), "stream2" to "stream4" the others; null for a set ID. */
export function streamNumber(which: string): number | null {
  const m = /^stream([2-4])?$/.exec(which);
  return m ? (m[1] ? Number(m[1]) - 1 : 0) : null;
}

const noStream: Stream = { set: null, queue: [], casters: [] };
const tableOf = (tournament: Tournament, n: number): Stream => streamAt(tournament, n) ?? noStream;

/**
 * The set `which` names: "stream" (table 1) is the organizers' table's set,
 * or when none the first set being played; "stream2" to "stream4" the set on
 * that table only; a replay on a table shows its decided set. Anything else
 * is a set's ID. Undefined for an ID the tournament does not have.
 */
export function chosenSet(tournament: Tournament, which: string): BracketSet | null | undefined {
  const sets = streamable(tournament);
  const n = streamNumber(which);
  if (n === null) return sets.find((set) => set.id === which);
  const on = itemSet(tableOf(tournament, n).set);
  if (on !== null) return sets.find((set) => set.id === on) ?? null;
  if (n > 0) return null;
  return sets.filter((set) => set.underway && !set.winner).sort(order(tournament))[0] ?? null;
}

/** The overlay of `tournament` with `set` as its main set, for stream table n + 1. */
export function overlay(tournament: Tournament, set: BracketSet | null, n = 0): Overlay {
  const table = tableOf(tournament, n);
  const item = parseItem(table.set);
  const view = (each: BracketSet) => setView(tournament, each);
  const body: Omit<Overlay, "version"> = {
    tournament: {
      id: tournament.id,
      title: tournament.title,
      format: tournament.format ?? "single",
      state: tournament.state,
      games_to_win: tournament.games_to_win,
      team: tournament.team ? { size: tournament.team.size, mode: tournament.team.mode } : null,
      starts_at: tournament.starts_at ?? null,
      entrants: tournament.entrants.filter((each) => !each.out).length,
    },
    casters: table.casters,
    stream_set: item?.set ?? null,
    table: n + 1,
    replay: item?.kind === "replay" ? { game: item.game } : null,
    set: set ? view(set) : null,
    queue: queue(tournament, set, table).map(view),
    standings: tournament.group ? standings(tournament) : null,
    bracket: bracket(tournament),
    podium: podium(tournament),
    feed: (tournament.feed ?? []).filter((item) => !isPrivate(item)).slice(-FEED_SHOWN).map(({ n, kind, text, at }) => ({ n, kind, text, at })),
    last_done: lastDone(tournament),
    director: director(table, set),
  };
  return { version: createHash("sha256").update(JSON.stringify(body)).digest("base64url").slice(0, 16), ...body };
}

/** The set the latest result in the feed is about. */
function lastDone(tournament: Tournament): SetView | null {
  const item = (tournament.feed ?? []).findLast((each) => each.kind === "set_done" && each.set);
  const set = item && streamable(tournament).find((each) => each.id === item.set && each.winner);
  return set ? setView(tournament, set) : null;
}

/** The desk's director for the overlays: a pin ends when the set it was made on ends or leaves the stream. */
function director(table: Stream, set: BracketSet | null): Overlay["director"] {
  const { mode, pin, pin_set, hidden } = directorOf(table);
  const pinned = pin !== null && (set?.id ?? null) === pin_set && !set?.winner;
  return { mode, pin: pinned ? pin : null, hidden };
}

/** Swiss or round robin standings, pool by pool, each ranked from 1 as the public page shows them. */
function standings(tournament: Tournament): Overlay["standings"] {
  const group = tournament.group!;
  return overall(tournament)
    .sort((a, b) => a.pool - b.pool || a.rank - b.rank)
    .map((row) => ({
      rank: row.rank + 1,
      pool: group.pools.length > 1 ? String.fromCharCode(65 + row.pool) : null,
      name: row.name,
      wins: row.wins,
      losses: row.losses,
      // Match points: one a match won, a Swiss bye counting as one.
      points: row.wins,
      buchholz: group.kind === "swiss" ? row.buchholz : null,
    }));
}

/** The table's live queue after `set`, then other sets about to start: both players known, not yet played. */
function queue(tournament: Tournament, set: BracketSet | null, table: Stream): BracketSet[] {
  const sets = streamable(tournament);
  const queued = table.queue
    .filter((token) => !isReplay(token))
    .map((id) => sets.find((each) => each.id === id))
    .filter((each): each is BracketSet => !!each && !each.winner && each.id !== set?.id);
  // In a team event its players play the legs; a tie shows itself only until they begin.
  const begun = new Set((tournament.ties ?? []).filter((tie) => tie.legs.length).map((tie) => tie.set));
  const next = sets
    .filter((each) => status(each) === "open" && !each.underway && !begun.has(each.id) && each.id !== set?.id && !queued.includes(each))
    .sort((a, b) => (a.open_since ?? "~").localeCompare(b.open_since ?? "~") || order(tournament)(a, b));
  return [...queued, ...next].slice(0, QUEUE_SHOWN);
}

/** The order sets are played: winners rounds, losers rounds, then the grand final (`stage`); within a round by position. */
const order = (tournament: Tournament) => (a: BracketSet, b: BracketSet) =>
  stage(a.round, tournament.rounds) - stage(b.round, tournament.rounds) || (a.pool ?? -1) - (b.pool ?? -1) || a.position - b.position;

/** The elimination bracket, or a Swiss or round robin event's cut once made. */
function bracket(tournament: Tournament): Overlay["bracket"] {
  const sets = tournament.sets.filter((set) => set.pool === undefined);
  if (!sets.length || tournament.rounds === 0) return null;
  const rounds = [...new Set(sets.sort(order(tournament)).map((set) => set.round))];
  return {
    rounds: rounds.map((round) => ({
      label: roundLabel(round, tournament.rounds, isDouble(tournament)),
      sets: sets.filter((set) => set.round === round).map((set) => setView(tournament, set)),
    })),
  };
}

/** The top three once it is over: a team event's teams, otherwise its players. */
function podium(tournament: Tournament): Overlay["podium"] {
  if (tournament.state !== "finished" && tournament.state !== "archived") return null;
  const placed: { place: number; name: string }[] = [];
  if (tournament.team) {
    for (const set of tournament.sets) {
      const loser = set.winner && set.entries.find((entry) => entry && entry !== set.winner);
      const place = loser ? outPlace(set, tournament.rounds, isDouble(tournament)) : null;
      if (loser && place !== null) placed.push({ place, name: nameOf(tournament, loser) });
    }
    const won = champion(tournament.sets, tournament.rounds);
    if (won) placed.push({ place: 1, name: nameOf(tournament, won) });
  } else {
    for (const [discord, place] of placements(tournament)) placed.push({ place, name: tournament.entrants.find((each) => each.discord === discord)?.name ?? "?" });
  }
  return placed.filter((each) => each.place <= 3).sort((a, b) => a.place - b.place || a.name.localeCompare(b.name));
}

function setView(tournament: Tournament, set: BracketSet): SetView {
  const legs = tournament.ties?.find((tie) => tie.set === set.id)?.legs ?? [];
  // A tie's games are its legs' games: a leg's first entry plays for the tie's first team.
  const games = legs.length ? legs.flatMap(gamesOf) : gamesOf(set);
  const counted = games.filter((game) => !game.review);
  const live = legs.length ? tieScore(tournament, legs) : ([0, 1] as const).map((slot) => counted.filter((game) => game.winner === slot).length);
  const player = (slot: 0 | 1): PlayerView => {
    const entry = set.entries[slot];
    return {
      name: entry ? nameOf(tournament, entry) : "TBD",
      seed: entry ? seedOf(tournament, entry) : null,
      score: set.winner ? (set.scores?.[slot] ?? 0) : live[slot]!,
      characters: games.map((game) => game.characters[slot]).filter((each): each is string => each !== null),
      winner: !!set.winner && set.winner === entry,
      ...(entry && tournament.entrants.some((each) => each.test && each.ember_id === entry) ? { test: true as const } : {}),
    };
  };
  const underway = legs.length ? legs.some((leg) => leg.underway || leg.winner) : set.underway;
  return {
    id: set.id,
    round_label: setLabel(set, tournament.rounds, isDouble(tournament)),
    state: set.winner ? "done" : games.some((game) => game.review) ? "review" : underway ? "live" : "waiting",
    phase: set.winner ? "done" : set.live_playing && underway ? "game" : underway && games.length ? "between" : "before",
    games_to_win: tournament.games_to_win,
    players: [player(0), player(1)],
    games,
  };
}

/** A tie's score so far as `settleTie` counts it: players left standing (crew) or legs won (points). */
function tieScore(tournament: Tournament, legs: BracketSet[]): number[] {
  const won = [0, 1].map((slot) => legs.filter((leg) => leg.winner && leg.winner === leg.entries[slot]).length);
  const size = tournament.team?.size ?? 0;
  return tournament.team?.mode === "crew" ? [size - won[1]!, size - won[0]!] : won;
}

/** A decided set's games as reported, else those the bridge gave while it was played. */
function gamesOf(set: BracketSet): LiveGame[] {
  if (set.forfeit) return [];
  if (set.winner && set.games) {
    return set.games.map((winner, index) => {
      const fighters = set.facts?.[index]?.fighters;
      const slot = set.entries.indexOf(winner);
      return { winner: slot === 0 || slot === 1 ? slot : null, characters: [fighter(fighters?.[0]?.character), fighter(fighters?.[1]?.character)], review: false };
    });
  }
  return (set.live_games ?? []).filter((game) => !set.winner || !game.review);
}

const fighter = (code: unknown) => (typeof code === "string" && FIGHTER.test(code) ? code : null);

/** A team's name with its tag, or a player's. */
function nameOf(tournament: Tournament, entry: string): string {
  const team = tournament.teams?.find((each) => each.id === entry);
  if (team) return team.tag ? `[${team.tag}] ${team.name}` : team.name;
  return tournament.entrants.find((each) => each.ember_id === entry)?.name ?? "?";
}

/** Seeds follow the order at the start, from 1. */
function seedOf(tournament: Tournament, entry: string): number | null {
  const index = tournament.team ? (tournament.teams ?? []).findIndex((each) => each.id === entry) : tournament.entrants.findIndex((each) => each.ember_id === entry);
  return index < 0 ? null : index + 1;
}

/**
 * The games of a set's Ember match as the bridge reads it (`GET
 * /v1/matches/{id}`), in the set's entry order: an accepted game with its
 * winner and both fighters where the reports agreed, a game in review with
 * neither. Games still being played, aborted or voided are left out.
 */
/** Whether a game of the bridge's match is being played now: an attempt the bridge permitted and has no result for yet. */
export function playingNow(match: Record<string, unknown>): boolean {
  const attempts = Array.isArray(match.attempts) ? (match.attempts as Record<string, unknown>[]) : [];
  return attempts.some((attempt) => attempt?.state === "permitted");
}

export function gamesFromMatch(match: Record<string, unknown>, set: BracketSet): LiveGame[] {
  const participants = Array.isArray(match.participants) ? (match.participants as { slot?: unknown; ember_id?: unknown }[]) : [];
  // The bridge's P1 and P2 by Ember ID; its own order when it does not say.
  const sideOf = (slot: 0 | 1): 0 | 1 => {
    const index = set.entries.indexOf(String(participants.find((each) => each?.slot === slot)?.ember_id));
    return index === 0 || index === 1 ? index : slot;
  };
  const sides: [0 | 1, 0 | 1] = [sideOf(0), sideOf(1)];
  if (sides[0] === sides[1]) [sides[0], sides[1]] = [0, 1];
  const attempts = Array.isArray(match.attempts) ? (match.attempts as Record<string, unknown>[]) : [];
  return [...attempts]
    .filter((attempt) => attempt?.state === "accepted" || attempt?.state === "review")
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map((attempt): LiveGame => {
      const links = linksOf(attempt.played, sides);
      const linked = links ? { links } : {};
      if (attempt.state === "review") return { winner: null, characters: [null, null], review: true, ...linked };
      const won = attempt.outcome === "p1_win" ? 0 : attempt.outcome === "p2_win" ? 1 : null;
      const fighters = (attempt.facts as { fighters?: { character?: unknown }[] } | undefined)?.fighters;
      const characters: [string | null, string | null] = [null, null];
      characters[sides[0]] = fighter(fighters?.[0]?.character);
      characters[sides[1]] = fighter(fighters?.[1]?.character);
      return { winner: won === null ? null : sides[won], characters, review: false, ...linked };
    });
}

/** The bridge's `played` per slot (P1, P2) as links in the set's entry order; none when neither report said. */
function linksOf(played: unknown, sides: [0 | 1, 0 | 1]): [GameLink | null, GameLink | null] | undefined {
  if (!Array.isArray(played) || played.length !== 2) return undefined;
  const links: [GameLink | null, GameLink | null] = [null, null];
  played.forEach((each, slot) => {
    const { path, rtt_ms: rtt } = (each ?? {}) as { path?: unknown; rtt_ms?: unknown };
    if ((path === "direct" || path === "relayed") && Number.isInteger(rtt) && (rtt as number) >= 1 && (rtt as number) <= 999)
      links[sides[slot as 0 | 1]] = { path, rtt_ms: rtt as number };
  });
  return links[0] || links[1] ? links : undefined;
}
