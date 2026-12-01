// Series: an event repeated on a schedule (docs/design/LEAGUES_SEASONS_TEAMS.md
// §3). Each occurrence is an ordinary tournament made from the template; the
// site's clock makes the next one and opens its sign-ups and check-in.
import type { League } from "./league.ts";
import type { TeamRule } from "./team.ts";
import { move, type Tournament } from "./tournament.ts";

export interface Template {
  games_to_win: number;
  format: "single" | "double";
  cap: number | null;
  check_in: boolean;
  tier?: string;
  team?: TeamRule;
  discord_webhook?: string | null;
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
  /** Make the next event this many days before it starts. */
  open_days: number;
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

/**
 * The next event when it is due: the series is not paused, its last event
 * has started or ended (one waiting event at a time), and the next start is
 * less than `open_days` away. Undefined when none is due.
 */
export function due(series: Series, last: Tournament | undefined, now: Date, force = false): Date | undefined {
  if (series.paused && !force) return undefined;
  if (last && ["draft", "planned", "sign_ups", "check_in"].includes(last.state)) return undefined;
  // After the last one's start, so a week is never made twice.
  const after = last?.starts_at && Date.parse(last.starts_at) >= now.getTime() ? new Date(Date.parse(last.starts_at) + 60_000) : now;
  const start = nextStart(series, after);
  return force || start.getTime() - now.getTime() <= series.open_days * DAY ? start : undefined;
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
  series.next_n += 1;
  series.made.push(tournament.id);
  return tournament;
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
