// Teams formed in a team event, over HTTP: starting one, asking a player,
// accepting, roles, the default order, leaving, and what the organizers
// see of players in no team.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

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
  dir = mkdtempSync(join(tmpdir(), "bracket-event-teams-"));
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

test("a player starts a team in the event, asks another, who accepts; the captain sets roles and the order", async () => {
  assert.equal((await org("POST", "/tournaments", { id: "duo", title: "Duos", team: { size: 2, mode: "points" } })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await org("PUT", "/tournaments/duo/state", { action });
  for (const n of [2, 3, 4, 5]) assert.equal((await as(n, "POST", "/tournaments/duo/entrants", {})).status, 201, "players sign up on their own");
  assert.equal((await as(9, "POST", "/tournaments/duo/teams", { name: "Nine" })).status, 422, "only a signed-up player starts a team");
  const red = await as(2, "POST", "/tournaments/duo/teams", { name: "Red", tag: "RED" });
  assert.deepEqual([red.status, red.body.id, red.body.captain], [201, "red", discordId(2)]);

  let mine = (await as(2, "GET", "/tournaments/duo/my-team")).body;
  assert.deepEqual([mine.captain, mine.team.members.map((each: { discord: string }) => each.discord), mine.free.map((each: { discord: string }) => each.discord)], [true, [discordId(2)], [3, 4, 5].map(discordId)]);
  assert.deepEqual((await as(3, "GET", "/tournaments/duo/my-team")).body.free, [], "only captains and organizers see who is free");
  assert.equal((await as(3, "POST", "/tournaments/duo/teams/red/requests", { discord: discordId(4) })).status, 403, "only the captain asks");
  assert.equal((await as(2, "POST", "/tournaments/duo/teams/red/requests", { discord: discordId(3) })).status, 200);
  const feed = (await call("GET", "/tournaments/duo/feed")).body.items.at(-1);
  assert.deepEqual([feed.text, feed.mentions], [`[RED] Red asks ${discordId(3)} to join their team. Accept or decline on the tournament's page.`, [discordId(3)]]);
  assert.deepEqual((await as(3, "GET", "/tournaments/duo/my-team")).body.asked.map((each: { team: string; tag: string }) => [each.team, each.tag]), [["red", "RED"]]);
  assert.equal((await as(4, "POST", "/tournaments/duo/teams/red/accept")).status, 409, "not asked");
  mine = (await as(3, "POST", "/tournaments/duo/teams/red/accept")).body;
  assert.deepEqual(mine.team.members.map((each: { discord: string }) => each.discord), [discordId(2), discordId(3)]);

  assert.equal((await as(2, "PUT", `/tournaments/duo/teams/red/members/${discordId(4)}`, {})).status, 403, "a captain asks; only organizers place");
  assert.equal((await org("PUT", `/tournaments/duo/teams/red/members/${discordId(4)}`, { role: "sub" })).status, 200);
  assert.equal((await as(2, "PUT", `/tournaments/duo/teams/red/members/${discordId(3)}`, { role: "bench" })).status, 400);
  assert.equal((await as(2, "PUT", "/tournaments/duo/teams/red/order", { order: [3, 2, 4].map(discordId) })).status, 200);
  mine = (await as(2, "GET", "/tournaments/duo/my-team")).body;
  assert.deepEqual(mine.team.members.map((each: { discord: string; sub: boolean }) => [each.discord, each.sub]), [[discordId(3), false], [discordId(2), false], [discordId(4), true]]);

  assert.equal((await as(5, "DELETE", `/tournaments/duo/teams/red/members/${discordId(3)}`)).status, 403, "not their team");
  assert.equal((await as(4, "DELETE", `/tournaments/duo/teams/red/members/${discordId(4)}`)).status, 200, "a player leaves on their own");
  const attention = (await org("GET", "/tournaments/duo/attention")).body;
  assert.equal(attention.no_team.length, 2, "Four and Five are in no team");
  const page = (await call("GET", "/t/duo")).body as string;
  assert.match(page, /In no team yet: /);
  assert.doesNotMatch(page, /enters it from the desk/, "players sign up as in a 1v1 event");
  // The desk shows the players in no team among what needs the organizers, and calls the tab Teams.
  const { deskPage } = await import("../src/desk.ts");
  const desk = deskPage({ name: "Org", organizer: true, discord: discordId(1) });
  assert.match(desk, /a\.no_team\.length/);
  assert.match(desk, /<button class="danger" data-team-out=[^\n]*>Remove<\/button>/);
  assert.match(desk, /t\.team \? "Teams \("/);
});

test("the captain keeps the team after the event; entered in the next, a member who never signed up accepts and is in", async () => {
  // A finished 2v2 with Red: captain Two, with Three.
  const at = "2026-11-30T20:00:00.000Z";
  store.add({ id: "old", title: "Old Duos", games_to_win: 2, check_in: false, cap: null, starts_at: at, season: null, organizers: [discordId(1)], state: "finished", rounds: 0, sets: [], log: [], team: { size: 2, mode: "points" },
    entrants: [2, 3].map((n) => ({ discord: discordId(n), name: `P${n}`, ember_id: emberId(n), checked_in: false, team: "red" })), teams: [{ id: "red", name: "Red", tag: "RED", captain: discordId(2), players: [discordId(2), discordId(3)] }] });
  assert.equal((await as(3, "POST", "/tournaments/old/teams/red/keep")).status, 403, "the captain's");
  assert.equal((await as(2, "POST", "/tournaments/duo/teams/red/keep")).status, 409, "only once the event is over");
  const kept = await as(2, "POST", "/tournaments/old/teams/red/keep");
  assert.equal(kept.status, 201);
  const id = kept.body.id as string;
  assert.equal((await as(2, "POST", "/tournaments/old/teams/red/keep")).status, 409, "once");
  assert.deepEqual((await call("GET", `/teams/${id}`)).body.members.map((each: { name: string }) => each.name), ["P2", "P3"]);

  assert.equal((await org("POST", "/tournaments", { id: "next", title: "Next Duos", team: { size: 2, mode: "points" } })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await org("PUT", "/tournaments/next/state", { action });
  assert.equal((await as(2, "POST", "/tournaments/next/teams", { team: id })).status, 201);
  assert.deepEqual((await as(3, "GET", "/tournaments/next/my-team")).body.asked.map((each: { team: string }) => each.team), [id], "asked before signing up");
  const mine = (await as(3, "POST", `/tournaments/next/teams/${id}/accept`)).body;
  assert.deepEqual(mine.team.members.map((each: { discord: string; linked: boolean }) => [each.discord, each.linked]), [[discordId(2), true], [discordId(3), true]]);
});
