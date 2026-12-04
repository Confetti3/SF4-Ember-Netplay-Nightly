// The tournament hub: event chat, the second stream and its streamer, and the events list.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `30000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
/** 1 organizes; 2 to 9 play; 9 has no Ember account linked. */
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
let clock = Date.parse("2026-12-05T18:00:00Z");
/** The bridge's matches, by ID: what `getMatch` answers. */
const matches = new Map<string, object>();
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 1 && n <= 8).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch(id: string) {
    return matches.get(id) ?? {};
  },
  async recordGame() {
    return {};
  },
  async voidGame() {
    return {};
  },
  /** What the desk asked the bridge for: start holds and watch grants. */
  asked: [] as string[],
  async holdStart(match: string, held: boolean, releaseAt?: number) {
    this.asked.push(`hold ${match} ${held}${releaseAt === undefined ? "" : ` ${releaseAt}`}`);
    return {};
  },
  async cancelMatch(match: string, revision: string) {
    this.asked.push(`cancel ${match} ${revision}`);
    return {};
  },
  async grantWatch(match: string, ember: string) {
    this.asked.push(`watch ${match} ${ember}`);
    return {};
  },
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-hub-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], bridge: bridge as never, now: () => new Date(clock) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(token: string, method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<[number, any]> {
  const response = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null];
}

/** A tournament of players `players`, signed up in that order, up to `to` (a list of actions). */
async function event(title: string, players: number[], extra: object, to: string[]): Promise<string> {
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2, ...extra });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
  for (const n of players) assert.equal((await call(`p${n}`, "POST", `/tournaments/${made.id}/entrants`, {}))[0], 201);
  for (const action of to) {
    const [status, body] = await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
    assert.equal(status, 200, JSON.stringify(body));
  }
  return made.id;
}
const setOf = (t: any, round: number, position: number) => t.sets.find((s: any) => s.round === round && s.position === position);

test("event chat: post, the 300 character limit, the rate limit, and deletes by organizers only", async () => {
  const id = await event("Chat", [2, 3, 4, 5], {}, ["start"]);
  let [status, row] = await call("p2", "POST", `/tournaments/${id}/chat`, { text: "  good luck all  " });
  assert.equal(status, 201, JSON.stringify(row));
  assert.deepEqual([row.n, row.text, row.name], [1, "good luck all", "Player 2"]);
  assert.equal((await call("p3", "POST", `/tournaments/${id}/chat`, { text: "x".repeat(301) }))[0], 400);
  assert.equal((await call("p3", "POST", `/tournaments/${id}/chat`, { text: "two\nlines" }))[0], 400);
  assert.equal((await call("p9", "POST", `/tournaments/${id}/chat`, { text: "hi" }))[0], 403, "not in the event");
  [status, row] = await call("p2", "POST", `/tournaments/${id}/chat`, { text: "again" });
  assert.equal(status, 429);
  assert.equal(row.retry_after, 2);
  clock += 2000;
  [status, row] = await call("p2", "POST", `/tournaments/${id}/chat`, { text: "x".repeat(300) });
  assert.equal(status, 201);
  assert.equal((await call("p2", "DELETE", `/tournaments/${id}/chat/1`))[0], 403);
  assert.deepEqual(await call("org", "DELETE", `/tournaments/${id}/chat/1`), [200, { n: 1 }]);
  assert.equal((await call("org", "DELETE", `/tournaments/${id}/chat/9`))[0], 404);
  const [, hub] = await call("p3", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.chat.items.map((item: any) => item.n), [2]);
  assert.deepEqual([hub.chat.last, hub.chat.removed], [2, [1]]);
  assert.equal((await call("p3", "GET", `/tournaments/${id}/hub?since=2`))[1].chat.items.length, 0);
});

test("an organizer promotes a streamer, who runs their own stream only and follows it", async () => {
  const id = await event("Streams", [2, 3, 4, 5], {}, ["start"]);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  const [first, second] = [setOf(t, 1, 0), setOf(t, 1, 1)];
  const streamer = discordId(8);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer }))[0], 400, "not in the event or the hub yet");
  await call("p8", "GET", `/tournaments/${id}/hub`);
  assert.equal((await call("p8", "PUT", `/tournaments/${id}/streams/1`, { streamer }))[0], 403, "only organizers promote");
  let [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.streamer, { discord: streamer, name: "Player 8" });
  [status, body] = await call("p8", "PUT", `/tournaments/${id}/streams/1`, { set: second.id, url: "https://twitch.tv/two" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.set, second.id);
  assert.equal((await call("p8", "PUT", `/tournaments/${id}/streams/0`, { set: first.id }))[0], 403);
  assert.equal((await call("p8", "PUT", `/tournaments/${id}/streams/1`, { streamer: null }))[0], 403, "a streamer does not pick the streamer");
  assert.equal((await call("org", "PUT", `/tournaments/${id}/stream`, { set: second.id }))[0], 409, "a set sits on one stream");
  await call("org", "PUT", `/tournaments/${id}/stream`, { set: first.id });
  const contract = { "ember-brackets-contract": "1" };
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${first.id}/underway`, { ember_match: "emt_one" }, contract);
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${second.id}/underway`, { ember_match: "emt_two" }, contract);
  assert.deepEqual((await call("p8", "POST", `/tournaments/${id}/watch-next`, { after: "x", stream: 1 }))[1], { match_id: "emt_two", set: second.id });
  assert.equal((await call("p8", "POST", `/tournaments/${id}/watch-next`, { after: "x" }))[0], 403, "stream 0 is not theirs");
  assert.equal((await call("p8", "POST", `/tournaments/${id}/sets/${first.id}/watch`))[0], 200, "a streamer watches any set");
  assert.equal((await call("p7", "POST", `/tournaments/${id}/sets/${first.id}/watch`))[0], 403);
  const [, hub] = await call("p8", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual([hub.role, hub.my_stream, hub.streams.map((s: any) => s.set)], ["streamer", 1, [first.id, second.id]]);
  assert.equal(hub.tournament.streams[0].streamer.discord, streamer);
});

test("GET /hub lists the events a player is in", async () => {
  const id = await event("Listed", [2, 3], {}, ["start"]);
  const [status, body] = await call("p2", "GET", "/hub");
  assert.equal(status, 200);
  assert.deepEqual(body.events.find((each: any) => each.id === id), { id, title: "Listed", state: "live", role: "player" });
  assert.equal((await call("p9", "GET", "/hub"))[1].events.some((each: any) => each.id === id), false);
  const [, hub] = await call("p2", "GET", `/tournaments/${id}/hub`);
  assert.equal(hub.role, "player");
  assert.equal(hub.me.set, hub.tournament.sets[0].id);
  assert.ok(hub.present.some((each: any) => each.discord === discordId(2)));
});
