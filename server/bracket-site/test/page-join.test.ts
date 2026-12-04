// The Join button of a set being played through Ember: on the bracket's set
// card, in Now and next and in the side panel for the set's own player only;
// Watch for the staff only when watching is open; none for a set without its
// match, a decided one, or another event's; the desk's link in the set JSON.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { page } from "../src/page.ts";
import { playUrl } from "../src/page-matches.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BRIDGE = "brg_staging1";
const discordId = (n: number) => `40000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = { org: { discord: discordId(1), operator: false, organizer: true, name: "Org" } };
const BOT = "bot-token";
/** Accounts 02 to 05 are linked; 06 is not. */
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 5).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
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

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-join-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, bridgeId: BRIDGE, testPlayers: true });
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
  return { status: response.status, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
}
const org = (method: string, path: string, body?: unknown) => call(method, path, "org", body);

/** A live event of players `who`, its open round 1 sets, the first given Ember match `match`. */
async function live(id: string, who: number[], match: string) {
  assert.equal((await org("POST", "/tournaments", { id, title: id })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await org("PUT", `/tournaments/${id}/state`, { action });
  for (const n of who) assert.equal((await call("POST", `/tournaments/${id}/entrants`, BOT, {}, { "x-discord-user": discordId(n) })).status, 201);
  const started = (await org("PUT", `/tournaments/${id}/state`, { action: "start" })).body;
  const open = started.sets.filter((set: { status: string; entries: string[] }) => set.status === "open" && set.entries.every((each) => each.startsWith("emb1_")));
  assert.equal((await call("POST", `/tournaments/${id}/ember/sets/${open[0].id}/underway`, "connector", { ember_match: match })).status, 204);
  return { set: open[0] as { id: string; entries: string[] }, other: open[1] as { id: string; entries: string[] } | undefined };
}

const links = (html: string) => [...html.matchAll(/href="(https:\/\/embernetplay\.link\/m#[^"]+)"[^>]*>([^<]+)</g)].map((each) => [each[1], each[2]]);
const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((each) => each[1]!);
const discordOf = (ember: string) => discordId("abcdefghij".indexOf(ember[5]!) + 1);

test("the match link is the one the Discord message sends", () => {
  assert.equal(playUrl("brg_1", "emt_abc-1"), "https://embernetplay.link/m#brg_1/emt_abc-1");
  assert.equal(playUrl(undefined, "emt_abc-1"), null);
  assert.equal(playUrl("brg_1", 'emt_x"><script>'), null, "only a match ID goes in the link");
});

test("Join your match for the set's own players only: on its card, in Now and next and in the panel", async () => {
  const { set, other } = await live("cup", [2, 3, 4, 5], "emt_cup-1");
  const url = "https://embernetplay.link/m#brg_staging1/emt_cup-1";
  const t = store.get("cup")!;
  const play = { bridgeId: BRIDGE };

  const mine = page(t, discordOf(set.entries[0]!), true, "P", false, false, play);
  assert.deepEqual(links(mine), [[url, "Join your match"], [url, "Join your match"], [url, "Join your match"]], "card, Now and next, panel");
  assert.match(mine, /<h2>Now and next<\/h2>/);
  for (const each of scripts(mine)) new Function(each);

  // The other set's players, a spectator signed in and one signed out see no link while watching is closed.
  for (const viewer of [discordOf(other!.entries[0]!), discordId(9), null]) assert.deepEqual(links(page(t, viewer, true, null, false, false, play)), [], `no link for ${viewer}`);
  // With watching open, the event's staff get Watch, never Join; nobody else gets a link.
  assert.deepEqual(links(page(t, null, true, null, false, false, { ...play, watch: true })), []);
  assert.deepEqual(new Set(links(page(t, discordId(1), true, null, false, false, { ...play, watch: true })).map(([, label]) => label)), new Set(["Watch"]));
  // Without the bridge's ID the site makes no link.
  assert.deepEqual(links(page(t, discordOf(set.entries[0]!), true, null, false, false, {})), []);

  // The desk's sets carry the link while the set is played.
  const shown = (await org("GET", "/tournaments/cup")).body;
  assert.deepEqual(shown.sets.filter((each: { play_url?: string }) => each.play_url).map((each: { id: string; play_url: string }) => [each.id, each.play_url]), [[set.id, url]]);

  // Decided, the set has no button anywhere.
  const [a, b] = set.entries;
  assert.equal((await org("POST", `/tournaments/cup/sets/${set.id}/result`, { winner: a, scores: { [a!]: 2, [b!]: 0 } })).status, 200);
  assert.deepEqual(links(page(store.get("cup")!, discordOf(a!), true, null, false, false, { ...play, watch: true })), []);
  assert.equal((await org("GET", "/tournaments/cup")).body.sets.some((each: { play_url?: string }) => each.play_url), false);
});

test("no link for another event's set, nor for a test player's set", async () => {
  await live("one", [2, 3], "emt_one-1");
  await live("two", [4, 5], "emt_two-1");
  for (const id of ["one", "two"]) {
    const html = page(store.get(id)!, discordId(1), true, null, false, false, { bridgeId: BRIDGE, watch: true });
    assert.deepEqual(links(html).map(([url]) => url), [`https://embernetplay.link/m#brg_staging1/emt_${id}-1`, `https://embernetplay.link/m#brg_staging1/emt_${id}-1`]);
    assert.doesNotMatch(html, new RegExp(`emt_${id === "one" ? "two" : "one"}`));
  }
  // A test player's set never gets a match from the connector; one given it anyway shows no link.
  assert.equal((await org("POST", "/tournaments", { id: "mixed", title: "mixed" })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await org("PUT", "/tournaments/mixed/state", { action });
  for (const n of [2, 6]) await call("POST", "/tournaments/mixed/entrants", BOT, {}, { "x-discord-user": discordId(n) });
  await org("PUT", "/tournaments/mixed/state", { action: "start" });
  const t = store.get("mixed")!;
  t.sets[0]!.ember_match = "emt_mixed-1";
  t.sets[0]!.underway = true;
  store.save(t);
  assert.deepEqual(links(page(store.get("mixed")!, discordId(2), true, null, false, false, { bridgeId: BRIDGE, watch: true })), []);
  assert.equal((await org("GET", "/tournaments/mixed")).body.sets[0].play_url, undefined);
});
