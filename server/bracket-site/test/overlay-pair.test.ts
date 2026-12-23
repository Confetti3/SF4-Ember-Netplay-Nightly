// Pairing an OBS on another PC (overlay-pair.ts): the dock asks for a code,
// an organizer of the event pairs it to a table, the poll hands the OBS its
// own key until the code lapses; a code lapses after 10 minutes and pairs
// once; the key shows its table of the organizer's event and stops when
// removed.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { after, before, test } from "node:test";

import { overlayOptions } from "../src/overlay-page.ts";
import { ASKS_PER_ADDRESS, codeOf, MISSES_PER_MINUTE, PAIR_MS, tableOf } from "../src/overlay-pair.ts";
import { pairPage } from "../src/overlay-pair-page.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BOT = "bot-token";
const discordId = (n: number) => `70000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  a: { discord: discordId(1), operator: false, organizer: true, name: "Org A" },
  b: { discord: discordId(2), operator: false, organizer: true, name: "Org B" },
  p: { discord: discordId(3), operator: false, organizer: false, name: "Player" },
};
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch() {
    return {};
  },
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;
let clock = Date.parse("2026-12-22T12:00:00.000Z");

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-pair-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, now: () => new Date((clock += 1000)) });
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
  const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}

async function liveEvent(token: string, id: string) {
  assert.equal((await call("POST", "/tournaments", token, { id, title: id.toUpperCase() })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await call("PUT", `/tournaments/${id}/state`, token, { action });
  for (const n of [4, 5]) assert.equal((await call("POST", `/tournaments/${id}/entrants`, BOT, {}, { "x-discord-user": discordId(n) })).status, 201);
  assert.equal((await call("PUT", `/tournaments/${id}/state`, token, { action: "start" })).status, 200);
}
/**
 * Runs a page's inline scripts in order in one shared scope, as a browser does, with stub page objects.
 * Each script's error is kept, as a browser logs it and goes on with the next.
 */
async function runPage(html: string) {
  const elements = new Map<string, any>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, { id, innerHTML: "", textContent: "", value: "", checked: false, style: {}, classList: { toggle() {}, add() {}, remove() {} }, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, appendChild() {} });
    return elements.get(id);
  };
  const fetched: string[] = [];
  const answer = { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ idle: true, sources: [] }), text: async () => "{}" };
  const errors: string[] = [];
  const stub = () => 0;
  const context = vm.createContext({
    document: { getElementById: element, querySelector: () => null, querySelectorAll: () => [], documentElement: element("html"), body: element("body"), createElement: () => element(`new${elements.size}`), addEventListener() {}, hidden: false },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { permissions: { query: async () => ({ state: "denied" }) } },
    location: { origin: base, search: "", host: "", replace() {} },
    fetch: async (url: string) => { fetched.push(String(url)); return answer; },
    setTimeout: stub, setInterval: stub, clearTimeout: stub, clearInterval: stub, requestAnimationFrame: stub, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    innerWidth: 1920, innerHeight: 1080, console,
  });
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    try { vm.runInContext(script!, context); } catch (error) { errors.push(String(error)); }
  }
  await new Promise((resolve) => setImmediate(resolve));
  return { element, fetched, errors };
}
const ask = async () => (await call("POST", "/overlay/pair")).body as { code: string; token: string; expires_at: string };

test("a code is read as typed: dash, spaces and case do not matter, look-alike letters are no code", () => {
  assert.equal(codeOf("k7q-4md"), "K7Q4MD");
  assert.equal(codeOf(" K7Q 4MD "), "K7Q4MD");
  assert.equal(codeOf("K7Q-4M0"), null, "no 0");
  assert.equal(codeOf("K7Q4M"), null);
  assert.equal(codeOf(42), null);
});

test("a stream table is a whole number 1 to 4, 1 when left out", () => {
  assert.deepEqual([tableOf(undefined), tableOf(null), tableOf(1), tableOf(4)], [1, 1, 1, 4]);
  for (const bad of [0, 5, 2.5, "2", true]) assert.equal(tableOf(bad), null, String(bad));
});

test("the pairing page escapes what the site answers", async () => {
  const script = pairPage(overlayOptions("dock", new URLSearchParams())).match(/<script>([\s\S]*?)<\/script>/)![1]!;
  const box = { innerHTML: "" };
  const answers = [{ ok: true, status: 201, json: async () => ({ code: "<i>K7Q-4MD", token: "t" }) }];
  const fetch = async () => answers.shift() ?? new Promise(() => {});
  new Function("document", "fetch", "localStorage", "location", "setTimeout", script)({ getElementById: () => box }, fetch, { getItem: () => null }, { search: "" }, () => {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(box.innerHTML, /<p class="code">&#60;i&#62;K7Q-4MD<\/p>/);
});

test("an organizer pairs a waiting OBS to a table; the poll gives its key until the code lapses; it shows that table of their event until removed", async () => {
  await liveEvent("a", "pa1");
  await liveEvent("b", "pb1");
  const dock = await call("GET", "/overlay/dock");
  assert.equal(dock.status, 200);
  assert.match(dock.headers.get("content-security-policy")!, /connect-src 'self' ws:\/\/127\.0\.0\.1:4455 ws:\/\/localhost:4455;/);
  for (const [, script] of (dock.body as string).matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
  // Other overlay pages still reach the site only.
  assert.match((await call("GET", "/overlay/pa1/scoreboard")).headers.get("content-security-policy")!, /connect-src 'self';/);

  const pair = await ask();
  assert.match(pair.code, /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
  assert.deepEqual((await call("GET", `/overlay/pair/${pair.token}`)).body, { state: "waiting", code: pair.code, expires_at: pair.expires_at });

  // Only an organizer of that event, with a real code and a table 1 to 4.
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "p", { code: pair.code })).status, 403);
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "b", { code: pair.code })).status, 403, "the wrong organizer");
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: "AAA-AAA", stream: 2 })).status, 404);
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code, stream: 5 })).status, 400);
  const paired = await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code.toLowerCase(), stream: 3 });
  assert.equal(paired.status, 200);
  assert.equal(paired.body.stream, 3);
  // Once: the same code pairs nothing more.
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code, stream: 2 })).status, 409, "a reused code");

  const got = await call("GET", `/overlay/pair/${pair.token}`);
  assert.equal(got.body.state, "paired");
  assert.match(got.body.key, /^[A-Za-z0-9_-]{24}$/);
  assert.equal(got.body.stream, 3);
  // A lost answer is not lost for good: the token fetches the same key until the pairing lapses.
  assert.deepEqual((await call("GET", `/overlay/pair/${pair.token}`)).body, got.body);
  const key = got.body.key as string;

  // Bound to the table: whatever the link asks, it shows table 3 of the organizer's live event.
  const shown = await call("GET", `/overlays/${key}/overlay?set=stream`);
  assert.deepEqual([shown.body.event, shown.body.table], ["pa1", 3]);
  assert.equal((await call("GET", `/overlays/${key}/overlay?set=stream2`)).body.table, 3);
  const page = await call("GET", `/overlay/o/${key}/dock`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy")!, /ws:\/\/127\.0\.0\.1:4455/);
  assert.match(page.body as string, /Set up OBS on this PC/);
  for (const [, script] of (page.body as string).matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
  // The page's scripts run as a browser runs them, in order in one scope: Set up OBS draws its button, which asks for the key's sources.
  const dockRun = await runPage(page.body as string);
  assert.deepEqual(dockRun.errors, []);
  assert.match(dockRun.element("obs-setup-body").innerHTML, /id="obs-go"/);
  await dockRun.element("obs-go").onclick();
  assert.ok(dockRun.fetched.some((url) => url.startsWith(`/overlays/${encodeURIComponent(key)}/obs-sources?`)), dockRun.fetched.join(" "));

  // Listed for the organizer, not for another; the organizer's own key is another one.
  const mine = (await call("GET", "/me/overlay", "a")).body;
  assert.notEqual(mine.key, key);
  assert.deepEqual(mine.devices.map((d: { stream: number }) => d.stream), [3]);
  assert.deepEqual((await call("GET", "/me/overlay", "b")).body.devices, []);
  assert.equal((await call("DELETE", `/me/overlay/devices/${mine.devices[0].id}`, "b")).status, 404, "only its organizer removes it");

  // Removed: its links stop.
  const removed = await call("DELETE", `/me/overlay/devices/${mine.devices[0].id}`, "a");
  assert.deepEqual([removed.status, removed.body.devices], [200, []]);
  assert.equal((await call("GET", `/overlays/${key}/overlay`)).status, 404);
  assert.equal((await call("GET", `/overlay/o/${key}/dock`)).status, 404);
});

test("a code lapses after 10 minutes, for the organizer and the poll, paired or not", async () => {
  const pair = await ask();
  const paired = await ask();
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: paired.code })).status, 200);
  clock += PAIR_MS + 1000;
  assert.equal((await call("GET", `/overlay/pair/${paired.token}`)).status, 410);
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code })).status, 410);
  assert.equal((await call("GET", `/overlay/pair/${pair.token}`)).status, 410);
  assert.equal((await call("GET", "/overlay/pair/not-a-token")).status, 404);
});

test("the Scene Collection download carries the key's links and the director's scenes", async () => {
  const key = (await call("GET", "/me/overlay", "a")).body.key as string;
  const file = await call("GET", `/overlays/${key}/obs-collection.json?scenes=1&stream=2`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-disposition")!, /attachment; filename="ember-obs.json"/);
  assert.deepEqual(file.body.scene_order, [{ name: "Game" }, { name: "Intermission" }, { name: "Podium" }]);
  const board = file.body.sources.find((s: { name: string }) => s.name === "Ember scoreboard");
  assert.equal(board.settings.url, `${base}/overlay/o/${key}/scoreboard?stream=2&scenes=1&live_scene=Game&break_scene=Intermission&end_scene=Podium`);
  assert.equal(board.settings.webpage_control_level, 4);
  const event = await call("GET", "/tournaments/pa1/obs-collection.json");
  assert.equal(event.status, 200);
  assert.ok(!event.body.sources.some((s: { name: string }) => s.name === "Ember standings"), "an elimination event has no standings");
  assert.equal((await call("GET", "/overlays/AAAAAAAAAAAAAAAAAAAAAAAA/obs-collection.json")).status, 404);
  const sources = (await call("GET", `/overlays/${key}/obs-sources?scenes=1`)).body.sources;
  assert.deepEqual(sources.map((s: { name: string }) => s.name), ["Ember scoreboard", "Ember ticker", "Ember queue", "Ember bracket", "Ember standings", "Ember podium"]);
  // The desk's Add to OBS for one event asks the site too: the same sources as that event's file.
  const asked = await call("GET", "/tournaments/pa1/obs-sources?scenes=1&stream=2");
  assert.equal(asked.status, 200);
  const file2 = (await call("GET", "/tournaments/pa1/obs-collection.json?scenes=1&stream=2")).body;
  assert.deepEqual(asked.body.sources.map((s: { settings: object }) => s.settings), file2.sources.filter((s: { id: string }) => s.id === "browser_source").map((s: { settings: object }) => s.settings));
  assert.equal((await call("GET", "/tournaments/nope/obs-sources")).status, 404);
});

test("codes are limited per address, so nobody blocks pairing for everyone; the window passes", async () => {
  const from = (address: string) => call("POST", "/overlay/pair", undefined, undefined, { "x-real-ip": address });
  for (let i = 0; i < ASKS_PER_ADDRESS; i++) assert.equal((await from("203.0.113.7")).status, 201);
  assert.equal((await from("203.0.113.7")).status, 429);
  assert.equal((await from("198.51.100.2")).status, 201, "another address still gets a code");
  assert.equal((await from("not an address")).status, 201, "a header that is no address counts as the connection's");
  clock += PAIR_MS;
  assert.equal((await from("203.0.113.7")).status, 201);
});

test("wrong codes are limited per organizer, so a waiting OBS's code is not guessed", async () => {
  const pair = await ask();
  for (let i = 0; i < MISSES_PER_MINUTE; i++) assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: "AAA-AAA" })).status, 404);
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code })).status, 429, "even the right code waits");
  assert.equal((await call("POST", "/tournaments/pb1/stream/pair", "b", { code: "AAA-AAA" })).status, 404, "another organizer is not held");
  clock += 60_000;
  assert.equal((await call("POST", "/tournaments/pa1/stream/pair", "a", { code: pair.code })).status, 200);
});

test("the pairing code stays on one line in a narrow new dock", () => {
  // A new Custom Browser Dock opens about 96 px wide; the code wrapped one character per line there.
  const css = /\.pair \.code \{([^}]*)\}/.exec(pairPage(overlayOptions("dock", new URLSearchParams())));
  assert.ok(css);
  assert.match(css[1]!, /white-space: nowrap/);
  assert.match(css[1]!, /font-size: clamp\(/);
});
