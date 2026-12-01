// The desk's league and series dashboards and the team builder, over HTTP:
// what each screen reads, skipping a series week, a template change
// reaching the events made, finding and inviting players, the invite link.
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

const BOT = "bot-token";
const discordId = (n: number) => `20000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Org" },
  p2: { discord: discordId(2), operator: false, organizer: false, name: "Two" },
};
/** Discord accounts 01 to 08 are connected in Ember; 09 and 10 are not. */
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
const clock = new Date("2026-12-01T12:00:00.000Z");

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-dash-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, now: () => clock });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}
const org = (method: string, path: string, body?: unknown) => call(method, path, "org", body);
/** Discord account `n`, signed in through the bot. */
const as = (n: number, method: string, path: string, body?: unknown) => call(method, path, BOT, body, { "x-discord-user": discordId(n) });

/** A finished event: `order` places 1, 2, then 3 and 4. */
function finished(id: string, season: string | null, order: number[], at: string, series?: { id: string; n: number }): Tournament {
  const players = order.map((n) => ({ discord: discordId(n), name: `P${n}`, ember_id: emberId(n), checked_in: false }));
  const set = (sid: string, round: number, position: number, a: number, b: number) => ({ id: sid, round, position, entries: [emberId(a), emberId(b)] as [string, string], winner: emberId(a), scores: [2, 0] as [number, number], underway: false, key: null });
  const sets = [set("r1-1", 1, 0, order[0]!, order[3]!), set("r1-2", 1, 1, order[1]!, order[2]!), set("r2-1", 2, 0, order[0]!, order[1]!)];
  return { id, title: id, games_to_win: 2, check_in: false, cap: null, starts_at: at, season, organizers: [discordId(1)], state: "finished", entrants: players, rounds: 2, sets, log: [{ at, by: "site", from: "live", to: "finished" }], ...(series ? { series } : {}) };
}

test("the league dashboard: season progress, its numbers, standings with each player's last 3, what is coming, its series, and when it may close", async () => {
  assert.equal((await org("POST", "/leagues", { id: "lg", title: "Ember League" })).status, 201);
  assert.equal((await org("POST", "/leagues/lg/seasons", { id: "w26", title: "Winter 2026", starts_at: "2026-11-01T00:00:00Z", ends_at: "2027-01-31T00:00:00Z" })).status, 201);
  assert.equal((await org("POST", "/leagues/lg/seasons", { id: "a26", title: "Autumn 2026", starts_at: "2026-08-01T00:00:00Z", ends_at: "2026-11-01T00:00:00Z" })).status, 201);
  store.add(finished("w-1", "w26", [3, 4, 5, 6], "2026-11-07T21:00:00.000Z"));
  store.add(finished("w-2", "w26", [4, 3, 5, 6], "2026-11-14T21:00:00.000Z"));
  store.add(finished("w-3", "w26", [3, 5, 4, 6], "2026-11-21T21:00:00.000Z"));
  assert.equal((await org("POST", "/series", { id: "ff", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00", league: "lg", season: "w26" })).status, 201);
  seriesClock(store, clock);

  assert.equal((await call("GET", "/leagues/lg/dashboard", "p2")).status, 403, "the desk's, for its organizers");
  const dash = (await org("GET", "/leagues/lg/dashboard")).body;
  assert.equal(dash.season.id, "w26", "the season running now");
  assert.deepEqual(dash.seasons.map((each: { id: string; state: string }) => [each.id, each.state]), [["w26", "running"], ["a26", "ended"]]);
  // 30 days in of 91: week 5 of 13, 61 days left.
  assert.deepEqual([dash.progress.week, dash.progress.weeks, dash.progress.days_left], [5, 13, 61]);
  assert.deepEqual(dash.tiles, { events_counted: 3, players: 4, per_event: 4 });
  assert.deepEqual(dash.standings.slice(0, 2).map((row: { name: string; last: number[] }) => [row.name, row.last]), [["P3", [1, 2, 1]], ["P4", [3, 1, 2]]]);
  assert.deepEqual(dash.coming.map((each: { id: string }) => each.id), ["ff-1", "ff-2", "ff-3", "ff-4"]);
  assert.deepEqual([dash.next.id, dash.series], ["ff-1", [{ id: "ff", title: "Friday Fights", every: "weekly", tier: null, paused: false, events: 4 }]]);
  assert.equal(dash.closable, false, "not before its end");
  const autumn = (await org("GET", "/leagues/lg/dashboard?season=a26")).body;
  assert.deepEqual([autumn.season.id, autumn.tiles.events_counted, autumn.closable], ["a26", 0, true]);
  assert.equal((await org("GET", "/leagues/lg/dashboard?season=nope")).status, 404);
});

test("the series dashboard: now, the weeks ahead with a moved one, past events with winners, regulars; a skipped week holds against the clock and comes back", async () => {
  const hook = "https://discord.com/api/webhooks/123456789012345678/abc_DEF-1";
  assert.equal((await org("POST", "/series", { id: "tue", title: "Tuesday Tests", every: "weekly", weekday: 2, time: "19:00", template: { discord_webhook: hook } })).status, 201);
  // Two earlier events of the series, already played.
  store.add(finished("tue-old1", null, [3, 4, 5, 6], "2026-11-17T21:00:00.000Z", { id: "tue", n: 1 }));
  store.add(finished("tue-old2", null, [4, 3, 5, 7], "2026-11-24T21:00:00.000Z", { id: "tue", n: 2 }));
  const series = store.series("tue")!;
  store.putSeries({ ...series, made: ["tue-old1", "tue-old2"], next_n: 3 }, false);
  assert.deepEqual(seriesClock(store, clock), ["made tue-3", "made tue-4", "made tue-5", "made tue-6", "tue-3 sign_ups"]);
  // Moved an hour later.
  assert.equal((await org("PATCH", "/tournaments/tue-5", { starts_at: "2026-12-15T20:00:00.000Z" })).status, 200);

  let dash = (await org("GET", "/series/tue/dashboard")).body;
  assert.deepEqual([dash.now.id, dash.now.state], ["tue-3", "sign_ups"]);
  assert.deepEqual(dash.ahead.map((each: { id: string; moved: boolean }) => [each.id, each.moved]), [["tue-4", false], ["tue-5", true], ["tue-6", false]]);
  assert.deepEqual(dash.past.map((each: { id: string; winner: string | null; players: number }) => [each.id, each.players]), [["tue-old2", 4], ["tue-old1", 4]]);
  assert.deepEqual(dash.regulars.slice(0, 3), [{ name: "P3", events: 2 }, { name: "P4", events: 2 }, { name: "P5", events: 2 }]);
  assert.deepEqual([dash.series.template.discord, JSON.stringify(dash).includes(hook)], [true, false], "the webhook stays secret");
  assert.equal(JSON.stringify((await call("GET", "/series")).body).includes(hook), false, "and on the public reads");
  assert.equal(JSON.stringify((await call("GET", "/series/tue")).body).includes(hook), false);

  // Skip the week of tue-4: cancelled, and the clock does not make it again, weeks later too.
  assert.equal((await call("POST", "/series/tue/skip", "p2", { tournament: "tue-4", reason: "holidays" })).status, 403);
  assert.equal((await org("POST", "/series/tue/skip", { tournament: "tue-old1" })).status, 409, "a played event");
  dash = (await org("POST", "/series/tue/skip", { tournament: "tue-4", reason: "holidays" })).body;
  assert.deepEqual(dash.ahead.find((each: { id: string }) => each.id === "tue-4"), { id: "tue-4", title: "Tuesday Tests #4", state: "cancelled", starts_at: "2026-12-08T19:00:00.000Z", players: 0, n: 4, moved: false, skipped: "holidays" });
  const tue = (did: string[]) => did.filter((line) => line.includes("tue-"));
  assert.deepEqual(tue(seriesClock(store, new Date("2026-12-07T12:00:00.000Z"))), ["made tue-7"], "the next week joins at the end, the skipped one is not made again");
  assert.equal(store.all().filter((t) => t.starts_at === "2026-12-08T19:00:00.000Z").length, 1);
  assert.equal(store.get("tue-4")!.state, "cancelled");
  // Brought back, it is planned again and opens on its own time.
  dash = (await org("POST", "/series/tue/restore", { tournament: "tue-4" })).body;
  assert.equal(dash.ahead.find((each: { id: string }) => each.id === "tue-4").skipped, null);
  assert.deepEqual(tue(seriesClock(store, new Date("2026-12-07T12:00:00.000Z"))), ["tue-4 sign_ups"]);
  assert.equal((await org("POST", "/series/tue/restore", { tournament: "tue-4" })).status, 409, "not skipped");
});

test("a template change reaches the events made and not open yet, and the open ones only when asked", async () => {
  // tue-3 and tue-4 are open for sign-ups by now; tue-5 to tue-7 are planned.
  const before = (id: string) => store.get(id)!.games_to_win;
  assert.deepEqual(["tue-4", "tue-5"].map(before), [2, 2]);
  let changed = await org("PATCH", "/series/tue", { template: { games_to_win: 3, description: "Random stage." } });
  assert.deepEqual([changed.status, changed.body.applied], [200, ["tue-5", "tue-6", "tue-7"]]);
  assert.deepEqual([before("tue-4"), before("tue-5"), store.get("tue-5")!.description], [2, 3, "Random stage."]);
  changed = await org("PATCH", "/series/tue", { template: { games_to_win: 4 }, apply_open: true });
  assert.deepEqual(changed.body.applied, ["tue-3", "tue-4", "tue-5", "tue-6", "tue-7"]);
  assert.equal(before("tue-4"), 4);
  assert.equal((await org("PATCH", "/series/tue", { apply_open: "yes" })).status, 400);
});

test("the team builder: invited until joined, Ember links, a role change, events to enter, and only joined players enter", async () => {
  const made = await as(3, "POST", "/teams", { id: "emb", name: "Ember Squad", tag: "EMB", size: 2 });
  assert.deepEqual([made.status, made.body.size], [201, 2]);
  assert.equal((await as(3, "POST", "/teams", { id: "big", name: "Big", size: 11 })).status, 400);
  assert.equal((await as(3, "POST", "/teams/emb/members", { discord: discordId(9), name: "Nine" })).status, 201);
  assert.equal((await as(3, "PATCH", `/teams/emb/members/${discordId(9)}`, { role: "sub" })).status, 200);
  assert.equal((await as(4, "PATCH", `/teams/emb/members/${discordId(9)}`, { role: "starter" })).status, 403);
  assert.equal((await org("POST", "/tournaments", { id: "duo", title: "Duo Night", team: { size: 2, mode: "points" } })).status, 201);
  assert.equal((await org("POST", "/tournaments", { id: "trio", title: "Trio Night", team: { size: 3, mode: "crew" } })).status, 201);
  for (const id of ["duo", "trio"]) for (const action of ["plan", "open_sign_ups"]) await org("PUT", `/tournaments/${id}/state`, { action });

  assert.equal((await as(4, "GET", "/teams/emb/manage")).status, 403, "the captain's");
  let manage = (await as(3, "GET", "/teams/emb/manage")).body;
  assert.deepEqual(manage.team.members.map((m: { name: string; role: string; invited?: boolean }) => [m.name, m.role, !!m.invited]), [[discordId(3), "starter", false], ["Nine", "sub", true]]);
  assert.deepEqual(manage.linked, { [discordId(3)]: true, [discordId(9)]: false });
  assert.deepEqual(manage.events.map((each: { id: string }) => each.id), ["duo"], "only events for 2 a side with sign-ups open");
  // Nine has not joined: the team has one player who joined, too few to enter.
  assert.equal((await as(3, "POST", "/tournaments/duo/teams", { team: "emb" })).status, 409);
  assert.equal((await as(9, "POST", "/teams/emb/join")).status, 200);
  assert.equal((await as(3, "POST", "/tournaments/duo/teams", { team: "emb" })).status, 201);
  manage = (await as(3, "GET", "/teams/emb/manage")).body;
  assert.deepEqual([manage.events, manage.entered.map((each: { id: string }) => each.id)], [[], ["duo"]]);
});

test("finding players to invite: from the captain's events first, then people who signed in before; at least 2 characters, at most 10, the captain's only", async () => {
  store.add({ ...finished("mine", null, [3, 5, 6, 7], "2026-11-10T21:00:00.000Z"), organizers: [discordId(1)] });
  store.add({ ...finished("other", null, [1, 2, 8, 6], "2026-11-11T21:00:00.000Z"), organizers: [discordId(2)] });
  store.db.exec("CREATE TABLE IF NOT EXISTS seen_names (discord TEXT PRIMARY KEY, name TEXT NOT NULL)");
  store.db.prepare("INSERT INTO seen_names (discord, name) VALUES (?, ?)").run(discordId(10), "Pat Ten");
  for (let n = 11; n < 25; n++) store.db.prepare("INSERT INTO seen_names (discord, name) VALUES (?, ?)").run(`3000000000000000${n}`, `Pal ${n}`);

  assert.equal((await as(3, "GET", "/teams/emb/players?q=p")).status, 400, "2 characters");
  assert.equal((await as(4, "GET", "/teams/emb/players?q=p5")).status, 403, "the captain's only");
  assert.equal((await as(3, "POST", "/teams/emb/members", { discord: discordId(6), name: "P6" })).status, 201);
  const names = async (q: string) => (await as(3, "GET", `/teams/emb/players?q=${q}`)).body.players.map((row: { name: string; source: string; events: number }) => [row.name, row.source, row.events]);
  // A player of the captain's events, counted in each; a site name after them.
  store.db.prepare("INSERT INTO seen_names (discord, name) VALUES (?, ?)").run("300000000000000099", "P7 fan");
  assert.deepEqual(await names("p7"), [["P7", "events", 2], ["P7 fan", "site", 0]]);
  assert.deepEqual(await names("p6"), [], "P6 is on the team now");
  assert.deepEqual(await names("p8"), [], "P8 played only someone else's event");
  assert.deepEqual(await names("p3"), [], "not the captain");
  const pals = await names("pa");
  assert.equal(pals.length, 10, "at most 10");
  assert.deepEqual((await as(3, "GET", "/teams/emb/players?q=pa")).body.friends, [], "Friends from Ember come later");
  assert.deepEqual((await as(3, "GET", "/teams/emb/players?q=pat")).body.players, [{ discord: discordId(10), name: "Pat Ten", source: "site", events: 0 }]);
});

test("the invite link: off until the captain turns it on, a player signs in and joins, it stops when off or the roster is full", async () => {
  assert.equal((await as(4, "PUT", "/teams/emb/invite", { on: true })).status, 403);
  const invite = (await as(3, "PUT", "/teams/emb/invite", { on: true })).body;
  assert.deepEqual([invite.on, invite.open, typeof invite.token], [true, true, "string"]);
  const page = (await call("GET", `/team/join/${invite.token}`)).body as string;
  assert.match(page, /Join Ember Squad|Join \[EMB\] Ember Squad/);
  assert.match(page, /Sign in with Discord/);
  assert.match((await as(4, "GET", `/team/join/${invite.token}`)).body as string, /id="join"/);
  const joined = await as(4, "POST", `/teams/join/${invite.token}`);
  // A starter while the team has fewer than 2 who joined as starters, then a substitute.
  assert.deepEqual([joined.status, joined.body.members.find((m: { discord: string }) => m.discord === discordId(4))], [200, { discord: discordId(4), name: discordId(4), role: "starter" }]);
  assert.equal((await as(3, "PUT", "/teams/emb/invite", { on: false })).status, 200);
  assert.equal((await as(5, "POST", `/teams/join/${invite.token}`)).status, 409, "turned off");
  assert.match((await call("GET", `/team/join/${invite.token}`)).body as string, /turned off/);
  // Full: 2 a side and 5 substitutes is 7.
  await as(3, "PUT", "/teams/emb/invite", { on: true });
  for (const n of [5, 6, 7, 8]) assert.equal((await as(n, "POST", `/teams/join/${invite.token}`)).status, 200);
  assert.equal(store.team("emb")!.members.length, 7);
  assert.equal((await as(1, "POST", `/teams/join/${invite.token}`)).status, 409, "full");
  assert.equal((await call("GET", "/team/join/nosuchtoken0")).status, 404);
  // The invited player's own Join is on the team's page.
  assert.equal((await as(3, "POST", "/teams", { id: "two", name: "Two", members: [{ discord: discordId(6), name: "Six" }] })).status, 201);
  assert.match((await as(6, "GET", "/team/two")).body as string, /Join the team/);
  assert.doesNotMatch((await as(5, "GET", "/team/two")).body as string, /Join the team/);
});

test("the desk's script holds the new screens and parses", async () => {
  const { deskPage } = await import("../src/desk.ts");
  const scripts = deskPage({ name: "Org", organizer: true, discord: discordId(1) }).split("<script>").slice(1).map((part) => part.split("</script>")[0]!);
  const desk = scripts.find((script) => script.includes("function dashRoute"))!;
  for (const name of ["leagueDash", "seriesDash", "teamPage", "newTeam"]) assert.match(desk, new RegExp(`async function ${name}\\(`));
  assert.doesNotThrow(() => new Function(desk));
});
