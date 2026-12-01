// Series: an event repeated on a schedule (docs/design/LEAGUES_SEASONS_TEAMS.md
// §3). Each occurrence is an ordinary tournament made from the template; the
// site's clock makes the next one and opens its sign-ups and check-in.
import type { League } from "./league.ts";
import type { GroupRule } from "./group.ts";
import type { TeamRule } from "./team.ts";
import { move, type Tournament } from "./tournament.ts";

export interface Template {
  games_to_win: number;
  format: "single" | "double" | "swiss" | "round_robin";
  group_rule?: GroupRule;
  cap: number | null;
  check_in: boolean;
  tier?: string;
  team?: TeamRule;
  discord_webhook?: string | null;
  /** The rules text each event shows. */
  description?: string | null;
}

export interface Series {
  id: string;
  title: string;
  /** Its events count for `season`, or when null for the league's season holding each one's start. */
  league: string | null;
  season: string | null;
  organizers: string[];
  every: "weekly" | "biweekly" | "monthly";
  /** 0 Sunday to 6 Saturday, for weekly and biweekly. */
  weekday?: number;
  /** 1 to 28, for monthly. */
  day?: number;
  /** "HH:MM", UTC. */
  time: string;
  /** No event starts before this; biweekly counts its weeks from it. */
  first?: string;
  /** Keep this many weeks of events made ahead, to fill the calendar (`aheadWeeks`). */
  weeks_ahead?: number;
  /** The start of the last event made: the next starts after it, whatever became of that event. */
  made_until?: string;
  /** Open sign-ups this many hours before the start. */
  sign_ups_hours: number;
  /** Open check-in this many minutes before the start, when the template has check-in. */
  check_in_minutes: number;
  template: Template;
  /** The number the next event gets. */
  next_n: number;
  paused: boolean;
  /** Its tournaments' IDs, oldest first. */
  made: string[];
  /** Weeks skipped: the event is cancelled and stays so (the clock never makes its week again) until brought back to `was`. */
  skipped?: { id: string; reason: string; was: Tournament["state"] }[];
}

const DAY = 86_400_000;

/** The first start at or after `after`. */
export function nextStart(series: Series, after: Date): Date {
  const [hours, minutes] = series.time.split(":").map(Number) as [number, number];
  const from = new Date(Math.max(after.getTime(), series.first ? Date.parse(series.first) : 0));
  if (series.every === "monthly") {
    for (let month = 0; ; month++) {
      const at = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + month, series.day!, hours, minutes));
      if (at >= from) return at;
    }
  }
  let at = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hours, minutes));
  at = new Date(at.getTime() + (((series.weekday! - at.getUTCDay()) % 7) + 7) % 7 * DAY);
  if (at < from) at = new Date(at.getTime() + 7 * DAY);
  if (series.every === "biweekly" && series.first) {
    // Every second week counted from the first week.
    const first = nextStart({ ...series, every: "weekly", first: series.first }, new Date(series.first));
    if (Math.round((at.getTime() - first.getTime()) / (7 * DAY)) % 2) at = new Date(at.getTime() + 7 * DAY);
  }
  return at;
}

/** The season an event starting at `at` counts for: the series' own, or the league's season whose dates hold it. */
export function seasonFor(series: Series, league: League | undefined, at: string): string | null {
  if (series.season) return series.season;
  const season = league?.seasons.find((each) => !each.closed_at && (!each.starts_at || each.starts_at <= at) && (!each.ends_at || at < each.ends_at));
  return season?.id ?? null;
}

/** Weeks of events kept made ahead: the series' own, or 4 (5 for a monthly series, so next month's is always there). */
export function aheadWeeks(series: Series): number {
  return series.weeks_ahead ?? (series.every === "monthly" ? 5 : 4);
}

/**
 * The starts of the events to make now, in order: every start after the last
 * one made, up to `weeks_ahead` from now. None while paused. `force`: the next
 * one whatever its date. Events already made are never looked at, so editing,
 * moving or cancelling one changes nothing for the next.
 */
export function dueStarts(series: Series, now: Date, force = false): Date[] {
  if (series.paused && !force) return [];
  const after = () => (series.made_until && Date.parse(series.made_until) >= now.getTime() ? new Date(Date.parse(series.made_until) + 60_000) : now);
  if (force) return [nextStart(series, after())];
  const until = now.getTime() + aheadWeeks(series) * 7 * DAY;
  const starts: Date[] = [];
  for (let from = after(); ; ) {
    const start = nextStart(series, from);
    if (start.getTime() > until) return starts;
    starts.push(start);
    from = new Date(start.getTime() + 60_000);
  }
}

/** The series' next tournament, in `planned`, titled `{title} #{n}`. */
export function spawn(series: Series, start: Date, season: string | null, at: string): Tournament {
  const n = series.next_n;
  const { tier, team, discord_webhook, ...rules } = series.template;
  const tournament: Tournament = {
    id: `${series.id}-${n}`,
    title: `${series.title} #${n}`,
    ...rules,
    starts_at: start.toISOString(),
    season,
    organizers: [...series.organizers],
    state: "draft",
    entrants: [],
    rounds: 0,
    sets: [],
    log: [],
    series: { id: series.id, n },
    ...(tier ? { tier } : {}),
    ...(team ? { team, teams: [] } : {}),
    ...(discord_webhook ? { discord_webhook } : {}),
  };
  move(tournament, "plan", "site", at);
  series.made_until = tournament.starts_at!;
  series.next_n += 1;
  series.made.push(tournament.id);
  return tournament;
}

/** The template's rules an event made from it takes again when the template changes; a team rule only while nobody has entered. */
export function applyTemplate(series: Series, tournament: Tournament): void {
  const { tier, team, discord_webhook, description, ...rules } = series.template;
  Object.assign(tournament, rules);
  tournament.description = description ?? null;
  if (tier) tournament.tier = tier;
  else delete tournament.tier;
  if (discord_webhook) tournament.discord_webhook = discord_webhook;
  if (!tournament.entrants.length) {
    if (team) tournament.team = team;
    else delete tournament.team;
  }
}

/** Opens a series event's sign-ups, then its check-in, once their time before the start has come. Whether it moved. */
export function advance(series: Series, tournament: Tournament, now: Date): boolean {
  if (!tournament.starts_at) return false;
  const left = Date.parse(tournament.starts_at) - now.getTime();
  const at = now.toISOString();
  if (tournament.state === "planned" && left <= series.sign_ups_hours * 3_600_000) {
    move(tournament, "open_sign_ups", "site", at);
    advance(series, tournament, now);
    return true;
  }
  if (tournament.state === "sign_ups" && tournament.check_in && left <= series.check_in_minutes * 60_000) {
    move(tournament, "open_check_in", "site", at);
    return true;
  }
  return false;
}
