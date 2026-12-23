// What a player and an organizer reach from their own side, over HTTP: their
// next steps, their standing teams, the people they may pick, and the
// leagues and series; and who is refused.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import { Admin } from "../src/admin.ts";
import { deskPage } from "../src/desk.ts";
import { leagueCards, nextSteps, seasonLinks, seriesCards } from "../src/public-data.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";
import type { Tournament } from "../src/tournament.ts";

const BOT = "bot-token";
const NOW = "2026-12-22T12:00:00.000Z";
const discordId = (n: number) => `20000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Org" },
  other: { discord: discordId(9), operator: false, organizer: true, name: "Other" },
};
const store = new Store(":memory:");
const admin = new Admin({ db: store.db, store, admins: [], now: () => NOW });
let base: string;
let close: () => void;

before(async () => {
  const server = bracketSite({ store, admin, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: { lookupPlayers: async () => [] } as never, now: () => new Date(NOW) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => {
  close();
  store.close();
});

async function call(method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}
const as = (n: number, method: string, path: string, body?: unknown) => call(method, path, BOT, body, { "x-discord-user": discordId(n) });

const player = (n: number, more = {}) => ({ discord: discordId(n), name: `P${n}`, ember_id: emberId(n), checked_in: false, ...more });
/** An event of organizer 1, or `more.organizers`. */
function event(id: string, state: Tournament["state"], more: Partial<Tournament> = {}): Tournament {
  const made = { id, title: id.toUpperCase(), games_to_win: 2, check_in: true, cap: null, starts_at: null, season: null, organizers: [discordId(1)], state, entrants: [], rounds: 0, sets: [], log: [], ...more } as Tournament;
  assert.ok(store.add(made));
  return made;
}
const set = (id: string, a: number, b: number, more = {}) => ({ id, round: 1, position: 0, entries: [emberId(a), emberId(b)], winner: null, ...more });

test("a player's next steps: their own match first, then check-in, a request, an invite, and what they signed up for", () => {
  event("run", "live", { rounds: 2, entrants: [player(2), player(3), player(4), player(5)], sets: [set("w1", 2, 3, { ember_match: `mch_${"a".repeat(26)}` }), { ...set("w2", 4, 5), position: 1 }] as never });
  event("soon", "check_in", { entrants: [player(2), player(3, { checked_in: true })] });
  event("duo", "sign_ups", { team: { size: 2, mode: "points" }, teams: [{ id: "red", name: "Red", captain: discordId(3), players: [discordId(3)] }] as never, requests: [{ team: "red", discord: discordId(2), at: NOW }], entrants: [player(3, { team: "red" }), player(2)] });
  event("hidden", "draft", { entrants: [player(2)] });
  store.putTeam({ id: "alpha", name: "Alpha", captain: discordId(4), created_at: NOW, members: [{ discord: discordId(4), name: "P4", role: "starter" }, { discord: discordId(2), name: "P2", role: "starter", invited: true }] } as never, true);

  const steps = nextSteps(store, store.all(), discordId(2));
  assert.deepEqual(steps.map((each) => [each.kind, each.id]), [["match", "run"], ["check_in", "soon"], ["team_request", "duo"], ["team_invite", "alpha"], ["signed_up", "duo"]]);
  assert.partialDeepStrictEqual(steps[0], { opponent: "P3", held: false, join: null });
  assert.partialDeepStrictEqual(steps[2], { team: "Red", captain: "P3" });
  // Another player gets nothing of player 2's, and a stranger nothing at all.
  assert.deepEqual(nextSteps(store, store.all(), discordId(3)).map((each) => [each.kind, each.id]), [["match", "run"], ["signed_up", "duo"], ["signed_up", "soon"]]);
  assert.deepEqual(nextSteps(store, store.all(), discordId(8)), []);
});

test("/me/teams gives a player their own teams only, and refuses someone signed out", async () => {
  assert.equal((await call("GET", "/me/teams")).status, 401);
  const role = async (n: number) => (await as(n, "GET", "/me/teams")).body.teams.map((each: { id: string; role: string }) => [each.id, each.role]);
  assert.deepEqual([await role(4), await role(2), await role(3)], [[["alpha", "captain"]], [["alpha", "invited"]], []]);
  event("over", "finished", { team: { size: 2, mode: "points" }, teams: [{ id: "red", name: "Red", captain: discordId(3), players: [discordId(3)] }, { id: "kept", name: "Kept", captain: discordId(3), players: [], kept: "kept" }] as never });
  const mine = (await as(3, "GET", "/me/teams")).body;
  assert.deepEqual([mine.keep, mine.open.map((each: { id: string }) => each.id)], [[{ tournament: "over", title: "OVER", team: "red", name: "Red" }], ["duo"]]);
  assert.deepEqual((await as(4, "GET", "/me/teams")).body.keep, [], "only its captain keeps a team");
});

test("/me/people names the people of what an organizer manages, and nobody else's", async () => {
  event("theirs", "draft", { organizers: [discordId(9), discordId(7)], entrants: [player(6)] });
  assert.equal((await call("GET", "/me/people")).status, 401);
  assert.equal((await as(4, "GET", "/me/people")).status, 403, "a player who does not organize");
  const people = async (token: string) => (await call("GET", "/me/people", token)).body.people.map((each: { discord: string; name: string; organizer: boolean }) => [Number(each.discord.slice(-2)), each.name, each.organizer]);
  assert.deepEqual(await people("org"), [[1, "Org", true], [2, "P2", false], [3, "P3", false], [4, "P4", false], [5, "P5", false]]);
  assert.deepEqual(await people("other"), [[9, "Other", true], [6, "P6", false], [7, null, true]]);
  // An organizer who plays nowhere has the name they signed in with; the site's other names stay out.
  admin.seen(discordId(7), "Seven");
  admin.seen(discordId(8), "Eight");
  assert.deepEqual(await people("other"), [[9, "Other", true], [6, "P6", false], [7, "Seven", true]]);
  assert.deepEqual((await people("org")).map(([n]: [number]) => n), [1, 2, 3, 4, 5]);
});

test("co-organizers: an event's organizers add and remove them before it is live and only add them after, never themselves; nobody else may", async () => {
  event("shared", "planned");
  const list = (organizers: number[], token: string) => call("PATCH", "/tournaments/shared", token, { organizers: organizers.map(discordId) });
  assert.equal((await list([1, 9], "other")).status, 403, "not theirs");
  assert.equal((await as(4, "PATCH", "/tournaments/shared", { organizers: [discordId(4)] })).status, 403);
  assert.equal((await list([9], "org")).status, 400, "they stay on it themselves");
  assert.equal((await list([1, 9], "org")).status, 200);
  assert.equal((await list([9], "other")).status, 200, "added, they run it, and may take the first one off");
  assert.equal((await list([1, 9], "org")).status, 403, "taken off, they no longer may");
  const running = (organizers: number[]) => call("PATCH", "/tournaments/run", "org", { organizers: organizers.map(discordId) });
  assert.equal((await running([1, 9])).status, 200, "a helper joins while it is live");
  assert.equal((await running([1])).status, 409, "nobody is taken off then");
});

test("leagues and series are found from every page's menu, and a season names its events and series but no draft", async () => {
  assert.equal((await call("POST", "/leagues", "org", { id: "lg", title: "The League" })).status, 201);
  assert.equal((await call("POST", "/leagues/lg/seasons", "org", { id: "s1", title: "Winter" })).status, 201);
  assert.equal((await call("POST", "/series", "org", { id: "fri", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00", league: "lg", template: {} })).status, 201);
  event("in", "planned", { season: "s1", starts_at: "2026-12-30T19:00:00.000Z" });
  event("secret", "draft", { season: "s1" });
  event("past", "finished", { season: "s1", starts_at: "2026-12-01T19:00:00.000Z" });
  const all = store.all();
  const league = store.league("lg")!;
  assert.deepEqual(leagueCards(store, all, NOW).map((each) => [each.id, each.season.id, each.season.state]), [["lg", "s1", "running"]]);
  assert.deepEqual(seriesCards(store, all).map((each) => [each.id, each.league]), [["fri", "The League"]]);
  const links = seasonLinks(store, all, league, league.seasons[0]!);
  assert.deepEqual([links.events.map((each) => each.id), links.series.map((each) => each.id)], [["in", "past"], ["fri"]]);
  // The finals event leads from the season's page, also when it is not one of the season's own; a draft does not.
  const finals = (id: string) => seasonLinks(store, store.all(), league, { ...league.seasons[0]!, finals: { tournament: id, qualify: 4 } }).finals?.id;
  event("grand", "planned");
  assert.deepEqual([links.finals, finals("grand"), finals("secret")], [null, "grand", undefined]);

  const index = await call("GET", "/l");
  assert.equal(index.status, 200);
  for (const link of ['href="/l/lg/s1"', 'href="/s/fri"', '<a href="/l" aria-current="page">Leagues</a>']) assert.ok(index.body.includes(link), link);
  for (const path of ["/", "/s/fri", "/l/lg/s1", "/t/in"]) assert.match((await call("GET", path)).body, /<a href="\/l"( aria-current="page")?>Leagues<\/a>/);
});

test("a captain who does not organize gets the desk for their team; its captain alone gets Manage team", async () => {
  const html = deskPage({ name: "Four", organizer: false, discord: discordId(4) });
  for (const part of ['<div id="desk">', 'id="become"', 'id="redeem"', '"organizer":false']) assert.ok(html.includes(part), part);
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
  assert.ok(html.includes('tab = new URLSearchParams(query).get("tab") ?? "run"'), "#<event>?tab=sets opens that tab; without one, Run");
  assert.match((await as(4, "GET", "/team/alpha")).body, /<a class="button" href="\/desk#team\/alpha">Manage team<\/a>/);
  assert.doesNotMatch((await as(2, "GET", "/team/alpha")).body, /Manage team/);
  assert.doesNotMatch((await call("GET", "/team/alpha")).body, /Manage team/);
  assert.equal((await as(4, "GET", "/teams/alpha/manage")).status, 200);
  assert.equal((await as(2, "GET", "/teams/alpha/manage")).status, 403, "a member is not its captain");
});
