// Both players of a set ready at their table: the site reads it from the
// bridge's match and keeps it on the set once per match, and the desk's
// script tells each such set once.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { matchReady, readyWatch } from "../src/both-ready.ts";
import { READY_DESK } from "../src/desk-ready.ts";
import { deskPage } from "../src/desk.ts";
import { guide as organizerGuide } from "../src/qa/organizer.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `50000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghijkl"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  st: { discord: discordId(9), operator: false, organizer: false, name: "Streamer" },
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
    return matches.has(id) ? matches.get(id)! : Promise.reject(new Error("no such match"));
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

/** The set as its organizer reads it. */
const setOf = async (id: string, set: string) => (await call("org", "GET", `/tournaments/${id}`))[1].sets.find((each: { id: string }) => each.id === set);
const underway = async (id: string, set: string, match: string) => assert.equal((await call("connector", "POST", `/tournaments/${id}/ember/sets/${set}/underway`, { ember_match: match }))[0], 204);

/** A live single elimination bracket of players 2 to 5: r1-1 and r1-2 are open. */
async function event(title: string): Promise<string> {
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2 });
  const id = made.id as string;
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${id}/state`, { action });
  for (const n of [2, 3, 4, 5]) assert.equal((await call(`p${n}`, "POST", `/tournaments/${id}/entrants`, {}))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);
  return id;
}

test("the bridge's match says whether both are ready now and whether a game has started", () => {
  assert.deepEqual(matchReady({}), { both: false, started: false });
  assert.equal(matchReady({ ready: [emberId(2)], attempts: [] }).both, false);
  assert.equal(matchReady({ ready: [emberId(2), emberId(2)] }).both, false);
  assert.equal(matchReady({ ready: [emberId(2), emberId(3)] }).both, true);
  // A game the players' own games agreed to start; one an organizer entered is not.
  assert.equal(matchReady({ ready: [], attempts: [{ source: "player_agreement", state: "permitted" }] }).started, true);
  assert.equal(matchReady({ ready: [], attempts: [{ source: "organizer", state: "accepted" }] }).started, false);
});

test("a set keeps the moment both its players were ready once per match, and whether they are ready now", async () => {
  const id = await event("Ready cup");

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

  const both = { ready: [emberId(2), emberId(3)], attempts: [] };
  matches.set("emt_one", both);
  await check();
  const first = (await setOf(id, "r1-1")).both_ready;
  assert.deepEqual({ ...first, at: "" }, { ember_match: "emt_one", at: "", now: true });
  assert.equal((await setOf(id, "r1-2")).both_ready, undefined);

  // No game has started, so the match is read again: the moment stays, and the mark follows the players.
  asked = [];
  await check();
  assert.deepEqual(asked.sort(), ["emt_one", "emt_two"]);
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first);
  // One takes Ready back, or leaves: no longer ready now, and still told only once.
  matches.set("emt_one", { ready: [emberId(3)], attempts: [] });
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, { ember_match: "emt_one", at: first.at });
  matches.set("emt_one", both);
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first, "ready again is the same moment");
  // A read the bridge fails leaves the set as it was.
  matches.delete("emt_one");
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first);
  // So does an answer that is no match at all, and the other sets of that read are still taken.
  matches.set("emt_one", null as unknown as object);
  matches.set("emt_two", both);
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, first);
  assert.equal((await setOf(id, "r1-2")).both_ready.now, true);
  matches.delete("emt_two");
  await check();
  // Their games agreed to start one: nobody waits at the table, and the match is not read again.
  matches.set("emt_one", { ready: [emberId(2), emberId(3)], attempts: [{ source: "player_agreement", state: "permitted" }] });
  await check();
  assert.deepEqual((await setOf(id, "r1-1")).both_ready, { ember_match: "emt_one", at: first.at, started: true });
  asked = [];
  await check();
  assert.deepEqual(asked, ["emt_two"]);

  // A new match for the set (a new attempt) is told again, once both are ready in it.
  await underway(id, "r1-1", "emt_three");
  matches.set("emt_three", { ready: [], attempts: [] });
  await check();
  assert.equal((await setOf(id, "r1-1")).both_ready.ember_match, "emt_one", "the older match's moment is not the new one's");
  // A game that started between two reads is still the moment both were ready.
  matches.set("emt_three", { ready: [], attempts: [{ source: "player_agreement", state: "permitted" }] });
  await check();
  const second = (await setOf(id, "r1-1")).both_ready;
  assert.deepEqual({ ...second, at: "" }, { ember_match: "emt_three", at: "", started: true });
  assert.notEqual(second.at, first.at);

  // A decided set is left alone.
  const kept = (await setOf(id, "r1-2")).both_ready;
  matches.set("emt_two", { ready: [emberId(4), emberId(5)], attempts: [{ source: "player_agreement", state: "permitted" }] });
  const [a, b] = (await setOf(id, "r1-2")).entries;
  assert.equal((await call("org", "POST", `/tournaments/${id}/sets/r1-2/result`, { winner: a, scores: { [a]: 2, [b]: 0 } }))[0], 200);
  asked = [];
  await check();
  assert.deepEqual(asked, []);
  assert.deepEqual((await setOf(id, "r1-2")).both_ready, kept);
});

test("only the tournament's staff read a set's Ready, a streamer for their own table's sets", async () => {
  asked = [];
  const id = await event("Staff cup");
  await underway(id, "r1-1", "emt_staff-one");
  await underway(id, "r1-2", "emt_staff-two");
  for (const match of ["emt_staff-one", "emt_staff-two"]) matches.set(match, { ready: [emberId(2), emberId(3)], attempts: [] });
  await check();
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordId(9), by_id: true, name: "Streamer" } }))[0], 200);
  /** Which of the two sets carry their Ready in the tournament as `token` reads it, on its own route and in the hub. */
  const reads = async (token: string | null) => {
    const marked = (t: { sets: { id: string; both_ready?: object }[] }) => t.sets.filter((set) => set.both_ready).map((set) => set.id);
    const [, own] = await call(token, "GET", `/tournaments/${id}`);
    const [status, hub] = token ? await call(token, "GET", `/tournaments/${id}/hub`) : [401, null];
    return { own: marked(own), hub: status === 200 ? marked(hub.tournament) : null };
  };
  assert.deepEqual(await reads("org"), { own: ["r1-1", "r1-2"], hub: ["r1-1", "r1-2"] });
  // Signed out, and a player of the set itself: the bracket without it.
  assert.deepEqual(await reads(null), { own: [], hub: null });
  assert.deepEqual(await reads("p2"), { own: [], hub: [] });
  // A table's streamer: nothing until a set is on their table, then that set's only.
  assert.deepEqual(await reads("st"), { own: [], hub: [] });
  assert.equal((await call("st", "PUT", `/tournaments/${id}/streams/1`, { set: "r1-2" }))[0], 200);
  assert.deepEqual(await reads("st"), { own: ["r1-2"], hub: ["r1-2"] });
  assert.equal((await call("st", "POST", `/tournaments/${id}/streams/1/items`, { item: "r1-1" }))[0] < 300, true);
  assert.deepEqual(await reads("st"), { own: ["r1-1", "r1-2"], hub: ["r1-1", "r1-2"] });
});

test("the desk's read adds notices, skips an answer for another tournament and stops when the event ends", async () => {
  const at = "2026-12-08T20:00:00.000Z";
  const set = (id: string, ready: boolean) => ({ id, round_label: id, status: "open", entries: ["a", "b"], ember_match: "emt_" + id, ...(ready ? { both_ready: { ember_match: "emt_" + id, at, now: true } } : {}) });
  const cup = (id: string, state: string, ...ready: boolean[]) => ({ id, state, entrants: [{ ember_id: "a", name: "Ann" }, { ember_id: "b", name: "Bob" }], sets: ready.map((each, i) => set(`r1-${i + 1}`, each)) });
  const page: { banner: { innerHTML: string } | null; hash: string; answer: object; cleared: number; during: () => void } = { banner: null, hash: "#one", answer: {}, cleared: 0, during: () => {} };
  const $ = (id: string) =>
    id === "ready-said" ? page.banner && { ...page.banner, set innerHTML(html: string) { page.banner!.innerHTML = html; }, get innerHTML() { return page.banner!.innerHTML; }, remove: () => { page.banner = null; } }
    : id === "desk" ? { insertAdjacentHTML: () => { page.banner = { innerHTML: "" }; } }
    : id === "ready-hide" ? {} : null;
  const desk = new Function("$", "T", "esc", "location", "fetch", "setInterval", "clearInterval", `${READY_DESK}\nreturn { readyWatch, readyTick };`)(
    $, (id: string) => id, (text: string) => text, { get hash() { return page.hash; } },
    async () => { page.during(); return { ok: true, json: async () => page.answer }; },
    () => 7, (timer: unknown) => { if (timer === 7) page.cleared++; },
  ) as { readyWatch: (t: object) => void; readyTick: (t: object) => Promise<void> };
  const one = cup("one", "live", false, false);
  desk.readyWatch(one);
  page.answer = cup("one", "live", true, false);
  await desk.readyTick(one);
  assert.match(page.banner!.innerHTML, /r1-1: Ann and Bob are both ready\./);
  // A second notice joins the first, which was not hidden.
  page.answer = cup("one", "live", true, true);
  await desk.readyTick(one);
  assert.match(page.banner!.innerHTML, /r1-1: Ann.*r1-2: Ann/);
  // The desk opens another tournament while the first one's read is under way: that answer is dropped.
  const two = cup("two", "live", false, false, false);
  page.answer = cup("one", "live", true, true, true);
  page.during = () => { page.hash = "#two"; desk.readyWatch(two); };
  await desk.readyTick(one);
  page.during = () => {};
  assert.equal(page.banner, null, "the other tournament's notice is not shown here");
  page.answer = cup("two", "live", false, false, true);
  await desk.readyTick(two);
  assert.match(page.banner!.innerHTML, /^(?!.*r1-1).*r1-3: Ann/, "its own sets are still told, without the other's");
  // The tournament ended: the timer stops.
  const before = page.cleared;
  page.answer = cup("two", "finished", false, false, true);
  await desk.readyTick(two);
  assert.equal(page.cleared, before + 1);
});

test("the organizer's guide names the desk tab the tag is under", () => {
  const step = organizerGuide.tests.find((each) => each.title === "Both players ready")!;
  const [, tab] = /row under \*\*([^*]+)\*\*/.exec(step.pass)!;
  assert.ok(deskPage({ name: "Organizer", organizer: true, discord: discordId(1) }).includes(`["sets", "${tab}"]`), `the desk has no tab "${tab}" for its sets`);
});

test("the desk tags a set while both are ready and tells each one once per match", () => {
  const desk = new Function(`${READY_DESK}\nreturn { bothReady, readyTag, readyNews };`)() as {
    bothReady: (set: object) => boolean;
    readyTag: (set: object) => string;
    readyNews: (t: object, seen: Set<string>) => { set: string; text: string }[];
  };
  const at = "2026-12-08T20:00:00.000Z";
  const set = (match: string, ready: object | null, status = "open") => ({ id: "r1-0", round_label: "Winners round 1", status, entries: ["a", "b"], ember_match: match, ...(ready ? { both_ready: { at, ...ready } } : {}) });
  const t = (...sets: object[]) => ({ entrants: [{ ember_id: "a", name: "Ann" }, { ember_id: "b", name: "Bob" }], sets });
  const now = { ember_match: "emt_one", now: true };
  assert.equal(desk.readyTag(set("emt_one", null)), "");
  assert.equal(desk.readyTag(set("emt_two", now)), "", "an older match's Ready is not this one's");
  assert.equal(desk.readyTag(set("emt_one", now, "decided")), "");
  assert.match(desk.readyTag(set("emt_one", now)), />Both ready</);
  // Ready once, but not now (one took it back, or a game started): no tag.
  assert.equal(desk.readyTag(set("emt_one", { ember_match: "emt_one" })), "");
  assert.equal(desk.readyTag(set("emt_one", { ember_match: "emt_one", started: true })), "");

  const seen = new Set<string>();
  assert.deepEqual(desk.readyNews(t(set("emt_one", null)), seen), []);
  assert.deepEqual(desk.readyNews(t(set("emt_one", now)), seen), [{ set: "r1-0", text: "Winners round 1: Ann and Bob are both ready." }]);
  assert.deepEqual(desk.readyNews(t(set("emt_one", { ember_match: "emt_one" })), seen), []);
  assert.deepEqual(desk.readyNews(t(set("emt_one", now)), seen), [], "a set is told once, also when ready again");
  // A set whose game started between two reads was never tagged, and is still told.
  assert.equal(desk.readyNews(t(set("emt_two", { ember_match: "emt_two", started: true })), seen).length, 1, "a new match is told again");

  // The organizers' desk page carries the script and tags its set rows.
  const page = deskPage({ name: "Organizer", organizer: true, discord: discordId(1) });
  assert.ok(page.includes("function readyWatch(t)") && page.includes("readyTag(s)") && page.includes("readyWatch(t);"));
});
