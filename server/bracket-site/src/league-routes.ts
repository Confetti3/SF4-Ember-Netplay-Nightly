// The routes of leagues, seasons and series (docs/design/LEAGUES_SEASONS_TEAMS.md
// §7), and the series clock that makes each next event and opens it.
import type { IncomingMessage } from "node:http";

import { seasonAwards } from "./awards.ts";
import { Conflict } from "./bracket.ts";
import { DISCORD_ID, fail, readJson, SLUG, text, WEBHOOK, whole, type Json, type Route } from "./http.ts";
import { currentSeason, DEFAULT_MIN_ENTRANTS, DEFAULT_POINTS, seasonState, standings, TIEBREAKERS, type Adjustment, type League, type Season, type Tiebreaker } from "./league.ts";
import { push } from "./live.ts";
import { advance, applyTemplate, dueStarts, spawn, seasonFor, type Series, type Template } from "./series.ts";
import type { Store } from "./store.ts";
import { DEFAULT_RULE, type GroupRule } from "./group.ts";
import { MAX_SIZE } from "./team.ts";
import { beforeLive, enter, type Tournament } from "./tournament.ts";


/** What the routes need of the server: who is asking and whether they manage something. */
export interface Context {
  store: Store;
  now: () => string;
  signedIn: (request: IncomingMessage) => { discord: string | null; operator: boolean; organizer: boolean; name?: string; admin?: boolean };
  manages: (who: ReturnType<Context["signedIn"]> | undefined, managed: { organizers: string[] }) => boolean;
  /** The Ember IDs connected to these Discord accounts, as many as the bridge finds. */
  lookup: (discords: string[]) => Promise<Map<string, string>>;
}

export function leagueRoutes(context: Context): Route[] {
  const { store, now } = context;
  const leagueOf = (id: string) => store.league(id) ?? fail(404, `no league ${id}`);
  const seasonIn = (league: League, id: string) => league.seasons.find((each) => each.id === id) ?? fail(404, `no season ${id}`);
  const managing = (request: IncomingMessage, managed: { organizers: string[] }) => {
    const who = context.signedIn(request);
    if (!context.manages(who, managed)) fail(403, "only its organizers may");
    return who;
  };
  const seriesOf = (id: string) => store.series(id) ?? fail(404, `no series ${id}`);

  return [
    [
      "POST",
      /^\/leagues$/,
      async (request) => {
        const who = context.signedIn(request);
        if (!who.organizer) fail(403, "only organizers may create leagues");
        const body = await readJson(request);
        const league: League = {
          id: text(body.id, SLUG, "id is 1 to 64 letters, digits, _ or -"),
          title: text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters"),
          organizers: who.discord ? [who.discord] : [],
          seasons: [],
        };
        if (!store.putLeague(league, true)) fail(409, `league ${league.id} exists`);
        return [201, league];
      },
    ],
    ["GET", /^\/leagues$/, () => [200, { leagues: store.leagues().map(({ feed: _, ...league }) => ({ ...league, current: currentSeason(league, now())?.id ?? null })) }]],
    [
      "GET",
      /^\/leagues\/([^/]+)$/,
      (_, [id]) => {
        const { feed: _feed, ...league } = leagueOf(id!);
        return [200, league];
      },
    ],
    [
      "GET",
      /^\/leagues\/([^/]+)\/feed$/,
      (_, [id], url) => {
        const after = Number(url.searchParams.get("after") ?? 0);
        return [200, { items: (leagueOf(id!).feed ?? []).filter((item) => item.n > after) }];
      },
    ],
    [
      "POST",
      /^\/leagues\/([^/]+)\/seasons$/,
      async (request, [id]) => {
        const league = leagueOf(id!);
        managing(request, league);
        const body = await readJson(request);
        const season: Season = {
          id: text(body.id, SLUG, "id is 1 to 64 letters, digits, _ or -"),
          title: text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters"),
          points: DEFAULT_POINTS,
          best_of: null,
          // A new season counts only events of 4 or more, so a bracket among a few friends earns nothing.
          min_entrants: DEFAULT_MIN_ENTRANTS,
        };
        seasonSettings(season, body);
        if (store.leagueOf(season.id)) fail(409, `season ${season.id} exists`);
        league.seasons.push(season);
        store.putLeague(league, false);
        return [201, season];
      },
    ],
    [
      "PATCH",
      /^\/leagues\/([^/]+)\/seasons\/([^/]+)$/,
      async (request, [id, seasonId]) => {
        const league = leagueOf(id!);
        managing(request, league);
        const season = seasonIn(league, seasonId!);
        if (season.closed_at) fail(409, "the season is closed");
        seasonSettings(season, await readJson(request));
        store.putLeague(league, false);
        return [200, season];
      },
    ],
    [
      "POST",
      /^\/leagues\/([^/]+)\/seasons\/([^/]+)\/adjustments$/,
      async (request, [id, seasonId]) => {
        // A public change of a player's points, with its reason, as start.gg's point adjustments.
        const league = leagueOf(id!);
        const who = managing(request, league);
        const season = seasonIn(league, seasonId!);
        if (season.closed_at) fail(409, "the season is closed");
        const body = await readJson(request);
        const adjustment: Adjustment = {
          discord: text(body.discord, DISCORD_ID, "discord is a Discord user ID"),
          name: text(body.name, /^.{1,64}$/u, "name is 1 to 64 characters"),
          points: whole(body.points, -10000, 10000, "points is a whole number, -10000 to 10000"),
          reason: text(body.reason, /^.{3,300}$/su, "reason is 3 to 300 characters"),
          by: who.discord ?? "operator",
          at: now(),
          ...(body.tournament === undefined ? {} : { tournament: text(body.tournament, SLUG, "tournament is a tournament's ID") }),
        };
        (season.adjustments ??= []).push(adjustment);
        push(league, { at: adjustment.at, kind: "state", text: `${season.title}: ${adjustment.name} ${adjustment.points >= 0 ? "+" : ""}${adjustment.points} points (${adjustment.reason}).` });
        store.putLeague(league, false);
        return [201, adjustment];
      },
    ],
    [
      "GET",
      /^\/leagues\/([^/]+)\/seasons\/([^/]+)\/standings$/,
      (_request, [id, seasonId]) => {
        const whole = seasonIn(leagueOf(id!), seasonId!);
        const { final: _, ...season } = whole;
        return [200, { season, state: seasonState(whole, now()), standings: standings(whole, store.all()) }];
      },
    ],
    [
      "POST",
      /^\/leagues\/([^/]+)\/seasons\/([^/]+)\/close$/,
      async (request, [id, seasonId]) => {
        const league = leagueOf(id!);
        managing(request, league);
        const season = seasonIn(league, seasonId!);
        if (season.closed_at) fail(409, "the season is closed");
        const table = standings(season, store.all());
        const finals = season.finals && store.get(season.finals.tournament);
        if (season.finals && (!finals || !beforeLive(finals))) fail(409, `the finals ${season.finals.tournament} must exist and not have started`);
        const qualified = season.finals ? table.slice(0, season.finals.qualify) : [];
        const linked = await context.lookup(qualified.map((row) => row.discord));
        // Lock, freeze, award and enter the finals as one write: a crash leaves the season open, as it was.
        const closedAt = now();
        const given = store.transaction(() => {
          const league = leagueOf(id!);
          const season = seasonIn(league, seasonId!);
          season.closed_at = closedAt;
          season.final = table;
          const awards = store.addAwards(seasonAwards(season, table, closedAt));
          for (const award of awards) push(league, { at: closedAt, kind: "award", text: `${award.name}: ${award.title} of ${league.title}, ${award.of} (${award.detail}).` });
          const entered: string[] = [];
          if (season.finals) {
            const finals = store.get(season.finals.tournament)!;
            for (const row of qualified) {
              if (finals.entrants.some((entrant) => entrant.discord === row.discord)) continue;
              try {
                enter(finals, { discord: row.discord, name: row.name, ember_id: linked.get(row.discord) ?? null, checked_in: false }, true);
                entered.push(row.name);
              } catch (error) {
                if (!(error instanceof Conflict)) throw error;
              }
            }
            store.save(finals);
            if (entered.length) push(league, { at: closedAt, kind: "state", text: `${season.title}: ${entered.join(", ")} qualified for ${finals.title}.` });
          }
          store.putLeague(league, false);
          return { season, awards, qualified: entered };
        });
        const { final: _, ...shown } = given.season;
        return [200, { season: shown, awards: given.awards, qualified: given.qualified }];
      },
    ],
    [
      "POST",
      /^\/series$/,
      async (request) => {
        const who = context.signedIn(request);
        if (!who.organizer) fail(403, "only organizers may create a series");
        const body = await readJson(request);
        const series: Series = {
          id: text(body.id, SLUG, "id is 1 to 64 letters, digits, _ or -"),
          title: "",
          league: null,
          season: null,
          organizers: who.discord ? [who.discord] : [],
          every: "weekly",
          time: "",
          sign_ups_hours: 48,
          check_in_minutes: 30,
          template: { games_to_win: 2, format: "single", cap: null, check_in: false },
          next_n: 1,
          paused: false,
          made: [],
        };
        seriesSettings(series, body, store);
        if (!store.putSeries(series, true)) fail(409, `series ${series.id} exists`);
        return [201, series];
      },
    ],
    ["GET", /^\/series$/, () => [200, { series: store.allSeries().map(publicSeries) }]],
    [
      "GET",
      /^\/series\/([^/]+)$/,
      (_, [id]) => {
        const series = seriesOf(id!);
        return [200, { ...publicSeries(series), events: events(store, series) }];
      },
    ],
    [
      "PATCH",
      /^\/series\/([^/]+)$/,
      async (request, [id]) => {
        const series = seriesOf(id!);
        const who = managing(request, series);
        const body = await readJson(request);
        if (body.organizers !== undefined) {
          const list = body.organizers;
          if (!Array.isArray(list) || !list.length || !list.every((each) => typeof each === "string" && DISCORD_ID.test(each))) fail(400, "organizers is a list of Discord user IDs");
          if (!who.operator && !who.admin && !list.includes(who.discord)) fail(400, "organizers must still name you");
          series.organizers = [...new Set(list as string[])];
        }
        if (body.apply_open !== undefined && typeof body.apply_open !== "boolean") fail(400, "apply_open is true or false");
        seriesSettings(series, body, store);
        // A new template reaches the events made and not open yet; with apply_open, those open for sign-ups or check-in too.
        const applied: string[] = [];
        store.transaction(() => {
          store.putSeries(series, false);
          if (body.template === undefined) return;
          const reach = body.apply_open ? ["draft", "planned", "sign_ups", "check_in"] : ["draft", "planned"];
          for (const id of series.made) {
            const tournament = store.get(id);
            if (!tournament || !reach.includes(tournament.state)) continue;
            applyTemplate(series, tournament);
            store.save(tournament);
            applied.push(id);
          }
        });
        return [200, { ...series, applied }];
      },
    ],
    [
      "POST",
      /^\/series\/([^/]+)\/next$/,
      (request, [id]) => {
        // Makes the next event now, paused or not, past the weeks kept ahead.
        managing(request, seriesOf(id!));
        return [201, store.transaction(() => makeDue(store, seriesOf(id!), new Date(now()), true))[0]!];
      },
    ],
  ];
}

/** Makes a series' events that are due (or the next one now, `force`), in order; those made. */
function makeDue(store: Store, series: Series, now: Date, force: boolean): Tournament[] {
  const league = series.league ? store.league(series.league) : undefined;
  const made: Tournament[] = [];
  for (const start of dueStarts(series, now, force)) {
    const tournament = spawn(series, start, seasonFor(series, league, start.toISOString()), now.toISOString());
    // A taken ID (an organizer made one by hand) moves the number on.
    while (!store.add(tournament)) {
      tournament.id = `${series.id}-${series.next_n}`;
      tournament.title = `${series.title} #${series.next_n}`;
      tournament.series = { id: series.id, n: series.next_n };
      series.made[series.made.length - 1] = tournament.id;
      series.next_n += 1;
    }
    made.push(tournament);
  }
  if (made.length) store.putSeries(series, false);
  return made;
}

/**
 * The series clock, once a minute: makes each series' next event when it is
 * due, and opens sign-ups and check-in of their events on time. What it did.
 */
export function seriesClock(store: Store, now: Date): string[] {
  const did: string[] = [];
  for (const series of store.allSeries()) {
    store.transaction(() => {
      for (const made of makeDue(store, series, now, false)) did.push(`made ${made.id}`);
      for (const id of series.made) {
        const tournament = store.get(id);
        if (tournament && advance(series, tournament, now)) {
          store.save(tournament);
          did.push(`${id} ${tournament.state}`);
        }
      }
    });
  }
  return did;
}

/** A series as anyone may read it: its Discord webhook is a secret, shown only as whether it has one. */
export function publicSeries(series: Series): Json {
  const { discord_webhook, ...template } = series.template;
  return { ...series, template: { ...template, discord: !!discord_webhook } };
}

/** A series' events for its page: newest first, each with its winner once it has one. */
export function events(store: Store, series: Series): Json[] {
  return series.made
    .map((id) => store.get(id))
    .filter((each): each is Tournament => !!each)
    .reverse()
    .map((t) => ({ id: t.id, title: t.title, state: t.state, starts_at: t.starts_at, players: t.team ? (t.teams ?? []).length : t.entrants.length, winner: t.report?.podium[0]?.name ?? null }));
}

/** Points by placement (`"1"`, `"2"`, ... and `"*"`), each 0 to 10000. */
export function pointsOf(value: unknown): Record<string, number> {
  const ok =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(value).length <= 32 &&
    Object.entries(value).every(([place, points]) => /^(\*|[1-9]\d{0,3})$/.test(place) && Number.isInteger(points) && points >= 0 && points <= 10000);
  if (!ok) fail(400, 'points maps placements ("1", "2", "3", "5", ... or "*") to whole points');
  return value as Record<string, number>;
}

const date = (value: unknown, name: string) => {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) fail(400, `${name} is a date and time`);
  return new Date(value).toISOString();
};

/** Reads a season's settings an organizer may change. */
function seasonSettings(season: Season, body: Json): void {
  if (body.title !== undefined) season.title = text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters");
  if (body.points !== undefined) season.points = pointsOf(body.points);
  if (body.best_of !== undefined) season.best_of = body.best_of === null ? null : whole(body.best_of, 1, 100, "best_of is 1 to 100, or null");
  for (const key of ["starts_at", "ends_at"] as const) {
    if (body[key] === null) delete season[key];
    else if (body[key] !== undefined) season[key] = date(body[key], key);
  }
  if (season.starts_at && season.ends_at && season.ends_at <= season.starts_at) fail(400, "ends_at is after starts_at");
  if (body.tiers !== undefined) {
    const tiers = body.tiers;
    if (typeof tiers !== "object" || tiers === null || Array.isArray(tiers) || Object.keys(tiers).length > 8 || !Object.keys(tiers).every((tier) => SLUG.test(tier))) {
      fail(400, "tiers maps up to 8 tier names to points tables");
    }
    season.tiers = Object.fromEntries(Object.entries(tiers).map(([tier, table]) => [tier, pointsOf(table)]));
  }
  if (body.min_entrants !== undefined) {
    if (body.min_entrants === null) delete season.min_entrants;
    else season.min_entrants = whole(body.min_entrants, 2, 1024, "min_entrants is 2 to 1024, or null");
  }
  if (body.tiebreakers !== undefined) {
    const keys = body.tiebreakers;
    if (!Array.isArray(keys) || new Set(keys).size !== keys.length || !keys.every((key) => TIEBREAKERS.includes(key as Tiebreaker))) {
      fail(400, `tiebreakers is a list of ${TIEBREAKERS.join(", ")}, each once`);
    }
    season.tiebreakers = keys as Tiebreaker[];
  }
  if (body.finals !== undefined) {
    if (body.finals === null) delete season.finals;
    else {
      const finals = body.finals as Json;
      if (typeof finals !== "object" || Array.isArray(finals)) fail(400, "finals is { tournament, qualify }");
      season.finals = { tournament: text(finals.tournament, SLUG, "finals.tournament is a tournament's ID"), qualify: whole(finals.qualify ?? 8, 2, 256, "finals.qualify is 2 to 256") };
    }
  }
}

/** Reads a series' settings: its schedule and its template. */
function seriesSettings(series: Series, body: Json, store: Store): void {
  if (body.title !== undefined) series.title = text(body.title, /^.{1,90}$/u, "title is 1 to 90 characters");
  if (!series.title) fail(400, "title is 1 to 90 characters");
  if (body.league !== undefined) {
    series.league = body.league === null ? null : text(body.league, SLUG, "league is a league's ID");
    if (series.league && !store.league(series.league)) fail(400, `no league ${series.league}`);
  }
  if (body.season !== undefined) {
    series.season = body.season === null ? null : text(body.season, SLUG, "season is a season's ID");
    if (series.season && !store.leagueOf(series.season)) fail(400, `no season ${series.season}`);
  }
  if (body.every !== undefined) {
    if (body.every !== "weekly" && body.every !== "biweekly" && body.every !== "monthly") fail(400, "every is weekly, biweekly or monthly");
    series.every = body.every;
  }
  if (body.weekday !== undefined) series.weekday = whole(body.weekday, 0, 6, "weekday is 0 (Sunday) to 6");
  if (body.day !== undefined) series.day = whole(body.day, 1, 28, "day is 1 to 28");
  if (body.time !== undefined) series.time = text(body.time, /^([01]\d|2[0-3]):[0-5]\d$/, "time is HH:MM, UTC");
  if (body.first !== undefined) series.first = date(body.first, "first");
  if (series.every === "monthly" ? series.day === undefined : series.weekday === undefined) fail(400, series.every === "monthly" ? "day is required" : "weekday is required");
  if (!series.time) fail(400, "time is HH:MM, UTC");
  if (series.every === "biweekly" && !series.first) fail(400, "a biweekly series needs first: its first event's date");
  if (body.weeks_ahead !== undefined) series.weeks_ahead = whole(body.weeks_ahead, 1, 12, "weeks_ahead is 1 to 12");
  if (body.sign_ups_hours !== undefined) series.sign_ups_hours = whole(body.sign_ups_hours, 1, 720, "sign_ups_hours is 1 to 720");
  if (body.check_in_minutes !== undefined) series.check_in_minutes = whole(body.check_in_minutes, 5, 720, "check_in_minutes is 5 to 720");
  if (body.paused !== undefined) {
    if (typeof body.paused !== "boolean") fail(400, "paused is true or false");
    series.paused = body.paused;
  }
  if (body.template !== undefined) series.template = templateOf(body.template, series.template);
}

function templateOf(value: unknown, was: Template): Template {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(400, "template is an object");
  const body = value as Json;
  const template: Template = { ...was };
  if (body.games_to_win !== undefined) template.games_to_win = whole(body.games_to_win, 1, 10, "games_to_win is 1 to 10");
  if (body.format !== undefined) template.format = formatOf(body.format);
  // A new Swiss or round robin template gets the new event's rule, so its cut is double elimination.
  if ((template.format === "swiss" || template.format === "round_robin") && !template.group_rule) template.group_rule = { ...DEFAULT_RULE };
  if (body.group_rule !== undefined) template.group_rule = groupRuleOf(body.group_rule, template.group_rule);
  if (body.cap !== undefined) template.cap = body.cap === null ? null : whole(body.cap, 2, 1024, "cap is 2 to 1024, or null");
  if (body.check_in !== undefined) {
    if (typeof body.check_in !== "boolean") fail(400, "check_in is true or false");
    template.check_in = body.check_in;
  }
  if (body.tier !== undefined) {
    if (body.tier === null) delete template.tier;
    else template.tier = text(body.tier, SLUG, "tier is a tier's name");
  }
  if (body.team !== undefined) {
    if (body.team === null) delete template.team;
    else template.team = teamRule(body.team);
  }
  if (template.team && (template.format === "swiss" || template.format === "round_robin")) fail(400, "a team event is single or double elimination");
  if (body.discord_webhook !== undefined) {
    if (body.discord_webhook !== null && (typeof body.discord_webhook !== "string" || !WEBHOOK.test(body.discord_webhook))) fail(400, "discord_webhook is a Discord channel webhook, or null");
    template.discord_webhook = body.discord_webhook as string | null;
  }
  if (body.description !== undefined) {
    if (body.description !== null && (typeof body.description !== "string" || [...body.description].length > 4000)) fail(400, "description is up to 4000 characters, or null");
    template.description = (body.description as string | null)?.trim() || null;
  }
  return template;
}

/** A team event's rule: `{ size: 2 to 10, mode: "crew" | "points" }`; substitutes come on top. */
export function teamRule(value: unknown): NonNullable<Template["team"]> {
  const rule = value as Json;
  if (typeof rule !== "object" || rule === null || (rule.mode !== "crew" && rule.mode !== "points")) fail(400, 'team is { size: 2 to 10, mode: "crew" or "points" }');
  return { size: whole(rule.size, 2, MAX_SIZE, `team.size is 2 to ${MAX_SIZE}`), mode: rule.mode };
}

export const FORMATS = ["single", "double", "swiss", "round_robin"] as const;

export function formatOf(value: unknown): (typeof FORMATS)[number] {
  if (!FORMATS.includes(value as (typeof FORMATS)[number])) fail(400, `format is ${FORMATS.join(", ")}`);
  return value as (typeof FORMATS)[number];
}

/** Swiss and round robin settings: `{ rounds: 1 to 20 or null, pools: 1 to 16, cut: 2 to 64 or null, cut_format: "single" or "double" }`, each optional. */
export function groupRuleOf(value: unknown, was: GroupRule = DEFAULT_RULE): GroupRule {
  const body = value as Json;
  if (typeof body !== "object" || body === null || Array.isArray(body)) fail(400, "group_rule is { rounds, pools, cut }");
  const rule = { ...was };
  if (body.rounds !== undefined) rule.rounds = body.rounds === null ? null : whole(body.rounds, 1, 20, "group_rule.rounds is 1 to 20, or null");
  if (body.pools !== undefined) rule.pools = whole(body.pools, 1, 16, "group_rule.pools is 1 to 16");
  if (body.cut !== undefined) rule.cut = body.cut === null ? null : whole(body.cut, 2, 64, "group_rule.cut is 2 to 64, or null");
  if (body.cut_format !== undefined) {
    if (body.cut_format !== "single" && body.cut_format !== "double") fail(400, "group_rule.cut_format is single or double");
    rule.cut_format = body.cut_format;
  }
  return rule;
}
