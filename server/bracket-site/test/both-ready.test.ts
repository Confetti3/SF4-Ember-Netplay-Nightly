// Both players of a set ready at their table: the site reads it from the
// bridge's match and keeps it on the set once per match, and the desk's
// script tells each such set once.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bothReady, readyWatch } from "../src/both-ready.ts";
import { READY_DESK } from "../src/desk-ready.ts";
import { deskPage } from "../src/desk.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `50000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghijkl"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
/** What the bridge says of each match, by its ID; a match it does not have fails. */
const matches = new Map<string, object>();
let asked: string[] = [];
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 5).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch(id: string) {
    asked.push(id);
    return matches.get(id) ?? Promise.reject(new Error("no such match"));
  },
  holdStart: async () => ({}),
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;
let clock = 0;
const check = () => readyWatch(store, bridge as never, () => new Date(Date.UTC(2026, 11, 8, 20, 0, clock++)).toISOString())();

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-both-ready-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], bridge: bridge as never });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(token: string | null, method: string, path: string, body?: object): Promise<[number, any]> {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null];
}

const setOf = async (id: string, set: string) => (await call(null, "GET", `/tournaments/${id}`))[1].sets.find((each: { id: string }) => each.id === set);
const underway = async (id: string, set: string, match: string) => assert.equal((await call("connector", "POST", `/tournaments/${id}/ember/sets/${set}/underway`, { ember_match: match }))[0], 204);

test("the bridge's match says both are ready when it names both, or their games agreed to start one", () => {
  assert.equal(bothReady({}), false);
  assert.equal(bothReady({ ready: [emberId(2)], attempts: [] }), false);
  assert.equal(bothReady({ ready: [emberId(2), emberId(2)] }), false);
  assert.equal(bothReady({ ready: [emberId(2), emberId(3)] }), true);
  // A game the players' own games agreed to start took both ready; one an organizer entered did not.
  assert.equal(bothReady({ ready: [], attempts: [{ source: "player_agreement", state: "permitted" }] }), true);
  assert.equal(bothReady({ ready: [], attempts: [{ source: "organizer", state: "accepted" }] }), false);
});

test("a set keeps the moment both its players were ready, once per match", async () => {
  const [, made] = await call("org", "POST", "/tournaments", { title: "Ready cup", games_to_win: 2 });
  const id = made.id as string;
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${id}/state`, { action });
  for (const n of [2, 3, 4, 5]) assert.equal((await call(`p${n}`, "POST", `/tournaments/${id}/entrants`, {}))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);

  // A set without a match is not asked about.
  await check();
  assert.deepEqual(asked, []);

  await underway(id, "r1-1", "emt_one");
  await underway(id, "r1-2", "emt_two");
  // One player ready, and a match the bridge fails to read: neither is told.
  matches.set("emt_one", { ready: [emberId(2)], attempts: [] });
  await check();
  assert.deepEqual(asked.sort(), ["emt_one", "emt_two"]);
  assert.equal((await setOf(id, "r1-1")).both_ready, undefined);
  assert.equal((await setOf(id, "r1-2")).both_ready, undefined);

  matches.set("emt_one", { ready: [emberId(2), emberId(3)], attempts: [] });
  await check();
  const first = (await setOf(id, "r1-1")).both_ready;
  assert.equal(first.ember_match, "emt_one");
  assert.equal((await setOf(id, "r1-2")).both_ready, undefined);

  // Told once: the set's match is not read again, and the moment stays.
  asked = [];
  await check();
  assert.deepEqual(asked, ["emt_two"]);
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first);

  // A new match for the set (a new attempt) is told again, once both are ready in it.
  await underway(id, "r1-1", "emt_three");
  matches.set("emt_three", { ready: [], attempts: [] });
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first, "the older match's moment is not the new one's");
  matches.set("emt_three", { ready: [], attempts: [{ source: "player_agreement", state: "permitted" }] });
  await check();
  const second = (await setOf(id, "r1-1")).both_ready;
  assert.equal(second.ember_match, "emt_three");
  assert.notEqual(second.at, first.at);

  // A decided set is left alone.
  matches.set("emt_two", { ready: [emberId(4), emberId(5)], attempts: [] });
  const [a, b] = (await setOf(id, "r1-2")).entries;
  assert.equal((await call("org", "POST", `/tournaments/${id}/sets/r1-2/result`, { winner: a, scores: { [a]: 2, [b]: 0 } }))[0], 200);
  await check();
  assert.equal((await setOf(id, "r1-2")).both_ready, undefined);
});

test("the desk tags a ready set and tells each one once per match", () => {
  const desk = new Function(`${READY_DESK}\nreturn { bothReady, readyTag, readyNews };`)() as {
    bothReady: (set: object) => boolean;
    readyTag: (set: object) => string;
    readyNews: (t: object, seen: Set<string>) => { set: string; text: string }[];
  };
  const set = (match: string, ready: string | null, status = "open") => ({ id: "r1-0", round_label: "Winners round 1", status, entries: ["a", "b"], ember_match: match, ...(ready ? { both_ready: { ember_match: ready, at: "2026-12-08T20:00:00.000Z" } } : {}) });
  const t = (...sets: object[]) => ({ entrants: [{ ember_id: "a", name: "Ann" }, { ember_id: "b", name: "Bob" }], sets });
  assert.equal(desk.readyTag(set("emt_one", null)), "");
  assert.equal(desk.readyTag(set("emt_two", "emt_one")), "", "an older match's Ready is not this one's");
  assert.equal(desk.readyTag(set("emt_one", "emt_one", "decided")), "");
  assert.match(desk.readyTag(set("emt_one", "emt_one")), />Both ready</);

  const seen = new Set<string>();
  assert.deepEqual(desk.readyNews(t(set("emt_one", null)), seen), []);
  assert.deepEqual(desk.readyNews(t(set("emt_one", "emt_one")), seen), [{ set: "r1-0", text: "Winners round 1: Ann and Bob are both ready." }]);
  assert.deepEqual(desk.readyNews(t(set("emt_one", "emt_one")), seen), [], "a set is told once");
  assert.equal(desk.readyNews(t(set("emt_two", "emt_two")), seen).length, 1, "a new match is told again");

  // The organizers' desk page carries the script and tags its set rows.
  const page = deskPage({ name: "Organizer", organizer: true, discord: discordId(1) });
  assert.ok(page.includes("function readyWatch(t)") && page.includes("readyTag(s)") && page.includes("readyWatch(t);"));
});
