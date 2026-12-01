import assert from "node:assert/strict";
import { test } from "node:test";

import type { League } from "../src/league.ts";
import { advance, due, nextStart, seasonFor, spawn, type Series } from "../src/series.ts";

const series = (more: Partial<Series> = {}): Series => ({
  id: "fri",
  title: "Friday Fights",
  league: "ember",
  season: null,
  organizers: ["o"],
  every: "weekly",
  weekday: 5,
  time: "19:00",
  open_days: 6,
  sign_ups_hours: 48,
  check_in_minutes: 30,
  template: { games_to_win: 2, format: "double", cap: 32, check_in: true, tier: "weekly" },
  next_n: 1,
  paused: false,
  made: [],
  ...more,
});

test("the next start: weekly on its weekday, biweekly from its first week, monthly on its day", () => {
  // 2026-12-01 is a Tuesday.
  assert.equal(nextStart(series(), new Date("2026-12-01T12:00:00Z")).toISOString(), "2026-12-04T19:00:00.000Z");
  assert.equal(nextStart(series(), new Date("2026-12-04T19:00:00Z")).toISOString(), "2026-12-04T19:00:00.000Z", "at the start itself");
  assert.equal(nextStart(series(), new Date("2026-12-04T19:01:00Z")).toISOString(), "2026-12-11T19:00:00.000Z");
  const biweekly = series({ every: "biweekly", first: "2026-12-04T00:00:00Z" });
  assert.equal(nextStart(biweekly, new Date("2026-12-05T00:00:00Z")).toISOString(), "2026-12-18T19:00:00.000Z");
  assert.equal(nextStart(biweekly, new Date("2026-11-01T00:00:00Z")).toISOString(), "2026-12-04T19:00:00.000Z", "never before first");
  const monthly = series({ every: "monthly", day: 3, weekday: undefined });
  assert.equal(nextStart(monthly, new Date("2026-12-04T00:00:00Z")).toISOString(), "2027-01-03T19:00:00.000Z");
});

test("due: one waiting event at a time, within open_days, not while paused unless forced", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  assert.equal(due(series(), undefined, now)?.toISOString(), "2026-12-04T19:00:00.000Z");
  assert.equal(due(series({ open_days: 2 }), undefined, now), undefined, "more than 2 days away");
  assert.equal(due(series({ paused: true }), undefined, now), undefined);
  assert.ok(due(series({ paused: true }), undefined, now, true));
  const waiting = spawn(series(), new Date("2026-12-04T19:00:00Z"), null, now.toISOString());
  assert.equal(due(series(), waiting, now), undefined, "the last one has not started");
  waiting.state = "live";
  assert.equal(due(series(), waiting, now), undefined, "the week after is 10 days away");
  assert.equal(due(series(), waiting, now, true)?.toISOString(), "2026-12-11T19:00:00.000Z", "forced: the week after the live one, never its own week again");
  assert.equal(due(series(), waiting, new Date("2026-12-05T19:00:00Z"))?.toISOString(), "2026-12-11T19:00:00.000Z");
});

test("spawn makes '{title} #n' from the template, planned, in its season", () => {
  const s = series({ next_n: 4 });
  const t = spawn(s, new Date("2026-12-04T19:00:00Z"), "q4", "2026-12-01T12:00:00.000Z");
  assert.deepEqual(
    [t.id, t.title, t.state, t.format, t.cap, t.check_in, t.tier, t.season, t.series, t.starts_at, t.log.at(-1)!.by],
    ["fri-4", "Friday Fights #4", "planned", "double", 32, true, "weekly", "q4", { id: "fri", n: 4 }, "2026-12-04T19:00:00.000Z", "site"],
  );
  assert.deepEqual([s.next_n, s.made], [5, ["fri-4"]]);
});

test("the clock opens sign-ups, then check-in, on time", () => {
  const s = series();
  const t = spawn(s, new Date("2026-12-04T19:00:00Z"), null, "2026-12-01T12:00:00.000Z");
  assert.equal(advance(s, t, new Date("2026-12-02T18:00:00Z")), false);
  assert.equal(advance(s, t, new Date("2026-12-02T19:00:00Z")), true);
  assert.equal(t.state, "sign_ups");
  assert.equal(advance(s, t, new Date("2026-12-04T18:29:00Z")), false);
  assert.equal(advance(s, t, new Date("2026-12-04T18:30:00Z")), true);
  assert.equal(t.state, "check_in");
  // Late: both at once.
  const late = spawn(s, new Date("2026-12-11T19:00:00Z"), null, "2026-12-05T12:00:00.000Z");
  advance(s, late, new Date("2026-12-11T18:45:00Z"));
  assert.equal(late.state, "check_in");
});

test("an event without a season of its own counts for the league season holding its start", () => {
  const league: League = {
    id: "ember",
    title: "Ember",
    organizers: [],
    seasons: [
      { id: "q4", title: "Q4", points: {}, best_of: null, starts_at: "2026-10-01T00:00:00.000Z", ends_at: "2027-01-01T00:00:00.000Z" },
      { id: "q1", title: "Q1", points: {}, best_of: null, starts_at: "2027-01-01T00:00:00.000Z" },
    ],
  };
  assert.equal(seasonFor(series(), league, "2026-12-04T19:00:00.000Z"), "q4");
  assert.equal(seasonFor(series(), league, "2027-01-08T19:00:00.000Z"), "q1");
  assert.equal(seasonFor(series({ season: "fixed" }), league, "2027-01-08T19:00:00.000Z"), "fixed");
  assert.equal(seasonFor(series(), undefined, "2027-01-08T19:00:00.000Z"), null);
});
