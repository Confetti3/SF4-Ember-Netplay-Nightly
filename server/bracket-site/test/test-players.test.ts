// Test players (staging, BRACKET_SITE_TEST_PLAYERS): with the switch off a
// player without an Ember link is left out at the start; with it on they
// play under a stand-in ID, tagged, their sets kept from the connector and
// reported by hand.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { FIGHTERS } from "../src/fighters.ts";
import { RENDER } from "../src/overlay-render.ts";
import { textFor } from "../src/overlay-text.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BOT = "bot-token";
const discordId = (n: number) => `30000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = { org: { discord: discordId(1), operator: false, organizer: true, name: "Org" } };
/** Discord accounts 01 to 04 are connected in Ember; 05 to 08 are not. */
const looked: string[] = [];
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n <= 4).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch(id: string) {
    looked.push(id);
    return {};
  },
  async recordGame() {
    return {};
  },
  async voidGame() {
    return {};
  },
};

const cleanups: (() => void)[] = [];
after(() => {
  for (const each of cleanups) each();
});

async function site(testPlayers: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "bracket-test-players-"));
  const store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, ...(testPlayers ? { testPlayers } : {}) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(() => {
    server.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
  };
  return {
    call,
    org: (method: string, path: string, body?: unknown) => call(method, path, "org", body),
    as: (n: number, method: string, path: string, body?: unknown) => call(method, path, BOT, body, { "x-discord-user": discordId(n) }),
  };
}

/** A tournament with players `who` signed up, ready to start. */
async function signedUp(s: Awaited<ReturnType<typeof site>>, id: string, who: number[], team?: { size: number; mode: string }) {
  assert.equal((await s.org("POST", "/tournaments", { id, title: id, ...(team ? { team } : {}) })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await s.org("PUT", `/tournaments/${id}/state`, { action });
  for (const n of who) assert.equal((await s.as(n, "POST", `/tournaments/${id}/entrants`, {})).status, 201);
}

test("off: a player without an Ember link is left out at the start, as before", async () => {
  const s = await site(false);
  await signedUp(s, "cup", [2, 3, 5]);
  assert.equal((await s.org("GET", "/tournaments/cup/attention")).body.test_players, undefined);
  const started = (await s.org("PUT", "/tournaments/cup/state", { action: "start" })).body;
  assert.deepEqual([started.entrants.map((each: { discord: string }) => each.discord), started.test_players], [[discordId(2), discordId(3)], undefined]);
});

test("on: unlinked players play as test players, tagged, their sets kept from the connector and reported by hand", async () => {
  const s = await site(true);
  await signedUp(s, "cup", [2, 3, 4, 5]);
  const attention = (await s.org("GET", "/tournaments/cup/attention")).body;
  assert.deepEqual([attention.unlinked.length, attention.test_players], [1, true], "Needs you lists them, as joining as test players");
  assert.match((await s.call("GET", "/t/cup")).body, /Joins as a test player at the start/);

  const t = (await s.org("PUT", "/tournaments/cup/state", { action: "start" })).body;
  assert.deepEqual(
    t.entrants.map((each: { discord: string; ember_id: string; test?: boolean }) => [each.discord, each.ember_id, !!each.test]),
    [
      [discordId(2), emberId(2), false],
      [discordId(3), emberId(3), false],
      [discordId(4), emberId(4), false],
      [discordId(5), `test:${discordId(5)}`, true],
    ],
  );
  assert.match((await s.call("GET", "/tournaments/cup/feed")).body.items.at(-1).text, /^Playing as test players, their sets reported by hand: \S+\.$/);
  assert.match((await s.call("GET", "/t/cup")).body, /Test player/);

  // Round 1 seeds 1 v 4 and 2 v 3: a mixed set and one of two linked players.
  const round1 = t.sets.filter((set: { status: string }) => set.status === "open");
  const linked = round1.find((set: { entries: string[] }) => set.entries.every((each) => each.startsWith("emb1_")));
  const mixed = round1.find((set: { entries: string[] }) => set.entries.some((each) => each.startsWith("test:")) && set.entries.some((each) => each.startsWith("emb1_")));
  assert.ok(linked && mixed, "a linked set and a mixed one");
  const connector = (method: string, path: string, body?: unknown) => s.call(method, path, "connector", body, { "idempotency-key": "k1" });
  // Later sets wait for their players; one a test player reaches is kept from it then too.
  assert.deepEqual((await connector("GET", "/tournaments/cup/ember/sets?state=open")).body.sets.map((set: { id: string }) => set.id), [linked.id], "the connector never gets a test player's set");
  assert.ok(!(await connector("GET", "/tournaments/cup/ember/sets")).body.sets.some((set: { id: string }) => set.id === mixed.id));
  assert.equal((await connector("GET", `/tournaments/cup/ember/sets/${mixed.id}`)).body.set, null);
  assert.equal((await connector("POST", `/tournaments/cup/ember/sets/${mixed.id}/underway`, {})).status, 404);
  assert.equal((await connector("POST", `/tournaments/cup/ember/sets/${mixed.id}/report`, { winner: mixed.entries[0], scores: [{ entry: mixed.entries[0], games: 2 }, { entry: mixed.entries[1], games: 0 }] })).status, 404);

  // The overlay tags the test player and shows no stand-in ID.
  const shown = (await s.call("GET", `/tournaments/cup/overlay?set=${mixed.id}`)).body;
  assert.deepEqual(shown.set.players.map((each: { test?: boolean }) => !!each.test), mixed.entries.map((each: string) => each.startsWith("test:")));
  assert.doesNotMatch(JSON.stringify(shown), /test:/, "no stand-in ID in the overlay JSON");
  const render = (new Function("FIGHTERS", `${RENDER}\nreturn render;`)(FIGHTERS)) as (kind: string, data: unknown, labels: unknown) => string;
  for (const kind of ["scoreboard", "bracket"]) assert.equal((render(kind, shown, textFor("en")).match(/class="tp">Test</g) ?? []).length, 1, `${kind} tags the test player once`);
  assert.deepEqual(looked, [], "nothing of theirs is asked of the bridge");

  // The organizer reports the mixed set by hand; the test player can win it.
  const testPlayer = mixed.entries.find((each: string) => each.startsWith("test:"));
  const other = mixed.entries.find((each: string) => each !== testPlayer);
  const reported = await s.org("POST", `/tournaments/cup/sets/${mixed.id}/result`, { winner: testPlayer, scores: { [testPlayer]: 2, [other]: 1 } });
  assert.equal(reported.status, 200);
  assert.equal(reported.body.sets.find((set: { id: string }) => set.id === mixed.id).winner, testPlayer);

  // The final, a test player against a linked one, is theirs too; they place like anyone else.
  const [a1, b1] = linked.entries;
  assert.equal((await s.org("POST", `/tournaments/cup/sets/${linked.id}/result`, { winner: a1, scores: { [a1]: 2, [b1]: 0 } })).status, 200);
  const final = (await s.org("GET", "/tournaments/cup")).body.sets.find((set: { status: string }) => set.status === "open");
  assert.ok(final.entries.includes(testPlayer));
  assert.deepEqual((await connector("GET", "/tournaments/cup/ember/sets")).body.sets.filter((set: { status: string }) => set.status === "open"), []);
  const done = await s.org("POST", `/tournaments/cup/sets/${final.id}/result`, { winner: testPlayer, scores: { [testPlayer]: 2, [a1]: 0 } });
  assert.equal(done.body.state, "finished");
  const stats = (await s.call("GET", "/tournaments/cup/stats")).body;
  assert.deepEqual(stats.players.filter((each: { place: number | null }) => each.place === 1).map((each: { discord: string }) => each.discord), [discordId(5)]);
});

test("on: test players play in teams", async () => {
  const s = await site(true);
  await signedUp(s, "duo", [2, 5, 3, 6], { size: 2, mode: "points" });
  assert.equal((await s.as(2, "POST", "/tournaments/duo/teams", { name: "Red" })).status, 201);
  assert.equal((await s.as(3, "POST", "/tournaments/duo/teams", { name: "Blue" })).status, 201);
  for (const [team, n] of [["red", 5], ["blue", 6]] as const) assert.equal((await s.org("PUT", `/tournaments/duo/teams/${team}/members/${discordId(n)}`, { role: "player" })).status, 200);
  const t = (await s.org("PUT", "/tournaments/duo/state", { action: "start" })).body;
  assert.deepEqual([t.teams.map((each: { id: string }) => each.id).sort(), t.entrants.filter((each: { test?: boolean }) => each.test).length], [["blue", "red"], 2]);
});
