// Series, seasons and team events over HTTP, as organizers, captains, the
// Discord bot and the connector use them.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { seriesClock } from "../src/league-routes.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";
import type { Tournament } from "../src/tournament.ts";

const OPERATOR = "operator-test-token";
const CONNECTOR = "connector-test-token";
const BOT = "bot-test-token";
const discordId = (n: number) => `10000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefgh"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  "organizer-1": { discord: discordId(1), operator: false, organizer: true, name: "Org" },
  "player-2": { discord: discordId(2), operator: false, organizer: false, name: "Two" },
};
/** Discord accounts 01 to 08 are all connected in Ember. */
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n <= 8).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch() {
    return {};
  },
  async recordGame() {
    return {};
  },
  async voidGame() {
    return {};
  },
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;
let clock = new Date("2026-12-01T12:00:00.000Z");

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-leagues-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: OPERATOR, connectorToken: CONNECTOR, botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, now: () => clock });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, path: string, options: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), ...options.headers },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}
const organizer = (method: string, path: string, body?: unknown) => call(method, path, { token: "organizer-1", body });
const player = (method: string, path: string, body?: unknown) => call(method, path, { token: "player-2", body });
const bot = (n: number, method: string, path: string, body?: unknown) => call(method, path, { token: BOT, body, headers: { "x-discord-user": discordId(n) } });
const connector = (id: string, method: string, path: string, body?: unknown, key?: string) =>
  call(method, `/tournaments/${id}/ember${path}`, { token: CONNECTOR, body, headers: { "ember-brackets-contract": "1", ...(key ? { "idempotency-key": key } : {}) } });

/** A finished singles event in `season`: `order` wins in that order (1st, 2nd, then the rest out in round one). */
function finished(id: string, season: string, order: number[], at: string): Tournament {
  const players = order.map((n) => ({ discord: discordId(n), name: `P${n}`, ember_id: emberId(n), checked_in: false }));
  const sets =
    order.length === 2
      ? [{ id: "r1-1", round: 1, position: 0, entries: [emberId(order[0]!), emberId(order[1]!)] as [string, string], winner: emberId(order[0]!), scores: [2, 0] as [number, number], underway: false, key: null }]
      : [
          { id: "r1-1", round: 1, position: 0, entries: [emberId(order[0]!), emberId(order[3]!)] as [string, string], winner: emberId(order[0]!), scores: [2, 0] as [number, number], underway: false, key: null },
          { id: "r1-2", round: 1, position: 1, entries: [emberId(order[1]!), emberId(order[2]!)] as [string, string], winner: emberId(order[1]!), scores: [2, 1] as [number, number], underway: false, key: null },
          { id: "r2-1", round: 2, position: 0, entries: [emberId(order[0]!), emberId(order[1]!)] as [string, string], winner: emberId(order[0]!), scores: [2, 1] as [number, number], underway: false, key: null },
        ];
  return { id, title: id, games_to_win: 2, check_in: false, cap: null, starts_at: null, season, organizers: [discordId(1)], state: "finished", entrants: players, rounds: order.length === 2 ? 1 : 2, sets, log: [{ at, by: "site", from: "live", to: "finished" }] };
}

test("a series keeps weeks of events ahead, each opening on its own time; cancelling or moving one leaves the rest", async () => {
  assert.equal((await organizer("POST", "/series", { id: "fri", title: "Friday Fights", every: "weekly", time: "19:00" })).status, 400, "weekday is required");
  assert.equal((await player("POST", "/series", { id: "fri", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00" })).status, 403);
  assert.equal((await organizer("POST", "/series", { id: "fri", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00", weeks_ahead: 13 })).status, 400);
  const made = await organizer("POST", "/series", { id: "fri", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00", template: { games_to_win: 3, format: "double", check_in: true } });
  assert.equal(made.status, 201);
  // Its webhook is a secret: the public reads say only whether it has one.
  const hook = "https://discord.com/api/webhooks/123456789012345678/abc_DEF-1";
  assert.equal((await organizer("PATCH", "/series/fri", { template: { discord_webhook: hook } })).status, 200);
  const shown = [(await call("GET", "/series")).body, (await call("GET", "/series/fri")).body];
  assert.deepEqual([shown.some((body) => JSON.stringify(body).includes(hook)), shown[1].template.discord], [false, true]);
  assert.equal((await organizer("PATCH", "/series/fri", { template: { discord_webhook: null } })).status, 200);
  assert.deepEqual([made.body.sign_ups_hours, made.body.check_in_minutes, made.body.organizers], [48, 30, [discordId(1)]]);

  // 2026-12-01 is a Tuesday: four Fridays fall in the next four weeks.
  assert.deepEqual(seriesClock(store, clock), ["made fri-1", "made fri-2", "made fri-3", "made fri-4"]);
  assert.deepEqual(seriesClock(store, clock), [], "nothing twice");
  const first = (await call("GET", "/tournaments/fri-1")).body;
  assert.deepEqual([first.title, first.state, first.games_to_win, first.format, first.starts_at, first.series], ["Friday Fights #1", "planned", 3, "double", "2026-12-04T19:00:00.000Z", { id: "fri", n: 1 }]);
  assert.equal((await call("GET", "/tournaments/fri-4")).body.starts_at, "2026-12-25T19:00:00.000Z");

  // Each opens on its own time: only the first is two days away.
  assert.deepEqual(seriesClock(store, new Date("2026-12-02T19:00:00.000Z")), ["fri-1 sign_ups"]);
  // Cancel the first and move the second a day later: the rest keep their dates, and the second opens on its new time.
  store.save({ ...store.get("fri-1")!, state: "cancelled" });
  store.save({ ...store.get("fri-2")!, starts_at: "2026-12-12T19:00:00.000Z" });
  assert.deepEqual(seriesClock(store, new Date("2026-12-09T19:00:00.000Z")), ["made fri-5"], "a week on, the next Friday joins the end; fri-2 waits for its new time");
  assert.equal((await call("GET", "/tournaments/fri-5")).body.starts_at, "2027-01-01T19:00:00.000Z");
  assert.deepEqual(seriesClock(store, new Date("2026-12-10T19:00:00.000Z")), ["fri-2 sign_ups"]);
  assert.deepEqual(seriesClock(store, new Date("2026-12-12T18:30:00.000Z")), ["made fri-6", "fri-2 check_in"]);
  assert.deepEqual(seriesClock(store, new Date("2026-12-16T19:00:00.000Z")), ["fri-3 sign_ups"]);
  // Paused: the clock makes nothing more; an organizer still may, after the last one made.
  assert.equal((await organizer("PATCH", "/series/fri", { paused: true })).status, 200);
  assert.deepEqual(seriesClock(store, new Date("2026-12-20T12:00:00.000Z")).filter((line) => line.startsWith("made")), []);
  const next = await organizer("POST", "/series/fri/next");
  assert.deepEqual([next.status, next.body.id, next.body.starts_at], [201, "fri-7", "2027-01-15T19:00:00.000Z"]);
  const page = (await call("GET", "/series/fri")).body;
  assert.deepEqual(page.events.map((each: { id: string }) => each.id), ["fri-7", "fri-6", "fri-5", "fri-4", "fri-3", "fri-2", "fri-1"]);
});

test("a season: settings, a public adjustment, then the close locks, freezes, awards and enters the finals", async () => {
  assert.equal((await organizer("POST", "/leagues", { id: "ember", title: "Ember League" })).status, 201);
  const made = await organizer("POST", "/leagues/ember/seasons", { id: "q4", title: "Q4 2026", best_of: 3, starts_at: "2026-10-01T00:00:00Z", ends_at: "2027-01-01T00:00:00Z" });
  assert.deepEqual([made.status, made.body.ends_at], [201, "2027-01-01T00:00:00.000Z"]);
  assert.equal((await organizer("PATCH", "/leagues/ember/seasons/q4", { tiebreakers: ["head_to_head", "nope"] })).status, 400);
  assert.equal((await organizer("PATCH", "/leagues/ember/seasons/q4", { ends_at: "2026-09-01T00:00:00Z" })).status, 400, "ends after it starts");
  const finals = await organizer("POST", "/tournaments", { id: "q4-finals", title: "Q4 Finals" });
  assert.equal(finals.status, 201);
  const set = await organizer("PATCH", "/leagues/ember/seasons/q4", { tiers: { major: { "1": 300, "*": 10 } }, finals: { tournament: "q4-finals", qualify: 2 } });
  assert.deepEqual([set.status, set.body.finals], [200, { tournament: "q4-finals", qualify: 2 }]);

  store.add(finished("w1", "q4", [3, 4, 5, 6], "2026-11-06T21:00:00.000Z"));
  store.add({ ...finished("w2", "q4", [4, 3], "2026-11-13T21:00:00.000Z"), tier: "major" });
  store.add(finished("w0", "q4", [6, 5], "2026-09-13T21:00:00.000Z"));
  // New seasons count only events of 4 or more: w2 (2 players) gives nothing.
  assert.equal(made.body.min_entrants, 4);
  const small = await call("GET", "/leagues/ember/seasons/q4/standings");
  assert.deepEqual(small.body.standings.map((row: { name: string; points: number }) => [row.name, row.points]), [["P3", 100], ["P4", 70], ["P5", 50], ["P6", 50]]);
  assert.match((await call("GET", "/l/ember/q4")).body, /4 players; smaller events give no points/);
  assert.equal((await organizer("PATCH", "/leagues/ember/seasons/q4", { min_entrants: 2 })).status, 200);
  assert.equal((await player("POST", "/leagues/ember/seasons/q4/adjustments", { discord: discordId(5), name: "P5", points: 5, reason: "hosting" })).status, 403);
  const adjusted = await organizer("POST", "/leagues/ember/seasons/q4/adjustments", { discord: discordId(5), name: "P5", points: 5, reason: "ran the stream" });
  assert.equal(adjusted.status, 201);
  const table = await call("GET", "/leagues/ember/seasons/q4/standings");
  assert.equal(table.body.state, "running");
  assert.deepEqual(table.body.standings.map((row: { name: string; points: number }) => [row.name, row.points]), [["P4", 370], ["P3", 110], ["P5", 55], ["P6", 50]]);

  const closed = await organizer("POST", "/leagues/ember/seasons/q4/close");
  assert.equal(closed.status, 200);
  assert.deepEqual(closed.body.qualified, ["P4", "P3"]);
  assert.deepEqual(closed.body.awards.map((award: { name: string; kind: string }) => [award.name, award.kind]), [["P4", "season_champion"], ["P3", "season_top_3"], ["P5", "season_top_3"]]);
  const entrants = (await call("GET", "/tournaments/q4-finals")).body.entrants;
  assert.deepEqual(entrants.map((each: { name: string; ember_id: string }) => [each.name, each.ember_id]), [["P4", emberId(4)], ["P3", emberId(3)]], "seeded by the table");
  // Frozen: a later change to its events does not rewrite it.
  store.delete("w2");
  const after = await call("GET", "/leagues/ember/seasons/q4/standings");
  assert.deepEqual([after.body.state, after.body.standings[0].points], ["closed", 370]);
  assert.equal((await organizer("POST", "/leagues/ember/seasons/q4/adjustments", { discord: discordId(5), name: "P5", points: 5, reason: "late" })).status, 409);
  const news = (await call("GET", "/leagues/ember/feed")).body.items.map((item: { text: string }) => item.text);
  assert.ok(news.includes("Q4 2026: P4, P3 qualified for Q4 Finals."));
  assert.ok(news.includes("Q4 2026: P5 +5 points (ran the stream)."));
});

test("a crew battle: captains enter teams, orders stay blind, the connector plays legs, the team bracket moves on", async () => {
  // Team A: captain 01 with 02. Team B: captain 03 (through the bot) with 04.
  const a = await organizer("POST", "/teams", { id: "alpha", name: "Alpha", tag: "ALP", members: [{ discord: discordId(2), name: "Two" }] });
  assert.deepEqual([a.status, a.body.captain, a.body.members.length], [201, discordId(1), 2]);
  assert.equal((await bot(3, "POST", "/teams", { id: "beta", name: "Beta" })).status, 201);
  assert.equal((await player("POST", "/teams/beta/members", { discord: discordId(2), name: "Two" })).status, 403, "only its captain");
  assert.equal((await bot(3, "POST", "/teams/beta/members", { discord: discordId(4), name: "Four" })).status, 201);
  // Added by a captain, a player is invited until they join themself.
  assert.equal((await bot(3, "POST", "/teams/beta/join")).status, 200, "the captain is on it already");
  assert.equal((await bot(5, "POST", "/teams/beta/join")).status, 403, "not invited");
  assert.equal((await bot(4, "POST", "/teams/beta/join")).status, 200);
  assert.equal((await player("POST", "/teams/alpha/join")).status, 200);

  assert.equal((await organizer("POST", "/tournaments", { id: "big", title: "Big", team: { size: 11, mode: "crew" } })).status, 400, "at most 10 a side");
  assert.equal((await organizer("POST", "/tournaments", { id: "big", title: "Big", team: { size: 10, mode: "crew" } })).status, 201);
  assert.equal((await organizer("POST", "/tournaments", { id: "crew", title: "Crew Night", team: { size: 2, mode: "crew" } })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await organizer("PUT", "/tournaments/crew/state", { action });
  assert.equal((await player("POST", "/tournaments/crew/teams", { team: "beta" })).status, 403, "only its captain enters it");
  assert.equal((await bot(3, "POST", "/tournaments/crew/teams", { team: "beta" })).status, 201);
  assert.equal((await organizer("POST", "/tournaments/crew/teams", { team: "alpha" })).status, 201);
  // Entered, a standing team's other members are asked, and each accepts to play.
  assert.deepEqual((await call("GET", "/tournaments/crew")).body.entrants.map((each: { discord: string }) => each.discord), [discordId(3), discordId(1)], "only the captains so far");
  assert.equal((await bot(4, "POST", "/tournaments/crew/teams/beta/accept")).status, 200);
  assert.equal((await player("POST", "/tournaments/crew/teams/alpha/accept")).status, 200);
  // A player signs up on their own; in no team at the start, they are left out and the feed says so.
  assert.equal((await bot(5, "POST", "/tournaments/crew/entrants", {})).status, 201);
  const live = await organizer("PUT", "/tournaments/crew/state", { action: "start" });
  assert.deepEqual([live.status, live.body.sets[0].entries, live.body.entrants.length], [200, ["beta", "alpha"], 4]);
  assert.deepEqual((await call("GET", "/tournaments/crew/feed")).body.items.map((item: { text: string }) => item.text).filter((text: string) => text.includes("in no team")), [`Not in the bracket, in no team: ${discordId(5)}.`]);

  assert.equal((await bot(3, "PUT", "/tournaments/crew/ties/r1-1/order", { order: [discordId(4), discordId(3)] })).status, 200);
  const blind = (await call("GET", "/tournaments/crew")).body.ties[0];
  assert.deepEqual([blind.orders, blind.orders_in, blind.legs], [[null, null], [true, false], []]);
  assert.equal((await player("PUT", "/tournaments/crew/ties/r1-1/order", { order: [discordId(1), discordId(2)] })).status, 403, "not a captain");
  assert.equal((await organizer("PUT", "/tournaments/crew/ties/r1-1/order", { order: [discordId(2), discordId(1)] })).status, 200);

  const open = (await connector("crew", "GET", "/sets?state=open")).body.sets;
  assert.deepEqual(open.map((each: { id: string; entries: { accounts: { discord: string }[] }[] }) => [each.id, each.entries.map((entry) => entry.accounts[0]!.discord)]), [["r1-1-g1", [discordId(4), discordId(2)]]]);
  const leg = (id: string, winner: number, loser: number) =>
    connector("crew", "POST", `/sets/${id}/report`, { winner: emberId(winner), scores: [{ entry: emberId(winner), games: 2 }, { entry: emberId(loser), games: 1 }] }, `key-${id}`);
  assert.equal((await leg("r1-1-g1", 2, 4)).status, 200);
  assert.equal((await leg("r1-1-g1", 2, 4)).status, 200, "a repeat");
  assert.deepEqual((await connector("crew", "GET", "/sets?state=open")).body.sets.map((each: { id: string }) => each.id), ["r1-1-g2"], "Two stays on against Three");
  assert.equal((await leg("r1-1-g2", 2, 3)).status, 200);
  const done = (await call("GET", "/tournaments/crew")).body;
  assert.deepEqual([done.state, done.sets[0].winner, done.sets[0].scores], ["finished", "alpha", [0, 2]]);
  const feed = (await call("GET", "/tournaments/crew/feed")).body.items.map((item: { text: string }) => item.text);
  assert.ok(feed.includes("Alpha beats Beta 2-0."));
  // The champion award goes to Two, who played; One never did.
  const awards = (await call("GET", `/players/${discordId(2)}`)).body.awards.map((award: { kind: string; detail: string }) => [award.kind, award.detail]);
  assert.deepEqual(awards, [["champion", "1st place with Alpha"]]);
  assert.equal((await call("GET", `/players/${discordId(1)}`)).body.awards.length, 0);
  const team = (await call("GET", "/teams/alpha")).body;
  assert.deepEqual(team.tournaments.map((each: { id: string }) => each.id), ["crew"]);
});

test("the public pages: a series, a season's table, a team, and a team event's ties", async () => {
  const series = await call("GET", "/s/fri");
  assert.equal(series.status, 200);
  assert.match(series.body, /Friday Fights #2/);
  assert.match(series.body, /Every week, Friday, 19:00 UTC/);
  const season = await call("GET", "/l/ember/q4");
  assert.equal(season.status, 200);
  assert.match(season.body, /<td><b>P4<\/b><\/td><td><b>370<\/b>/);
  assert.match(season.body, /Season champion/);
  assert.match(season.body, /P5<\/b> \+5: ran the stream/);
  assert.match(season.body, /<a href="\/l">Leagues<\/a>/);
  assert.match(season.body, /<h2>Events<\/h2>.*<a class="tcard" href="\/t\//s);
  assert.equal((await organizer("PATCH", "/series/fri", { league: "ember", season: "q4" })).status, 200);
  assert.match((await call("GET", "/l/ember/q4")).body, /<h2>Series<\/h2>.*<a class="tcard" href="\/s\/fri">/s);
  const counting = (await call("GET", "/s/fri")).body;
  assert.match(season.body, /Top \d+ qualify</);
  assert.match(counting, /<a href="\/l">Leagues<\/a>/);
  assert.match(counting, /<a class="button ghost" href="\/l\/ember\/q4">[^<]* table<\/a>/);
  // A draft of the season is its organizers' alone.
  assert.equal((await organizer("POST", "/tournaments", { id: "hidden", title: "Hidden Draft", season: "q4" })).status, 201);
  assert.doesNotMatch((await call("GET", "/l/ember/q4")).body, /Hidden Draft/);
  // Declining is the invited player's own choice, offered to them alone.
  assert.equal((await organizer("POST", "/teams", { id: "gamma", name: "Gamma", captain: discordId(3), members: [{ discord: discordId(2), name: "Two" }] })).status, 201);
  const invited = (await player("GET", "/team/gamma")).body as string;
  assert.match(invited, new RegExp(`<button class="ghost" id="decline" data-path="/teams/gamma/members/${discordId(2)}"`));
  for (const other of [(await call("GET", "/team/gamma")).body, (await organizer("GET", "/team/gamma")).body]) assert.doesNotMatch(other as string, /id="decline"/);
  assert.equal((await player("DELETE", `/teams/gamma/members/${discordId(2)}`)).status, 200);
  const team = await call("GET", "/team/alpha");
  assert.equal(team.status, 200);
  assert.match(team.body, /\[ALP\] Alpha/);
  assert.match(team.body, /🏆 Won/);
  const crew = await call("GET", "/t/crew");
  assert.match(crew.body, /<h2>Ties<\/h2>/);
  assert.match(crew.body, /Champion<\/span><p class="champ">🏆 \[ALP\] Alpha/);
  assert.equal((await call("GET", "/team/nobody")).status, 404);
  assert.equal((await call("GET", "/l/ember")).status, 404);
});

test("a Swiss event through the connector: labelled rounds, a withdrawn player's walkover, standings, a top cut and the page", async () => {
  assert.equal((await organizer("POST", "/tournaments", { id: "sw", title: "Swiss Night", format: "swiss", group_rule: { cut: 1 } })).status, 400, "a cut of at least 2");
  assert.equal((await organizer("POST", "/tournaments", { id: "sw", title: "Swiss Night", format: "swiss", team: { size: 2, mode: "crew" } })).status, 400, "no team Swiss");
  assert.equal((await organizer("POST", "/series", { id: "swt", title: "S", every: "weekly", weekday: 2, time: "19:00", template: { format: "round_robin", team: { size: 2, mode: "points" } } })).status, 400);
  const made = await organizer("POST", "/tournaments", { id: "sw", title: "Swiss Night", format: "swiss", group_rule: { rounds: 2, cut: 2 } });
  assert.deepEqual([made.status, made.body.group_rule], [201, { rounds: 2, pools: 1, cut: 2, cut_format: "double" }], "a new event's cut is double elimination");
  for (const action of ["plan", "open_sign_ups"]) await organizer("PUT", "/tournaments/sw/state", { action });
  for (const n of [3, 4, 5, 6]) assert.equal((await bot(n, "POST", "/tournaments/sw/entrants", {})).status, 201);
  assert.equal((await organizer("PUT", "/tournaments/sw/state", { action: "start" })).status, 200);

  type Open = { id: string; round_label: string; entries: { id: string }[] };
  const openSets = async (): Promise<Open[]> => (await connector("sw", "GET", "/sets?state=open")).body.sets;
  const win = (set: Open, slot: 0 | 1) =>
    connector("sw", "POST", `/sets/${set.id}/report`, { winner: set.entries[slot]!.id, scores: [{ entry: set.entries[slot]!.id, games: 2 }, { entry: set.entries[1 - slot]!.id, games: 1 }] }, `key-${set.id}`);
  let open = await openSets();
  assert.deepEqual(open.map((set) => [set.id, set.round_label, set.entries.map((entry) => entry.id)]), [
    ["s1-1", "Swiss round 1", [emberId(3), emberId(5)]],
    ["s1-2", "Swiss round 1", [emberId(4), emberId(6)]],
  ]);
  for (const set of open) assert.equal((await win(set, 0)).status, 200);
  open = await openSets();
  assert.deepEqual(open.map((set) => set.id), ["s2-1", "s2-2"], "the next round, made by the site");
  // Six leaves: their round 2 set is Five's walkover, and Six plays no more.
  assert.equal((await bot(6, "DELETE", `/tournaments/sw/entrants/${discordId(6)}`)).status, 204);
  open = await openSets();
  assert.deepEqual(open.map((set) => set.entries.map((entry) => entry.id)), [[emberId(3), emberId(4)]]);
  assert.equal((await win(open[0]!, 0)).status, 200);

  const table = (await call("GET", "/tournaments/sw/standings")).body;
  assert.deepEqual(table.pools[0].map((row: { discord: string; wins: number; losses: number; buchholz: number; out: boolean }) => [row.discord, row.wins, row.losses, row.buchholz, row.out]), [
    [discordId(3), 2, 0, 2, false],
    [discordId(4), 1, 1, 2, false],
    [discordId(5), 1, 1, 2, false],
    [discordId(6), 0, 2, 2, true],
  ]);
  // The top two play the cut, double elimination: Four takes the winners final, Three the grand final, so a reset follows.
  const labels = async () => (await openSets()).map((set) => [set.id, set.round_label]);
  assert.deepEqual(await labels(), [["r1-1", "Winners final"]]);
  assert.equal((await win((await openSets())[0]!, 1)).status, 200);
  assert.deepEqual(await labels(), [["r2-1", "Grand final"]]);
  assert.equal((await win((await openSets())[0]!, 1)).status, 200);
  assert.deepEqual(await labels(), [["r3-1", "Grand final reset"]]);
  assert.equal((await win((await openSets())[0]!, 0)).status, 200);
  const done = (await call("GET", "/tournaments/sw")).body;
  assert.equal(done.state, "finished");
  const html = (await call("GET", "/t/sw")).body as string;
  for (const text of ["Swiss standings", "Buchholz", "Top cut", "Swiss · First to"]) assert.ok(html.includes(text), text);
  assert.equal((await call("GET", "/tournaments/crew/standings")).status, 404);
});
