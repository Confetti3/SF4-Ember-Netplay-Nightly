// Overlay links that follow an organizer (/overlay/o/{key}/{kind}): set once in
// OBS, they show the organizer's pinned event, else the one that went live
// last, else nothing; never another organizer's event; a rotated key stops.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BOT = "bot-token";
const discordId = (n: number) => `60000000000000000${String(n).padStart(2, "0")}`;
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
let clock = Date.parse("2026-12-03T12:00:00.000Z");

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-follow-"));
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
  return { status: response.status, etag: response.headers.get("etag"), body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}

/** An event of organizer `token` with two signed-up players, ready to start. */
async function event(token: string, id: string) {
  assert.equal((await call("POST", "/tournaments", token, { id, title: id.toUpperCase() })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await call("PUT", `/tournaments/${id}/state`, token, { action });
  for (const n of [4, 5]) assert.equal((await call("POST", `/tournaments/${id}/entrants`, BOT, {}, { "x-discord-user": discordId(n) })).status, 201);
}
const start = async (token: string, id: string) => assert.equal((await call("PUT", `/tournaments/${id}/state`, token, { action: "start" })).status, 200);
const shows = async (key: string) => (await call("GET", `/overlays/${key}/overlay`)).body.event;

test("a following link shows the pinned event, else the one that went live last, never another organizer's, and stops once rotated", async () => {
  assert.equal((await call("GET", "/me/overlay", "p")).status, 403, "a player has no overlay links");
  const mine = (await call("GET", "/me/overlay", "a")).body;
  assert.match(mine.key, /^[A-Za-z0-9_-]{24}$/);
  assert.equal((await call("GET", "/me/overlay", "a")).body.key, mine.key, "the same key every time");
  const key = mine.key as string;
  const theirs = (await call("GET", "/me/overlay", "b")).body.key as string;
  assert.notEqual(theirs, key);

  // Nothing live: idle, and the page is served all the same.
  await event("a", "a1");
  await event("a", "a2");
  await event("b", "b1");
  assert.deepEqual((await call("GET", `/overlays/${key}/overlay`)).body, { idle: true, event: null, version: "idle" });
  const html = (await call("GET", `/overlay/o/${key}/ticker`)).body as string;
  assert.match(html, /"follow":"[A-Za-z0-9_-]{24}"/);
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);

  // Live events: each organizer's own only.
  await start("b", "b1");
  assert.equal(await shows(key), null, "another organizer's live event never shows");
  assert.equal(await shows(theirs), "b1");
  await start("a", "a1");
  const first = await call("GET", `/overlays/${key}/overlay`);
  assert.equal(first.body.event, "a1");
  assert.equal((await call("GET", `/overlays/${key}/overlay`, undefined, undefined, { "if-none-match": first.etag! })).status, 304);
  // The next event going live is followed without a new link; the old ETag no longer matches.
  await start("a", "a2");
  const next = await call("GET", `/overlays/${key}/overlay`, undefined, undefined, { "if-none-match": first.etag! });
  assert.deepEqual([next.status, next.body.event, next.body.ticker !== undefined || Array.isArray(next.body.feed)], [200, "a2", true]);

  // A pin wins over live, only for one's own event; null follows live again.
  assert.equal((await call("PUT", "/me/overlay", "a", { pinned: "b1" })).status, 403);
  assert.equal((await call("PUT", "/me/overlay", "a", { pinned: "a1" })).body.showing.id, "a1");
  assert.equal(await shows(key), "a1");
  assert.equal((await call("PUT", "/me/overlay", "a", { pinned: null })).body.showing.id, "a2");

  // The per-event links still work.
  assert.equal((await call("GET", "/overlay/a1/scoreboard")).status, 200);
  assert.equal((await call("GET", "/tournaments/a1/overlay")).status, 200);

  // Rotation: the old key's page and data are gone, the new one works.
  const rotated = (await call("POST", "/me/overlay/rotate", "a", {})).body.key as string;
  assert.notEqual(rotated, key);
  assert.equal((await call("GET", `/overlays/${key}/overlay`)).status, 404);
  assert.equal((await call("GET", `/overlay/o/${key}/scoreboard`)).status, 404);
  assert.equal(await shows(rotated), "a2");
  assert.equal(await shows(theirs), "b1", "another organizer's key is untouched");
  assert.equal((await call("GET", `/overlay/o/${rotated}/nosuch`)).status, 404);
});

test("the page follows an event switch and a rotated key without a reload", async () => {
  const key = (await call("GET", "/me/overlay", "a")).body.key as string;
  const html = (await call("GET", `/overlay/o/${key}/bracket`)).body as string;
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
  const a1 = { ...(await call("GET", "/tournaments/a1/overlay")).body, event: "a1" };
  const a2 = { ...(await call("GET", "/tournaments/a2/overlay")).body, event: "a2" };
  // The site answers a1, a1 again (304), a2, then 404 once the key is rotated.
  const answers = [[200, a1], [304, null], [200, a2], [404, null]] as const;
  const asked: string[] = [];
  let next: (() => void) | null = null;
  const stage = { innerHTML: "", style: {}, firstElementChild: null, querySelectorAll: () => [] };
  const fakeFetch = async (url: string) => {
    asked.push(url);
    const [status, body] = answers[asked.length - 1]!;
    return { status, json: async () => body, headers: { get: () => `"${asked.length}"` } };
  };
  new Function("document", "fetch", "setTimeout", "setInterval", "addEventListener", "innerWidth", "innerHeight", "getComputedStyle", "matchMedia", "window", script)(
    { getElementById: (id: string) => (id === "stage" ? stage : null) }, fakeFetch, (fn: () => void) => (next = fn), () => 0, () => {}, 1920, 1080, () => ({ fontSize: "20px" }), undefined, {},
  );
  const tick = async () => {
    for (let i = 0; i < 20 && asked.length === 0; i++) await new Promise((resolve) => setImmediate(resolve));
    const before = asked.length;
    if (before && next) { const run = next; next = null; run(); }
    for (let i = 0; i < 20 && !next; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  await tick();
  assert.equal(asked[0], `/overlays/${key}/overlay?set=stream`);
  const first = stage.innerHTML;
  assert.match(first, /\S/, "a1 drawn");
  await tick();
  assert.equal(stage.innerHTML, first, "304 keeps the drawing");
  await tick();
  assert.notEqual(stage.innerHTML, first, "a2 drawn on the same page");
  await tick();
  assert.equal(stage.innerHTML, "", "a rotated key shows nothing");
});
