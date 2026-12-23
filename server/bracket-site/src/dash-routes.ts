// What the desk's league and series dashboards show, worked out in one read
// each (`#league/{id}`, `#series/{id}`), and skipping a series week.
import type { IncomingMessage } from "node:http";

import { fail, readJson, type Route } from "./http.ts";
import { counted, currentSeason, finishedAt, placements, seasonForNew, seasonState, standings, type League, type Season } from "./league.ts";
import { events, type Context } from "./league-routes.ts";
import type { Series } from "./series.ts";
import type { Store } from "./store.ts";
import { beforeLive, byStart, move, type Tournament } from "./tournament.ts";

const DAY = 86_400_000;
const OVER = ["finished", "archived", "cancelled"];
const short = (t: Tournament) => ({ id: t.id, title: t.title, state: t.state, starts_at: t.starts_at, players: t.team ? (t.teams ?? []).length : t.entrants.length });

export function dashRoutes(context: Context): Route[] {
  const { store, now } = context;
  const managing = (request: IncomingMessage, managed: { organizers: string[] }) => {
    if (!context.manages(context.signedIn(request), managed)) fail(403, "only its organizers may");
  };
  const seriesOf = (id: string) => store.series(id) ?? fail(404, `no series ${id}`);
  const madeEvent = (series: Series, id: unknown) => {
    if (typeof id !== "string" || !series.made.includes(id)) fail(400, "tournament is one of the series' events");
    return store.get(id) ?? fail(404, `no tournament ${id}`);
  };

  return [
    [
      "GET",
      /^\/leagues\/([^/]+)\/dashboard$/,
      (request, [id], url) => {
        const league = store.league(id!) ?? fail(404, `no league ${id}`);
        managing(request, league);
        const who = context.signedIn(request);
        // The finals may be any event of theirs still to start, one of the league's or not.
        const finals_choices = store.all().filter((each) => beforeLive(each) && context.manages(who, each)).sort(byStart).map(({ id, title }) => ({ id, title }));
        return [200, { ...leagueDashboard(store, league, url.searchParams.get("season"), now()), finals_choices }];
      },
    ],
    [
      "GET",
      /^\/series\/([^/]+)\/dashboard$/,
      (request, [id]) => {
        const series = seriesOf(id!);
        managing(request, series);
        return [200, seriesDashboard(store, series)];
      },
    ],
    [
      "POST",
      /^\/series\/([^/]+)\/skip$/,
      async (request, [id]) => {
        // Skips a week: its event is cancelled, and the series remembers it so the clock never makes that week again.
        const series = seriesOf(id!);
        managing(request, series);
        const body = await readJson(request);
        const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 100) : "";
        store.transaction(() => {
          const series = seriesOf(id!);
          const tournament = madeEvent(series, body.tournament);
          if (!["draft", "planned", "sign_ups", "check_in"].includes(tournament.state)) fail(409, `${tournament.title} is ${tournament.state}`);
          const was = tournament.state;
          move(tournament, "cancel", context.signedIn(request).discord ?? "site", now());
          (series.skipped ??= []).push({ id: tournament.id, reason, was });
          store.save(tournament);
          store.putSeries(series, false);
        });
        return [200, seriesDashboard(store, seriesOf(id!))];
      },
    ],
    [
      "POST",
      /^\/series\/([^/]+)\/restore$/,
      async (request, [id]) => {
        // Brings a skipped week back as it was; the clock then opens it on time as any other.
        const series = seriesOf(id!);
        managing(request, series);
        const body = await readJson(request);
        store.transaction(() => {
          const series = seriesOf(id!);
          const tournament = madeEvent(series, body.tournament);
          const skip = series.skipped?.find((each) => each.id === tournament.id) ?? fail(409, `${tournament.title} is not skipped`);
          if (tournament.state !== "cancelled") fail(409, `${tournament.title} is ${tournament.state}`);
          tournament.state = skip.was;
          tournament.log.push({ at: now(), by: context.signedIn(request).discord ?? "site", from: "cancelled", to: skip.was, note: "brought back" });
          series.skipped = series.skipped!.filter((each) => each !== skip);
          store.save(tournament);
          store.putSeries(series, false);
        });
        return [200, seriesDashboard(store, seriesOf(id!))];
      },
    ],
  ];
}

/**
 * A league's dashboard for one season (`season`, or the one running now,
 * else as `currentSeason` picks): how far the season is, its numbers, the top of its
 * table with each player's last 3 results, what is coming and its series.
 */
export function leagueDashboard(store: Store, league: League, seasonId: string | null, now: string) {
  const seasons = league.seasons.map((each) => ({ id: each.id, title: each.title, state: seasonState(each, now), starts_at: each.starts_at ?? null, ends_at: each.ends_at ?? null }));
  const season: Season | undefined = seasonId
    ? (league.seasons.find((each) => each.id === seasonId) ?? fail(404, `no season ${seasonId}`))
    : currentSeason(league, now);
  const all = store.all();
  const leagueSeries = store.allSeries().filter((each) => each.league === league.id);
  const ofLeague = (t: Tournament) => (t.season !== null && league.seasons.some((each) => each.id === t.season)) || leagueSeries.some((each) => each.id === t.series?.id);
  const coming = all.filter((t) => ofLeague(t) && !OVER.includes(t.state) && t.state !== "draft").sort(byStart).slice(0, 8).map(short);
  const series = leagueSeries.map((each) => ({ id: each.id, title: each.title, every: each.every, tier: each.template.tier ?? null, paused: each.paused, events: each.made.length }));
  const next = coming.find((t) => t.state !== "live") ?? null;
  if (!season) return { league: { id: league.id, title: league.title, organizers: league.organizers }, seasons, season: null, new_events: null, coming, series, next };

  const events = counted(season, all).sort((a, b) => finishedAt(a)!.localeCompare(finishedAt(b)!));
  const table = standings(season, all);
  // Each player's last 3 placements, newest first.
  const last = new Map<string, number[]>();
  for (const event of [...events].reverse()) {
    for (const [discord, place] of placements(event)) {
      const mine = last.get(discord) ?? [];
      if (mine.length < 3) mine.push(place);
      last.set(discord, mine);
    }
  }
  const players = events.map((event) => new Set(event.entrants.map((entrant) => entrant.discord)).size);
  const nowMs = Date.parse(now);
  const progress =
    season.starts_at && season.ends_at
      ? {
          week: Math.min(Math.max(1, Math.floor((nowMs - Date.parse(season.starts_at)) / (7 * DAY)) + 1), Math.ceil((Date.parse(season.ends_at) - Date.parse(season.starts_at)) / (7 * DAY))),
          weeks: Math.ceil((Date.parse(season.ends_at) - Date.parse(season.starts_at)) / (7 * DAY)),
          days_left: Math.max(0, Math.ceil((Date.parse(season.ends_at) - nowMs) / DAY)),
          done: Math.min(1, Math.max(0, (nowMs - Date.parse(season.starts_at)) / (Date.parse(season.ends_at) - Date.parse(season.starts_at)))),
        }
      : null;
  const finals = season.finals ? store.get(season.finals.tournament) : undefined;
  const { final: _, ...shown } = season;
  const state = seasonState(season, now);
  return {
    league: { id: league.id, title: league.title, organizers: league.organizers },
    seasons,
    season: { ...shown, state },
    progress,
    tiles: {
      events_counted: events.length,
      players: table.filter((row) => row.points > 0).length,
      per_event: players.length ? Math.round((players.reduce((sum, n) => sum + n, 0) / players.length) * 10) / 10 : 0,
    },
    next,
    new_events: seasonForNew(league, season, now)?.id ?? null,
    standings: table.map((row) => ({ ...row, last: last.get(row.discord) ?? [] })),
    finals: season.finals ? { ...season.finals, title: finals?.title ?? null, starts_at: finals?.starts_at ?? null, format: finals?.format ?? "single" } : null,
    coming,
    series,
    // An open season closes once its end has passed, or any time when it has no end.
    closable: state !== "closed" && (!season.ends_at || state === "ended"),
  };
}

/** A series' dashboard: the event on now, the weeks ahead (skipped ones too), the last 10 with players and winner, and its regulars. */
export function seriesDashboard(store: Store, series: Series) {
  const made = series.made.map((id) => store.get(id)).filter((each): each is Tournament => !!each);
  const skipped = new Map((series.skipped ?? []).map((each) => [each.id, each]));
  const current = made.find((t) => t.state === "live") ?? made.filter((t) => t.state === "check_in" || t.state === "sign_ups").sort(byStart)[0] ?? null;
  const ahead = made
    .filter((t) => t !== current && (["draft", "planned", "sign_ups", "check_in"].includes(t.state) || skipped.has(t.id)))
    .sort(byStart)
    .map((t) => ({ ...short(t), n: t.series?.n ?? null, moved: !!t.starts_at && t.starts_at.slice(11, 16) !== series.time, skipped: skipped.get(t.id)?.reason ?? null }));
  const past = events(store, series).filter((each) => each.state === "finished" || each.state === "archived").slice(0, 10);
  const played = new Map<string, { name: string; events: number }>();
  for (const t of made.filter((t) => t.state === "finished" || t.state === "archived")) {
    for (const entrant of t.entrants) {
      const row = played.get(entrant.discord) ?? { name: entrant.name, events: 0 };
      row.events += 1;
      played.set(entrant.discord, row);
    }
  }
  const { discord_webhook, ...template } = series.template;
  return {
    series: { ...series, template: { ...template, discord: !!discord_webhook } },
    now: current ? { ...short(current), sets: current.sets.length, done: current.sets.filter((set) => set.winner).length } : null,
    ahead,
    past,
    regulars: [...played.values()].sort((a, b) => b.events - a.events || a.name.localeCompare(b.name)).slice(0, 5),
  };
}
