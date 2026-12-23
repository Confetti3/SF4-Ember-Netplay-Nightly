// The tournament hub: event chat, the stream tables and their streamers, and the events list.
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
/** 1 organizes; 2 to 9 play; 9 has no Ember account linked; 10 is an admin of the site, in no event. */
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  adm: { discord: discordId(10), operator: false, organizer: true, admin: true, name: "Admin" },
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
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer }))[0], 400, "not in the event, and not named by ID");
  assert.equal((await call("p8", "GET", `/tournaments/${id}/hub`))[0], 403, "outsiders do not enter the hub, so they are never in it to be promoted");
  assert.equal((await call("p8", "PUT", `/tournaments/${id}/streams/1`, { streamer }))[0], 403, "only organizers promote");
  // The game names the streamer as {discord}, the web desk adds one by ID, present or not.
  let [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: streamer, by_id: true, name: "Helper" } });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.streamer, { discord: streamer, name: "Helper", kind: "stream_only" });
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
  assert.deepEqual((await call("p8", "POST", `/tournaments/${id}/watch-next`, { after: "x", stream: 1 }))[1], { match_id: "emt_two", set: second.id, item: second.id, mine: false });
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
  // The desk's streamer pick: the site's own list of whom it may make streamer, named as it would name them.
  // Reading it does not put the organizer in the room, and only staff may.
  await call("adm", "GET", `/tournaments/${id}/hub`);
  let [, people] = await call("org", "GET", `/tournaments/${id}/hub/people`);
  assert.deepEqual(people.people, [
    { discord: discordId(2), name: "Player 2", why: "entrant" },
    { discord: discordId(3), name: "Player 3", why: "entrant" },
    { discord: discordId(10), name: "Admin", why: "organizer" },
    { discord: discordId(1), name: discordId(1), why: "co-organizer" },
  ]);
  assert.equal((await call("p2", "GET", `/tournaments/${id}/hub/people`))[0], 403);
  // A pick goes without by_id: the site names it, and refuses someone it does not know.
  const [made, table] = await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordId(10), kind: "stream_only" } });
  assert.deepEqual([made, table.streamer?.name], [200, "Admin"]);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: { discord: discordId(9), kind: "stream_only" } }))[0], 400);
  [, people] = await call("org", "GET", `/tournaments/${id}/hub/people`);
  assert.ok(!people.people.some((each: any) => each.discord === discordId(10)), "on a table already");
});

/** Players 2 to 8 in a started event; 6, 7 and 8 are in the hub, so they may be made streamers. */
async function tables(title: string) {
  const id = await event(title, [2, 3, 4, 5, 6, 7, 8], {}, ["start"]);
  for (const n of [6, 7, 8]) await call(`p${n}`, "GET", `/tournaments/${id}/hub`);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  return { id, t };
}
const contract = { "ember-brackets-contract": "1" };
/** The sets of round 1 with both players, still to play. */
const open = (t: any) => t.sets.filter((s: any) => s.round === 1 && !s.winner && s.entries[0] && s.entries[1]);

test("stream tables: a streamer's table goes away and its queue lands on table 1", async () => {
  const { id, t } = await tables("Tables");
  const [a, b, c] = open(t);
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: a.id }))[0], 404, "no table 3 yet");
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: discordId(7) }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/4`, { streamer: discordId(6) }))[0], 404, "four tables at most");
  for (const set of [a, b, c]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: set.id }))[0], 200);
  let [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.streams.map((s: any) => [s.n, s.table, s.set, s.queue, s.on_deck]), [[0, 1, null, [], null], [2, 3, a.id, [b.id, c.id], b.id]]);
  assert.equal(hub.streams[1].overlay, `/overlay/${id}/scoreboard?stream=3`);
  assert.equal(hub.max_tables, 4);
  const [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: null, set: c.id });
  assert.equal(status, 200, JSON.stringify(body));
  [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.streams.map((s: any) => [s.n, s.set, s.queue]), [[0, null, [a.id, b.id, c.id]]]);
});

test("stream tables: handing out a live set moves it, a replay waits for its set, advance is idempotent", async () => {
  const { id, t } = await tables("Hand out");
  const [a, b] = open(t);
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: discordId(6) });
  await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: discordId(7) });
  await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: a.id });
  await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: b.id });
  assert.equal((await call("p6", "POST", `/tournaments/${id}/streams/2/items`, { item: b.id }))[0], 403, "not their table");
  assert.equal((await call("p6", "POST", `/tournaments/${id}/streams/1/items`, { item: a.id, at: "end" }))[0], 409, "a is on table 3 now: a streamer does not take it off");
  let [status, body] = await call("p6", "POST", `/tournaments/${id}/streams/1/items`, { item: b.id, at: "end" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.set, body.queue], [b.id, []], "an empty table takes a set queued elsewhere at once");
  let [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.streams.find((s: any) => s.n === 2).set, a.id, "table 3 stays on a");
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/0/items`, { item: `replay:${a.id}` }))[0], 409, "no replay of an undecided set");
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/0/items`, { item: "replay:x:0" }))[0], 400);
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${a.id}/underway`, { ember_match: "emt_a" }, contract);
  const [, done] = await call("org", "POST", `/tournaments/${id}/sets/${a.id}/result`, { winner: a.entries[0], scores: { [a.entries[0]]: 2, [a.entries[1]]: 0 } });
  [status, body] = await call("org", "POST", `/tournaments/${id}/streams/0/items`, { item: `replay:${a.id}:1` });
  assert.equal(status, 200, JSON.stringify([done, body]));
  assert.equal(body.set, `replay:${a.id}:1`);
  [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.streams[0].item, { kind: "replay", set: a.id, game: 1 });
  assert.deepEqual(hub.replays.map((r: any) => [r.set, r.match_id, r.games]), [[a.id, "emt_a", 2]]);
  assert.deepEqual((await call("org", "POST", `/tournaments/${id}/watch-next`, { after: "x", stream: 0 }))[1], { match_id: null, set: null, item: `replay:${a.id}:1`, mine: false });
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/0/advance`, { after: "stale" }))[1].set, `replay:${a.id}:1`, "a stale advance changes nothing");
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/0/advance`, { after: `replay:${a.id}:1` }))[1].set, null);
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/0/advance`, { after: `replay:${a.id}:1` }))[1].set, null, "twice is once");
});

test("stream tables: ?stream=3 and ?set=stream3 read table 3's casters and set", async () => {
  const { id, t } = await tables("Overlays");
  const [a] = open(t);
  await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: discordId(8) });
  await call("p8", "PUT", `/tournaments/${id}/streams/2`, { casters: ["Three"] });
  await call("org", "PUT", `/tournaments/${id}/stream`, { casters: ["One"] });
  await call("p8", "POST", `/tournaments/${id}/streams/2/items`, { item: a.id });
  const [, data] = await call("org", "GET", `/tournaments/${id}/overlay?set=stream3`);
  assert.deepEqual([data.table, data.casters, data.stream_set, data.set.id, data.replay], [3, ["Three"], a.id, a.id, null]);
  const page = await (await fetch(`${base}/overlay/${id}/scoreboard?stream=3`)).text();
  assert.match(page, /"set":"stream3"/);
});

test("room access: players, staff and admins read the hub; anyone else is refused and never shown as present", async () => {
  const id = await event("Access", [2, 3, 4, 5], {}, ["start"]);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  assert.equal((await call("p9", "GET", `/tournaments/${id}/hub`))[0], 403, "signed in, not in the event");
  assert.equal((await call("p6", "GET", `/tournaments/${id}/hub`))[0], 403);
  assert.equal((await call("p6", "GET", `/tournaments/${id}/hub?since=0`))[0], 403, "the answer does not depend on the query");
  assert.equal((await call("p9", "POST", `/tournaments/${id}/chat`, { text: "hi" }))[0], 403);
  // A table's streamer who is no entrant reads it, an out player too, and neither the refused account nor a refused read is in who is here.
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordId(7), by_id: true } }))[0], 200);
  assert.equal((await call("p7", "GET", `/tournaments/${id}/hub`))[1].role, "streamer");
  assert.equal((await call("p2", "DELETE", `/tournaments/${id}/entrants/${discordId(2)}`))[0], 204, "withdraws");
  const [status, out] = await call("p2", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual([status, out.role], [200, "player"], "an out player keeps the room");
  assert.equal((await call("p2", "POST", `/tournaments/${id}/chat`, { text: "gg" }))[0], 201, "and the chat");
  assert.equal((await call("adm", "GET", `/tournaments/${id}/hub`))[1].role, "organizer", "an admin opens any event");
  const [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.present.map((each: any) => each.discord).sort(), [discordId(1), discordId(10), discordId(2), discordId(7)].sort());
  assert.ok(t.sets.length > 0);
});

test("room access: the game's list offers what the hub read opens, an admin every open event", async () => {
  const id = await event("Listed access", [2, 3], {}, []);
  const mine = async (who: string) => ((await call(who, "GET", "/hub"))[1].events as any[]).find((each) => each.id === id);
  const flagless = discordId(6);
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { organizers: [discordId(1), flagless] }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);
  assert.deepEqual(await mine("adm"), { id, title: "Listed access", state: "live", role: "organizer" }, "an admin who is not its organizer gets the row");
  assert.equal(await mine("p9"), undefined);
  // A table's streamer by ID gets their table in the row (0 to 3); no one else has the field.
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: { discord: discordId(8), by_id: true } }))[0], 200);
  assert.deepEqual(await mine("p8"), { id, title: "Listed access", state: "live", role: "streamer", stream: 2 });
  assert.equal((await mine("p2")).stream, undefined);
  // An account the event lists as an organizer is always in, without the site's organizer flag too: the row and the read agree.
  assert.deepEqual(await mine("p6"), { id, title: "Listed access", state: "live", role: "organizer" }, "a listed organizer has the row");
  const [read, room] = await call("p6", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual([read, room.role], [200, "organizer"]);
  assert.equal((await call("p6", "POST", `/tournaments/${id}/chat`, { text: "hello" }))[0], 201, "and the chat");
  assert.equal((await call("adm", "GET", `/tournaments/${id}/hub`))[0], 200);
});

test("add a streamer by Discord ID: no entry, no visit to the hub, either kind, a name, and only organizers", async () => {
  const id = await event("By ID", [2, 3, 4, 5], {}, ["start"]);
  const helper = discordId(8);
  const put = (who: string, n: number, streamer: object | null) => call(who, "PUT", `/tournaments/${id}/streams/${n}`, { streamer });
  assert.equal((await put("org", 1, { discord: helper, by_id: true, name: "x".repeat(41) }))[0], 400, "name is 1 to 40 characters");
  assert.equal((await put("org", 1, { discord: "12", by_id: true }))[0], 400, "a Discord ID");
  assert.equal((await put("org", 1, { discord: helper, kind: "plays", by_id: true }))[0], 400, "only an entrant plays");
  assert.equal((await put("p8", 1, { discord: helper, by_id: true }))[0], 403, "the helper does not promote themselves");
  assert.equal((await put("p3", 1, { discord: helper, by_id: true }))[0], 403, "nor does a player");
  let [status, body] = await put("org", 1, { discord: helper, by_id: true });
  assert.deepEqual([status, body.streamer], [200, { discord: helper, name: helper, kind: "stream_only" }], "the ID names them when no name is given");
  // An entrant who has not read the hub plays at the table: the other kind, by ID too.
  [status, body] = await put("org", 2, { discord: discordId(4), kind: "plays", by_id: true });
  assert.deepEqual([status, body.streamer], [200, { discord: discordId(4), name: "Player 4", kind: "plays" }], "an entrant keeps their own name");
  assert.equal((await put("org", 3, { discord: helper, by_id: true }))[0], 409, "one table each");
  assert.equal((await call("p8", "GET", `/tournaments/${id}/hub`))[1].my_stream, 1);
  assert.equal((await put("org", 1, null))[0], 200);
  assert.equal((await call("p8", "GET", `/tournaments/${id}/hub`))[0], 403, "taken off, they are outsiders again");
});

test("Go now: a table's own streamer lets go the hold of the set current or on deck at their table, nothing else", async () => {
  const { id, t } = await tables("Go now");
  const [a, b, c] = open(t);
  const byId = (n: number, who: number) => call("org", "PUT", `/tournaments/${id}/streams/${n}`, { streamer: { discord: discordId(who), by_id: true } });
  assert.equal((await byId(1, 6))[0], 200);
  assert.equal((await byId(2, 7))[0], 200);
  for (const set of [a, b, c]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/1/items`, { item: set.id }))[0], 200);
  const flags = async (setId: string) => {
    const set = (await call("org", "GET", `/tournaments/${id}`))[1].sets.find((each: any) => each.id === setId);
    return [set.on_deck, set.queue_hold, set.start_held];
  };
  const hold = (who: string, setId: string, held: boolean) => call(who, "POST", `/tournaments/${id}/sets/${setId}/hold`, { held });
  assert.deepEqual(await flags(b.id), [true, undefined, true], "b is on deck at table 2");
  assert.deepEqual(await flags(c.id), [undefined, true, true], "c waits behind it");
  assert.equal((await hold("p7", b.id, false))[0], 403, "another table's streamer");
  assert.equal((await hold("p3", b.id, false))[0], 403, "a player");
  assert.equal((await hold("p6", c.id, false))[0], 403, "not on deck yet");
  assert.equal((await hold("p6", b.id, true))[0], 403, "holding a set is the organizers'");
  assert.deepEqual(await flags(b.id), [true, undefined, true], "all refusals changed nothing");
  const [status, body] = await hold("p6", b.id, false);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(await flags(b.id), [true, undefined, undefined], "let go");
  assert.deepEqual(bridge.asked.filter((each) => each.startsWith("hold")), [], "no bridge match yet, so nothing to tell it");
  assert.equal((await hold("p6", a.id, false))[0], 403, "a is current but not held: the desk's own hold stays the organizers'");
  await call("org", "POST", `/tournaments/${id}/sets/${a.id}/hold`, { held: true });
  assert.equal((await hold("p6", a.id, false))[0], 403, "a desk hold is not the table's");
});

test("Show on my stream: a streamer cannot pull a set that has started off another table", async () => {
  const { id, t } = await tables("Show");
  const [a, b, c] = open(t);
  const byId = (n: number, who: number) => call("org", "PUT", `/tournaments/${id}/streams/${n}`, { streamer: { discord: discordId(who), by_id: true } });
  await byId(1, 6);
  await byId(2, 7);
  for (const set of [a, b]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: set.id }))[0], 200);
  const show = (who: string, n: number, setId: string, at = "now") => call(who, "POST", `/tournaments/${id}/streams/${n}/items`, { item: setId, at });
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${a.id}/underway`, { ember_match: "emt_show_a" }, contract);
  assert.equal((await show("p6", 1, a.id))[0], 409, "a is under way on table 3");
  assert.equal((await show("p6", 1, a.id, "end"))[0], 409, "at the end of their queue as well");
  const [, held] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(held.streams.find((each: any) => each.n === 2).set, a.id, "it stayed on table 3");
  assert.equal((await show("p6", 1, b.id))[0], 200, "a waiting set on another table may be taken");
  assert.equal((await show("p6", 1, c.id))[0], 200, "one on no table too");
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${c.id}/underway`, { ember_match: "emt_show_c" }, contract);
  assert.equal((await show("p7", 2, c.id))[0], 409, "a set under way on table 2 stays there");
  assert.equal((await show("org", 2, c.id))[0], 200, "the organizers may still move it");
});

test("Go now: a stream hold is the streamer's to let go, a hold the desk puts on a set under way is not", async () => {
  const { id, t } = await tables("Desk hold");
  const [a, b] = open(t);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordId(6), by_id: true } }))[0], 200);
  for (const set of [a, b]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/1/items`, { item: set.id }))[0], 200);
  const hold = (who: string, setId: string, held: boolean) => call(who, "POST", `/tournaments/${id}/sets/${setId}/hold`, { held });
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${a.id}/underway`, { ember_match: "emt_deskA" }, contract);
  assert.equal((await hold("org", a.id, true))[0], 200, "the desk holds the next game of the set on the table");
  assert.equal((await hold("p6", a.id, false))[0], 403, "the streamer does not let go the desk's hold");
  const held = async (setId: string) => (await call("org", "GET", `/tournaments/${id}`))[1].sets.find((each: any) => each.id === setId).start_held;
  assert.equal(await held(a.id), true, "still held");
  assert.equal((await hold("org", b.id, true))[0], 200, "the desk takes over the hold of the set on deck");
  assert.equal((await hold("p6", b.id, false))[0], 403, "and that one stays with the desk too");
  assert.equal((await hold("org", b.id, false))[0], 200);
  assert.equal((await hold("org", a.id, false))[0], 200, "the organizers let go their own");
});

test("Go on a table: with break 0 the set that moved onto the table goes first, then the one on deck, for its own streamer and the organizers only", async () => {
  const { id, t } = await tables("Go table");
  const [a, b, c] = open(t);
  const put = (n: number, body: object) => call("org", "PUT", `/tournaments/${id}/streams/${n}`, body);
  assert.equal((await put(1, { streamer: { discord: discordId(6), by_id: true } }))[0], 200);
  assert.equal((await put(2, { streamer: { discord: discordId(7), by_id: true } }))[0], 200);
  assert.equal((await put(1, { break_secs: 0 }))[0], 200);
  for (const set of [a, b, c]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/1/items`, { item: set.id }))[0], 200);
  for (const [set, match] of [[a, "emt_goA"], [b, "emt_goB"]] as const) await call("connector", "POST", `/tournaments/${id}/ember/sets/${set.id}/underway`, { ember_match: match }, contract);
  const go = (who: string, n = 1) => call(who, "POST", `/tournaments/${id}/streams/${n}/go`, {});
  const held = async (setId: string) => (await call("org", "GET", `/tournaments/${id}`))[1].sets.find((each: any) => each.id === setId).start_held === true;
  // The first set is decided; the table moves on to b, which keeps its hold, and c is on deck.
  assert.equal((await call("org", "POST", `/tournaments/${id}/sets/${a.id}/result`, { winner: a.entries[0], scores: { [a.entries[0]]: 2, [a.entries[1]]: 0 } }))[0], 200);
  const [, hub] = await call("org", "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(hub.streams.find((each: any) => each.n === 1).set, b.id, "b is on the table");
  assert.deepEqual([await held(b.id), await held(c.id)], [true, true]);
  assert.equal((await go("p7"))[0], 403, "another table's streamer");
  assert.equal((await go("p3"))[0], 403, "a player");
  assert.equal((await go("p6", 2))[0], 403, "their own streamer is not table 3's");
  assert.equal((await go("p7", 2))[0], 409, "table 3 holds nothing");
  assert.equal((await go("org", 3))[0], 404, "no table 4");
  assert.deepEqual([await held(b.id), await held(c.id)], [true, true], "refusals changed nothing");
  const [status, body] = await go("p6");
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([await held(b.id), await held(c.id)], [false, true], "the set on the table goes, not the one on deck");
  assert.equal(bridge.asked.filter((each) => each.startsWith("hold emt_goB")).at(-1), "hold emt_goB false", "the bridge was told");
  assert.equal((await go("p6"))[0], 200, "then the one on deck");
  assert.equal(await held(c.id), false);
  assert.equal((await go("p6"))[0], 409, "nothing held");
  assert.equal((await go("org"))[0], 409, "for the organizers too");
});

test("Show on my stream: a streamer cannot take the set that is on another table now, started or not", async () => {
  const { id, t } = await tables("Show current");
  const [a, b] = open(t);
  const byId = (n: number, who: number) => call("org", "PUT", `/tournaments/${id}/streams/${n}`, { streamer: { discord: discordId(who), by_id: true } });
  await byId(1, 6);
  await byId(2, 7);
  for (const set of [a, b]) assert.equal((await call("org", "POST", `/tournaments/${id}/streams/2/items`, { item: set.id }))[0], 200);
  const show = (who: string, n: number, setId: string, at = "now") => call(who, "POST", `/tournaments/${id}/streams/${n}/items`, { item: setId, at });
  const [status, body] = await show("p6", 1, a.id);
  assert.equal(status, 409, "a is on table 3 now, with no game and no match");
  assert.match(body.error, /table 3/);
  assert.equal((await show("p6", 1, a.id, "end"))[0], 409);
  assert.equal((await call("org", "GET", `/tournaments/${id}/hub`))[1].streams.find((each: any) => each.n === 2).set, a.id, "it stayed");
  assert.equal((await show("p6", 1, b.id))[0], 200, "a waiting set from another table's queue may still be taken");
  assert.equal((await show("org", 1, a.id))[0], 200, "the organizers may move it");
});

test("add a streamer by Discord ID: their name as an entrant, else the one typed, else the hub's, else the ID", async () => {
  const id = await event("Names", [2, 3, 4, 5], {}, []);
  const quiet = discordId(6);
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { organizers: [discordId(1), discordId(9), quiet] }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);
  const put = (n: number, discord: string, name?: string) => call("org", "PUT", `/tournaments/${id}/streams/${n}`, { streamer: { discord, by_id: true, ...(name ? { name } : {}) } });
  // A listed organizer in the room: the typed name wins over the name the hub has for them.
  assert.equal((await call("p9", "GET", `/tournaments/${id}/hub`))[1].present.find((each: any) => each.discord === discordId(9)).name, "Player 9");
  assert.equal((await put(1, discordId(9), "Station"))[1].streamer.name, "Station");
  // A listed organizer who was never in the room: the typed name, not their ID.
  assert.equal((await put(2, quiet, "Booth"))[1].streamer.name, "Booth");
  // An entrant keeps their own name; without a typed name the ID is the last resort.
  assert.equal((await put(3, discordId(4), "Typed"))[1].streamer.name, "Player 4");
  assert.equal((await put(1, discordId(9)))[1].streamer.name, "Player 9", "no name typed: the hub's");
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: null }))[0], 200);
  assert.equal((await put(2, quiet))[1].streamer.name, quiet, "nothing else known: the ID");
});
