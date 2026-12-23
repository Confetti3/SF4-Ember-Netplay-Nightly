// What the public pages list beyond one event: the leagues and series anyone
// may find, a season's events and series, and what one signed-in player has
// to do next. Drafts are left out: only their organizers know of them.
import { setLabel } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { playedSets, seasonState, standings, type League, type Season, type SeasonState } from "./league.ts";
import { playable, playUrl } from "./page-matches.ts";
import type { Series } from "./series.ts";
import type { Store } from "./store.ts";
import type { Tournament } from "./tournament.ts";

/** A league as a card: its season running now, else its last one. */
export interface LeagueCard {
  id: string;
  title: string;
  season: { id: string; title: string; state: SeasonState; ends_at: string | null };
  /** The top 3 of the season's table. */
  top: { name: string; points: number }[];
}

/** A series as a card, with its next event that is on or still to come. */
export interface SeriesCard {
  id: string;
  title: string;
  every: Series["every"];
  paused: boolean;
  league: string | null;
  next: Pick<Tournament, "id" | "title" | "state" | "starts_at"> | null;
}

/** Something a player has to do, or is waiting for; `id` and `title` are the tournament's, or the standing team's for an invite. */
export type Step =
  | { kind: "match"; id: string; title: string; round: string; opponent: string; held: boolean; join: string | null }
  | { kind: "check_in"; id: string; title: string; starts_at: string | null }
  | { kind: "team_request"; id: string; title: string; team: string; captain: string }
  | { kind: "team_invite"; id: string; title: string }
  | { kind: "signed_up"; id: string; title: string; starts_at: string | null; check_in: boolean; linked: boolean };

/** What the home page shows beside the tournaments. */
export interface HomeExtra {
  steps?: Step[];
  leagues?: LeagueCard[];
  series?: SeriesCard[];
}

const UPCOMING: Tournament["state"][] = ["live", "check_in", "sign_ups", "planned"];
const byStart = (a: Tournament, b: Tournament) => (a.starts_at ?? "~").localeCompare(b.starts_at ?? "~");

export function leagueCards(store: Store, all: Tournament[], now: string): LeagueCard[] {
  return store.leagues().flatMap((league) => {
    const season = league.seasons.find((each) => seasonState(each, now) === "running") ?? league.seasons.findLast((each) => seasonState(each, now) !== "upcoming") ?? league.seasons[0];
    if (!season) return [];
    const top = standings(season, all).slice(0, 3).map(({ name, points }) => ({ name, points }));
    return [{ id: league.id, title: league.title, season: { id: season.id, title: season.title, state: seasonState(season, now), ends_at: season.ends_at ?? null }, top }];
  });
}

/** `league`: only the series of that league. */
export function seriesCards(store: Store, all: Tournament[], league?: string): SeriesCard[] {
  return store
    .allSeries()
    .filter((series) => league === undefined || series.league === league)
    .map((series) => {
      const next = all.filter((each) => series.made.includes(each.id) && UPCOMING.includes(each.state)).sort(byStart)[0];
      return {
        id: series.id,
        title: series.title,
        every: series.every,
        paused: series.paused,
        league: (series.league && store.league(series.league)?.title) || null,
        next: next ? { id: next.id, title: next.title, state: next.state, starts_at: next.starts_at } : null,
      };
    });
}

/** Where a season's page leads: its events (those to come first, then the past ones, newest first), its league's series and its other seasons. */
export interface SeasonLinks {
  events: Tournament[];
  /** Its finals event, which need not be one of its own; null without one or while that is a draft. */
  finals: Tournament | null;
  series: SeriesCard[];
  seasons: { id: string; title: string }[];
}

export function seasonLinks(store: Store, all: Tournament[], league: League, season: Season): SeasonLinks {
  const events = all.filter((each) => each.season === season.id && each.state !== "draft").sort(byStart);
  const coming = (each: Tournament) => UPCOMING.includes(each.state);
  return {
    events: [...events.filter(coming), ...events.filter((each) => !coming(each)).reverse()],
    finals: all.find((each) => each.id === season.finals?.tournament && each.state !== "draft") ?? null,
    series: seriesCards(store, all, league.id),
    seasons: league.seasons.filter((each) => each !== season).map(({ id, title }) => ({ id, title })),
  };
}

/** What waits for the player `me`, the most urgent first: a match, a check-in, a captain's request, a standing team's invite, then the events they are in. */
export function nextSteps(store: Store, all: Tournament[], me: string, bridgeId?: string): Step[] {
  const steps: Step[] = [];
  const nameOf = (t: Tournament, by: "discord" | "ember_id", id: string | null | undefined) => t.entrants.find((each) => each[by] === id)?.name ?? "?";
  for (const t of all.filter((each) => UPCOMING.includes(each.state)).sort(byStart)) {
    const { id, title, starts_at } = t;
    const entrant = t.entrants.find((each) => each.discord === me);
    if (t.state === "live") {
      const ember = entrant && !entrant.out ? entrant.ember_id : null;
      const sets = ember ? playedSets(t).filter((set) => !set.winner && set.entries.includes(ember) && set.entries.every((entry) => entry)) : [];
      const set = sets.find(playable) ?? sets[0];
      if (set) steps.push({ kind: "match", id, title, round: setLabel(set, t.rounds, isDouble(t)), opponent: nameOf(t, "ember_id", set.entries.find((entry) => entry !== ember)), held: !!set.held, join: playable(set) ? playUrl(bridgeId, set.ember_match) : null });
      continue;
    }
    if (entrant && t.state === "check_in" && !entrant.checked_in) steps.push({ kind: "check_in", id, title, starts_at });
    else if (entrant) steps.push({ kind: "signed_up", id, title, starts_at, check_in: t.check_in && !entrant.checked_in, linked: !!entrant.ember_id });
    if (entrant?.team) continue;
    for (const request of (t.requests ?? []).filter((each) => each.discord === me)) {
      const team = t.teams?.find((each) => each.id === request.team);
      if (team) steps.push({ kind: "team_request", id, title, team: team.name, captain: nameOf(t, "discord", team.captain) });
    }
  }
  for (const team of store.teams()) if (team.members.some((each) => each.discord === me && each.invited)) steps.push({ kind: "team_invite", id: team.id, title: team.name });
  const order: Step["kind"][] = ["match", "check_in", "team_request", "team_invite", "signed_up"];
  return steps.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
