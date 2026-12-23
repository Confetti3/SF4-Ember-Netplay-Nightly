// The pages anyone may open: the home, the leagues and series, one series,
// season or team, and a tournament with its report. Each is drawn from the
// store for whoever is looking; the drawing itself is in page.ts and
// league-page.ts.
import type { IncomingMessage } from "node:http";

import { fail } from "./http.ts";
import { seasonState, standings } from "./league.ts";
import { leaguesPage, seasonPage, seriesPage, teamPage } from "./league-page.ts";
import { home } from "./home-page.ts";
import { page, reportPage } from "./page.ts";
import { leagueCards, nextSteps, seasonLinks, seriesCards } from "./public-data.ts";
import type { Store } from "./store.ts";
import type { Nav } from "./style.ts";
import type { Tournament } from "./tournament.ts";

export interface PublicContext {
  store: Store;
  now: () => string;
  found: (id: string) => Tournament;
  /** The top bar's sign-in for the page at `path`. */
  nav: (request: IncomingMessage, path: string) => Nav;
  /** The browser's signed-in Discord account, or null. */
  session: (request: IncomingMessage) => string | null;
  /** As `session`, or the account a token stands for. */
  asking: (request: IncomingMessage) => string | null;
  bridgeId?: string;
  watchLinks?: boolean;
  testPlayers?: boolean;
}

/** The public page at `path` for a GET; undefined when it is none of them. */
export function publicPage(context: PublicContext, request: IncomingMessage, path: string): string | undefined {
  const { store, now, found } = context;
  const nav = context.nav(request, path);
  if (path === "/") {
    const all = store.all();
    const me = context.session(request);
    const extra = { steps: me ? nextSteps(store, all, me, context.bridgeId) : [], leagues: leagueCards(store, all, now()), series: seriesCards(store, all) };
    return home(all, nav.name, nav.signIn, nav.admin, me, extra);
  }
  if (path === "/l") {
    const all = store.all();
    return leaguesPage(leagueCards(store, all, now()), seriesCards(store, all), nav);
  }
  const part = /^\/(s|team)\/([^/]+)$/.exec(path);
  if (part) {
    const id = decodeURIComponent(part[2]!);
    return part[1] === "s" ? series(context, id, nav) : team(context, id, nav, context.asking(request));
  }
  const table = /^\/l\/([^/]+)\/([^/]+)$/.exec(path);
  if (table) {
    const [id, seasonId] = [decodeURIComponent(table[1]!), decodeURIComponent(table[2]!)];
    const league = store.league(id) ?? fail(404, `no league ${id}`);
    const season = league.seasons.find((each) => each.id === seasonId) ?? fail(404, `no season ${seasonId}`);
    const all = store.all();
    return seasonPage(league, season, seasonState(season, now()), standings(season, all), store.awardsOfSeason(season.id), nav, seasonLinks(store, all, league, season));
  }
  const reported = /^\/t\/([^/]+)\/report$/.exec(path);
  if (reported) {
    const tournament = found(decodeURIComponent(reported[1]!));
    return reportPage(tournament.report ?? fail(404, "its report comes once it is finished"), tournament.id, nav);
  }
  // The page, also at /t/<id>, the short link the desk shows.
  const event = /^\/(?:t\/([^/]+)|tournaments\/([^/]+)\/bracket)$/.exec(path);
  if (!event) return undefined;
  const tournament = found(decodeURIComponent(event[1] ?? event[2]!));
  const league = tournament.season ? store.leagueOf(tournament.season) : undefined;
  const season = league?.seasons.find((each) => each.id === tournament.season);
  return page(tournament, context.session(request), nav.signIn, nav.name, nav.admin, !!context.testPlayers, {
    ...(context.bridgeId ? { bridgeId: context.bridgeId } : {}),
    watch: !!context.watchLinks,
    series: tournament.series && store.series(tournament.series.id),
    season: league && season && { league: league.id, id: season.id, title: season.title },
  });
}

function series({ store }: PublicContext, id: string, nav: Nav): string {
  const series = store.series(id) ?? fail(404, `no series ${id}`);
  const events = series.made.map((each) => store.get(each)).filter((each) => !!each);
  const league = series.league ? store.league(series.league) : undefined;
  const seasonId = series.season ?? events.findLast((each) => each.season)?.season;
  const season = league?.seasons.find((each) => each.id === seasonId);
  return seriesPage(series, events, league && season ? { league, season } : null, nav);
}

function team({ store }: PublicContext, id: string, nav: Nav, viewer: string | null): string {
  const team = store.team(id) ?? fail(404, `no team ${id}`);
  return teamPage(team, store.all().filter((each) => each.teams?.some((entered) => entered.id === team.id)), nav, viewer);
}
