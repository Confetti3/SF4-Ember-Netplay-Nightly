// Questions several pages ask, answered in one place: a player's set now, a
// league's current season, and which events come next.
import assert from "node:assert/strict";
import { test } from "node:test";

import { leagueDashboard } from "../src/dash-routes.ts";
import { CREATE_DESK } from "../src/desk-create.ts";
import { TEAM_DESK } from "../src/desk-leagues.ts";
import { page } from "../src/page.ts";
import { nextSteps, seriesCards } from "../src/public-data.ts";
import { seriesPage } from "../src/league-page.ts";
import { Store } from "../src/store.ts";
import type { League } from "../src/league.ts";
import type { Series } from "../src/series.ts";
import type { Tournament } from "../src/tournament.ts";

const NOW = "2026-12-22T12:00:00.000Z";
const discordId = (n: number) => `20000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const player = (n: number) => ({ discord: discordId(n), name: `P${n}`, ember_id: emberId(n), checked_in: false });
const event = (id: string, state: Tournament["state"], more: object = {}) =>
  ({ id, title: id.toUpperCase(), games_to_win: 2, check_in: false, cap: null, starts_at: null, season: null, organizers: [discordId(1)], state, entrants: [], rounds: 1, sets: [], log: [], ...more }) as unknown as Tournament;
const set = (id: string, a: number, b: number, more = {}) => ({ id, round: 1, position: 0, entries: [emberId(a), emberId(b)], winner: null, scores: null, underway: false, key: null, ...more });

test("with several open sets, the home page and the event page name the same one: the one that can be played", () => {
  const store = new Store(":memory:");
  const match = "emt_5b8c1f0a-0000-4000-8000-000000000001";
  const t = event("rr", "live", { entrants: [player(2), player(3), player(4)], sets: [set("a", 2, 3), set("b", 2, 4, { position: 1, ember_match: match })] });
  const [step] = nextSteps(store, [t], discordId(2), "brg_abc");
  assert.partialDeepStrictEqual(step, { kind: "match", opponent: "P4" });
  const shown = page(t, discordId(2), true, "P2", false, false, { bridgeId: "brg_abc" });
  assert.match(shown, /Your set is up<\/h2><p class="state">vs P4</);
  assert.match(shown, new RegExp(`button primary big" href="[^"]*${match}`));
  assert.match(shown, /\/sets\/b\/concede/);
  store.close();
});

test("a held set is on hold on both pages, without a join button in the panel", () => {
  const store = new Store(":memory:");
  const t = event("hold", "live", { entrants: [player(2), player(3)], sets: [set("a", 2, 3, { held: true, ember_match: "emt_5b8c1f0a-0000-4000-8000-000000000002" })] });
  assert.partialDeepStrictEqual(nextSteps(store, [t], discordId(2), "brg_abc")[0], { held: true });
  const shown = page(t, discordId(2), true, "P2", false, false, { bridgeId: "brg_abc" });
  assert.match(shown, /Your set is on hold<\/h2>/);
  assert.doesNotMatch(shown, /Your set is up|button primary big/);
  store.close();
});

test("an open set comes before a held one, also while neither has its Ember match", () => {
  const store = new Store(":memory:");
  const t = event("two", "live", { entrants: [player(2), player(3), player(4)], sets: [set("a", 2, 3, { held: true }), set("b", 2, 4, { position: 1 })] });
  assert.partialDeepStrictEqual(nextSteps(store, [t], discordId(2))[0], { opponent: "P4", held: false });
  assert.match(page(t, discordId(2), true, "P2"), /Your set is up<\/h2><p class="state">vs P4</);
  store.close();
});

test("between seasons the dashboard shows the one that has begun, whatever order they were made in", () => {
  const store = new Store(":memory:");
  const season = (id: string, starts_at: string, ends_at: string) => ({ id, title: id, points: { "*": 1 }, best_of: null, starts_at, ends_at });
  const league = { id: "lg", title: "League", organizers: [], seasons: [season("next", "2027-01-10T00:00:00Z", "2027-03-01T00:00:00Z"), season("last", "2026-09-01T00:00:00Z", "2026-12-01T00:00:00Z"), season("first", "2026-05-01T00:00:00Z", "2026-08-01T00:00:00Z")] } as unknown as League;
  store.putLeague(league, true);
  const dash = leagueDashboard(store, league, null, NOW);
  assert.deepEqual([dash.season?.id, dash.new_events], ["last", "next"], "a new event goes to the one to come, where it earns points");
  assert.equal(leagueDashboard(store, { ...league, seasons: league.seasons.slice(1) }, null, NOW).new_events, null, "every season is over");
  assert.equal(leagueDashboard(store, league, "next", "2026-10-01T00:00:00.000Z").new_events, "next", "the coming season, when that is the one shown");
  store.close();
});

test("a series card and the series' page name the same next event when one has no start", () => {
  const store = new Store(":memory:");
  const series = { id: "fri", title: "Friday", organizers: [discordId(1)], every: "weekly", weekday: 5, time: "19:00", sign_ups_hours: 72, league: null, season: null, paused: false, made: ["open", "dated"], template: { games_to_win: 2, format: "single" } } as unknown as Series;
  store.putSeries(series, true);
  const events = [event("open", "planned"), event("dated", "planned", { starts_at: "2026-12-25T19:00:00.000Z" })];
  assert.equal(seriesCards(store, events)[0]!.next?.id, "dated");
  assert.match(seriesPage(series, events, null, { name: null, signIn: true, here: "/s/fri", admin: false }), /<span class="eyebrow">Next<\/span><h2>DATED</);
  store.close();
});

test("Break up asks once, and does nothing when the organizer says no", async () => {
  for (const yes of [false, true]) {
    const calls: string[] = [];
    let asked = 0;
    const clicks: ((event: object) => unknown)[] = [];
    const button = { dataset: { withdraw: "red", name: "Red" }, onclick: null as null | (() => unknown), addEventListener: (_: string, heard: (event: object) => unknown) => clicks.push(heard) };
    const document = { querySelectorAll: (which: string) => (which === "[data-withdraw]" ? [button] : []) };
    const handlers = new Function("$", "document", "confirm", "act", "T", `${TEAM_DESK}\nreturn teamHandlers;`)(
      () => null, document, () => (asked += 1, yes), async (method: string, path: string) => calls.push(`${method} ${path}`), (id: string) => `/tournaments/${id}`,
    ) as (t: object, again: () => void) => void;
    handlers({ id: "duo", organizers: [], teams: [] }, () => {});
    assert.equal(clicks.length, 0, "one handler, so nothing hangs on their order");
    await button.onclick!();
    assert.deepEqual([asked, calls], [1, yes ? ["DELETE /tournaments/duo/teams/red"] : []]);
  }
});

test("a set with no opening time is listed after those that have one", () => {
  const t = event("late", "live", { entrants: [player(2), player(3), player(4), player(5)], sets: [set("a", 2, 3), set("b", 4, 5, { position: 1, open_since: NOW })] });
  assert.match(page(t, null, true), /<ul class="next"[^>]*>.*P4 vs P5.*P2 vs P3/);
});

test("Create opened from a league whose seasons are over drops the season of the league before it", async () => {
  const form = new Function("api", "owns", "localInput", "two", `${CREATE_DESK}\ndraw = () => {};\nreturn { create, held: () => [draft.league, draft.season] };`)(
    async () => ({ leagues: [] }), () => true, () => "", String,
  ) as { create: (kind: string, query: string) => Promise<void>; held: () => string[] };
  await form.create("tournament", "league=a&season=a1");
  assert.deepEqual(form.held(), ["a", "a1"]);
  await form.create("tournament", "league=b");
  assert.deepEqual(form.held(), ["b", ""]);
});
