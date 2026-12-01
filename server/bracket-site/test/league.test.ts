import assert from "node:assert/strict";
import { test } from "node:test";

import { report } from "../src/bracket.ts";
import { DEFAULT_POINTS, placements, standings, type Season } from "../src/league.ts";
import { enter, move, type Tournament } from "../src/tournament.ts";

const AT = "2026-10-21T20:00:00.000Z";

/** A finished tournament of `count` players in season `season`, the lower seed winning every set. */
function played(id: string, count: number, season = "s1", order = (n: number) => n): Tournament {
  const t: Tournament = { id, title: id, games_to_win: 2, check_in: false, cap: null, starts_at: null, season, organizers: [], state: "sign_ups", entrants: [], rounds: 0, sets: [], log: [] };
  for (let n = 1; n <= count; n++) enter(t, { discord: `d${order(n)}`, name: `P${order(n)}`, ember_id: `e${order(n)}`, checked_in: false }, false);
  move(t, "start", "o", AT);
  const seed = (ember: string) => t.entrants.findIndex((entrant) => entrant.ember_id === ember);
  for (let open = t.sets.filter((set) => set.entries[0] && set.entries[1] && !set.winner); open.length; open = t.sets.filter((set) => set.entries[0] && set.entries[1] && !set.winner)) {
    for (const set of open) {
      const [a, b] = set.entries as [string, string];
      const winner = seed(a) < seed(b) ? a : b;
      report(t.sets, set.id, { winner, scores: { [winner]: 2, [winner === a ? b : a]: 0 }, key: null });
    }
  }
  t.state = "finished";
  return t;
}

test("placements: 1, 2, then everyone out in a round together", () => {
  const places = placements(played("t", 6));
  assert.deepEqual(Object.fromEntries(places), { d1: 1, d2: 2, d3: 3, d4: 3, d5: 5, d6: 5 });
  assert.deepEqual(Object.fromEntries(placements(played("two", 2))), { d1: 1, d2: 2 });
});

test("standings add each finished event of the season, best of N, by points then wins", () => {
  const season: Season = { id: "s1", title: "Season 1", points: DEFAULT_POINTS, best_of: 2 };
  // P2 wins the second event (seeded first there), P1 the first and third.
  const events = [played("a", 4), played("b", 4, "s1", (n) => [2, 1, 3, 4][n - 1]!), played("c", 2), played("other", 4, "s2")];
  const unfinished = played("d", 2);
  unfinished.state = "live";
  const rows = standings(season, [...events, unfinished]);
  assert.deepEqual(
    rows.map((row) => [row.name, row.points, row.events, row.won]),
    [
      ["P1", 200, 2, 2],
      ["P2", 170, 2, 1],
      ["P3", 100, 2, 0],
      ["P4", 100, 2, 0],
    ],
  );
  assert.equal(standings({ ...season, best_of: null }, events)[0]!.points, 270);
  assert.equal(standings({ ...season, points: { "1": 3 } }, events).at(-1)!.points, 0, "no * gives nothing");
});

test("a tie on points and wins goes to who won the sets between them", () => {
  const season: Season = { id: "s1", title: "Season 1", points: { "1": 10, "2": 6, "3": 6 }, best_of: null };
  // P2 beats P1, P1 beats P2, then P2 beats P1 in a semifinal they both
  // lose out of: 22 points and one win each, 2 sets to 1 for P2.
  const events = [played("a", 2, "s1", (n) => [2, 1][n - 1]!), played("b", 2), played("c", 3, "s1", (n) => [3, 2, 1][n - 1]!)];
  const rows = standings(season, events).filter((row) => row.name !== "P3");
  assert.deepEqual(rows.map((row) => [row.name, row.points, row.won]), [["P2", 22, 1], ["P1", 22, 1]], "head-to-head, not the name");
  // Without the third event it is one set each: the name decides.
  assert.deepEqual(standings(season, events.slice(0, 2)).map((row) => row.name), ["P1", "P2"]);
});

test("a season counts events inside its dates, of its size, by each event's tier table, then adjustments", () => {
  const finished = (t: Tournament, at: string) => {
    t.log.push({ at, by: "site", from: "live", to: "finished" });
    return t;
  };
  const season: Season = {
    id: "s1",
    title: "S1",
    points: { "1": 10, "2": 6, "*": 1 },
    best_of: null,
    starts_at: "2026-10-01T00:00:00.000Z",
    ends_at: "2027-01-01T00:00:00.000Z",
    tiers: { major: { "1": 50, "2": 30, "*": 5 } },
    min_entrants: 3,
  };
  const before = finished(played("before", 4), "2026-09-30T23:00:00.000Z");
  const small = finished(played("small", 2), "2026-10-10T20:00:00.000Z");
  const weekly = finished(played("weekly", 4), "2026-10-10T20:00:00.000Z");
  const major = { ...finished(played("major", 4, "s1", (n) => [2, 1, 3, 4][n - 1]!), "2026-11-10T20:00:00.000Z"), tier: "major" };
  const after = finished(played("after", 4), "2027-01-01T00:00:00.000Z");
  const rows = standings(season, [before, small, weekly, major, after]);
  assert.deepEqual(rows.map((row) => [row.name, row.points]), [["P2", 56], ["P1", 40], ["P3", 6], ["P4", 6]]);
  const adjusted = standings({ ...season, adjustments: [{ discord: "d4", name: "P4", points: 3, reason: "no-show refund", by: "o", at: "x" }, { discord: "d9", name: "P9", points: 2, reason: "hosting", by: "o", at: "x" }] }, [weekly, major]);
  assert.deepEqual(adjusted.map((row) => [row.name, row.points]), [["P2", 56], ["P1", 40], ["P4", 9], ["P3", 6], ["P9", 2]], "an adjustment counts, even for someone without results");
});

test("tiebreakers go in the season's order, the name last", () => {
  const season: Season = { id: "s1", title: "S1", points: { "1": 10, "2": 6, "3": 6 }, best_of: null };
  // a: P1 beats P2 in the final, P2 beat P3. b: P3 beats P1. P1 and P3 have 16 points, one win,
  // best result 1 and game difference 0 each; only the set between them tells them apart.
  const events = [played("a", 3), played("b", 2, "s1", (n) => [3, 1][n - 1]!)];
  const rows = standings(season, events);
  assert.deepEqual(rows.map((row) => [row.name, row.points, row.best, row.games_won - row.games_lost]), [["P3", 16, 1, 0], ["P1", 16, 1, 0], ["P2", 6, 2, 0]], "head-to-head");
  assert.deepEqual(standings({ ...season, tiebreakers: ["best_result", "game_diff"] }, events).slice(0, 2).map((row) => row.name), ["P1", "P3"], "without head-to-head: the name");
  assert.equal(standings({ ...season, final: rows }, []), rows, "a closed season's table is the one frozen at the close");
});
