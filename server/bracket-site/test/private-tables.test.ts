// Private set rooms and the stream tables' queues: where a player's set
// stands (its seat), every queued set held, a playing streamer's own sets
// queued on their table once, moving a queued item to another table, match
// links only for a set's own players and the staff, and watch-next's `mine`.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `50000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
/** The token of the player whose Ember ID is `ember`. */
const tokenOf = (ember: string) => `p${"abcdefghij".indexOf(ember[5]!) + 1}`;
const discordOf = (ember: string) => discordId("abcdefghij".indexOf(ember[5]!) + 1);
/** 1 organizes; 2 to 9 play. */
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 1 && n <= 9).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  /** Each Ember match's games as the bridge has them, by match ID. */
  matches: new Map<string, object>(),
  async getMatch(match: string) {
    return this.matches.get(match) ?? {};
  },
  async recordGame() {
    return {};
  },
  async voidGame() {
    return {};
  },
  asked: [] as string[],
  async holdStart() {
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
  dir = mkdtempSync(join(tmpdir(), "bracket-private-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], bridge: bridge as never, bridgeId: "brg_t1" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A call as `token`, or signed out for "". */
async function call(token: string, method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<[number, any]> {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null];
}
const contract = { "ember-brackets-contract": "1" };

/** A started event of players 2 to 9 and its four open round 1 sets, in bracket order. */
async function event(title: string) {
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2 });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) assert.equal((await call(`p${n}`, "POST", `/tournaments/${made.id}/entrants`, {}))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${made.id}/state`, { action: "start" }))[0], 200);
  const id = made.id as string;
  const sets = async () => (await call("org", "GET", `/tournaments/${id}`))[1].sets as any[];
  const round1 = (await sets()).filter((s) => s.round === 1).sort((a, b) => a.position - b.position);
  const setOf = async (setId: string) => (await sets()).find((s) => s.id === setId);
  const underway = (setId: string, match: string) => call("connector", "POST", `/tournaments/${id}/ember/sets/${setId}/underway`, { ember_match: match }, contract);
  const decide = async (set: any, match: string) => {
    await underway(set.id, match);
    const [a, b] = set.entries;
    assert.equal((await call("org", "POST", `/tournaments/${id}/sets/${set.id}/result`, { winner: a, scores: { [a]: 2, [b]: 0 } }))[0], 200);
  };
  const table = async (n: number) => (await call("org", "GET", `/tournaments/${id}/hub`))[1].streams.find((s: any) => s.n === n);
  return { id, round1, setOf, underway, decide, table };
}

test("seat: on the table, on deck, waiting behind a replay, decided; every queued set held, let go once off the queue", async () => {
  const { id, round1: [a, b, c, d], setOf, underway, decide } = await event("Seats");
  await decide(a, "emt_seat-a");
  let [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/0`, { set: b.id, queue: [c.id, `replay:${a.id}`, d.id] });
  assert.equal(status, 200, JSON.stringify(body));
  const [deck, waits] = [await setOf(c.id), await setOf(d.id)];
  assert.deepEqual([deck.on_deck, deck.queue_hold, deck.start_held], [true, undefined, true], "queue[0] is on deck");
  assert.deepEqual([waits.on_deck, waits.queue_hold, waits.start_held], [undefined, true, true], "3rd in the queue waits held");

  const seat = async (ember: string) => (await call(tokenOf(ember), "GET", `/tournaments/${id}/hub`))[1].me.seat;
  assert.deepEqual(await seat(d.entries[0]), { event: id, set: d.id, match_id: null, table: 1, n: 0, place: 3, state: "wait", held: true, release_at: null }, "the replay ahead counts");
  assert.deepEqual([(await seat(c.entries[1])).place, (await seat(c.entries[1])).state], [1, "play"]);
  assert.deepEqual([(await seat(b.entries[0])).place, (await seat(b.entries[0])).state, (await seat(b.entries[0])).held], [0, "play", false]);

  // The link's seat: only for the set's own fighters and its organizers.
  await underway(d.id, "emt_seat-d");
  assert.equal((await call(tokenOf(d.entries[1]), "GET", "/hub?match=emt_seat-d"))[1].seat.place, 3);
  assert.equal((await call("org", "GET", "/hub?match=emt_seat-d"))[1].seat.state, "wait");
  assert.equal((await call(tokenOf(c.entries[0]), "GET", "/hub?match=emt_seat-d"))[1].seat, null, "another entrant learns nothing");
  assert.equal((await call(tokenOf(a.entries[0]), "GET", "/hub?match=emt_seat-a"))[1].seat.state, "done");
  assert.equal((await call("p2", "GET", "/hub?match=bad"))[0], 400);
  assert.equal("seat" in (await call("p2", "GET", "/hub"))[1], false, "without ?match the answer is unchanged");

  // Off the queue, its hold lets go; the set now first becomes on deck.
  [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/0`, { queue: [d.id] });
  assert.equal(status, 200, JSON.stringify(body));
  const [gone, now] = [await setOf(c.id), await setOf(d.id)];
  assert.deepEqual([gone.on_deck, gone.queue_hold, gone.start_held], [undefined, undefined, undefined]);
  assert.deepEqual([now.on_deck, now.queue_hold, now.start_held], [true, undefined, true]);
});

test("a playing streamer's own set joins the end of their table's queue once; never for one who streams only", async () => {
  const { id, round1: [a, b, c], setOf, table } = await event("Own sets");
  const player = c.entries[0];
  const discord = discordOf(player);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord, kind: "watches" } }))[0], 400);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: discord }))[0], 200);
  assert.equal((await table(1)).streamer.kind, "stream_only");
  assert.equal((await table(1)).set, null, "a streamer who streams only gets nothing by themself");
  await call("org", "POST", `/tournaments/${id}/streams/1/items`, { item: a.id });
  await call("org", "POST", `/tournaments/${id}/streams/1/items`, { item: b.id });
  // The same streamer on the same table changes kind, no 409.
  const [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord, kind: "plays" } });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.set, body.queue, body.streamer.kind], [a.id, [b.id, c.id], "plays"]);
  assert.deepEqual([(await setOf(c.id)).auto_table, (await setOf(c.id)).queue_hold], [1, true]);
  // Moved away by the organizer, then taken off: never queued again.
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/1/move`, { item: c.id, to: 0 }))[1].set, c.id);
  const moved = await setOf(c.id);
  assert.deepEqual([moved.queue_hold, moved.start_held, typeof moved.release_at], [undefined, true, "string"], "on the table, its hold lets go after the break");
  await call("org", "PUT", `/tournaments/${id}/streams/0`, { set: null });
  assert.deepEqual([(await table(0)).set, (await table(1)).queue], [null, [b.id]]);
  // Only an entrant plays.
  await call("p2", "GET", `/tournaments/${id}/hub`);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: { discord: discordId(1), kind: "plays" } }))[1].error, "only an entrant plays");
});

test("a playing streamer's own set with its Ember match but no game yet still joins their table", async () => {
  const { id, round1: [a], underway, table } = await event("Made match");
  await underway(a.id, "emt_made-a");
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordOf(a.entries[0]), kind: "plays" } });
  assert.equal((await table(1)).set, a.id);
});

test("two playing streamers in one set: the lower table takes it", async () => {
  const { id, round1: [a, b], setOf, decide, table } = await event("Both play");
  // a's and b's first players meet in round 2; table 4 plays a's, table 3 b's.
  const [x, y] = [a.entries[0], b.entries[0]];
  await call("org", "PUT", `/tournaments/${id}/streams/3`, { streamer: { discord: discordOf(x), kind: "plays" } });
  await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: { discord: discordOf(y), kind: "plays" } });
  assert.deepEqual([(await table(3)).set, (await table(2)).set], [a.id, b.id]);
  await decide(a, "emt_both-a");
  await decide(b, "emt_both-b");
  const next = (await call("org", "GET", `/tournaments/${id}`))[1].sets.find((s: any) => s.round === 2 && s.entries.includes(x) && s.entries.includes(y));
  assert.ok(next, "round 2 holds both");
  assert.equal((await setOf(next.id)).auto_table, 2);
  assert.deepEqual([(await table(2)).set, (await table(3)).set], [next.id, null]);
});

test("move between tables: organizers only, never what started, a full table changes nothing, a replay stays once", async () => {
  const { id, round1: [a, b, c, d], setOf, underway, decide, table } = await event("Move");
  await decide(a, "emt_move-a");
  await decide(b, "emt_move-b");
  const streamer = discordOf(c.entries[0]);
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer });
  await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: discordOf(c.entries[1]) });
  const games = (set: string) => [`replay:${set}`, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => `replay:${set}:${g}`)];
  const full = [...games(a.id).slice(1), `replay:${b.id}`, `replay:${b.id}:1`, `replay:${b.id}:2`];
  assert.equal(full.length, 12);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { set: `replay:${a.id}`, queue: full }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/0`, { set: c.id, queue: [d.id, `replay:${b.id}:3`, `replay:${b.id}`] }))[0], 200);

  const move = (token: string, item: string, to: number, from = 0) => call(token, "POST", `/tournaments/${id}/streams/${from}/move`, { item, to });
  assert.equal((await move(tokenOf(c.entries[0]), d.id, 1))[0], 403, "a streamer does not move");
  assert.equal((await move("org", d.id, 0))[0], 400, "to another table");
  assert.equal((await move("org", d.id, 3))[0], 404, "no table 4");
  assert.equal((await move("org", c.id, 2))[1].error, "it has started");
  assert.equal((await move("org", a.id, 2))[0], 404, "not queued here");
  assert.equal((await move("org", d.id, 1))[1].error, "queue full");
  assert.deepEqual((await table(0)).queue, [d.id, `replay:${b.id}:3`, `replay:${b.id}`], "nothing changed");
  // A replay already on the target stays there once.
  let [status, body] = await move("org", `replay:${b.id}`, 1);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.queue.filter((each: string) => each === `replay:${b.id}`).length, 1);
  assert.deepEqual((await table(0)).queue, [d.id, `replay:${b.id}:3`]);
  // An empty table takes a replay at once, a live set goes on deck behind it.
  assert.equal((await move("org", `replay:${b.id}:3`, 2))[1].set, `replay:${b.id}:3`);
  [status, body] = await move("org", d.id, 2);
  assert.deepEqual([status, body.n, body.queue], [200, 2, [d.id]]);
  assert.equal((await setOf(d.id)).on_deck, true);
  // Its Ember match made but no game played yet: it has not started.
  await underway(d.id, "emt_move-d");
  [status, body] = await move("org", d.id, 0, 2);
  assert.deepEqual([status, body.queue], [200, [d.id]], JSON.stringify(body));
  // A game played (read from the bridge by the overlay): it has.
  bridge.matches.set("emt_move-d", { participants: [], attempts: [{ attempt_id: "g1", seq: 1, outcome: "p1_win", state: "accepted" }] });
  await call("", "GET", `/tournaments/${id}/overlay?set=${d.id}`);
  assert.equal((await setOf(d.id)).live_games?.length, 1);
  assert.equal((await move("org", d.id, 2))[1].error, "it has started");
});

test("a table without its streamer: streamer_here, play off stream lets go of the hold, move all at once", async () => {
  const { id, round1: [a, b, c, d], setOf, table } = await event("Away");
  const streamer = tokenOf(d.entries[0]);
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: discordOf(d.entries[0]) });
  await call("org", "PUT", `/tournaments/${id}/streams/2`, { streamer: discordOf(d.entries[1]) });
  await call(tokenOf(d.entries[1]), "GET", `/tournaments/${id}/hub`);
  const here = async () => (await call("org", "GET", `/tournaments/${id}/hub`))[1].streams.map((s: any) => [s.n, s.streamer_here]);
  assert.deepEqual(await here(), [[0, true], [1, false], [2, true]], "table 1 always; table 2's streamer has not read the hub");
  await call(streamer, "GET", `/tournaments/${id}/hub`);
  assert.deepEqual(await here(), [[0, true], [1, true], [2, true]]);
  // Move to table 3: every queued live set at once, in order; the one on the table stays.
  assert.equal((await call("org", "PUT", `/tournaments/${id}/streams/1`, { set: a.id, queue: [b.id, c.id] }))[0], 200);
  let [status, body] = await call("org", "POST", `/tournaments/${id}/streams/1/move`, { items: [b.id, c.id], to: 2 });
  assert.deepEqual([status, body.set, body.queue], [200, b.id, [c.id]], JSON.stringify(body));
  assert.equal((await call("org", "POST", `/tournaments/${id}/streams/2/move`, { items: [c.id, a.id], to: 1 }))[0], 404, "all or none");
  assert.deepEqual((await table(2)).queue, [c.id]);
  // Play off stream: the set on table 3, held after the table moved on to it, is let go once off every table.
  assert.equal((await setOf(b.id)).start_held, true);
  [status, body] = await call("org", "PUT", `/tournaments/${id}/streams/2`, { set: null, queue: [] });
  assert.deepEqual([status, body.set, body.queue], [200, null, []]);
  for (const set of [b, c]) {
    const now = await setOf(set.id);
    assert.deepEqual([now.start_held, now.release_at, now.on_deck, now.queue_hold], [undefined, undefined, undefined, undefined], set.id);
  }
});

test("match links in the JSON for a set's own fighters and the staff only", async () => {
  const { id, round1: [a, b], underway } = await event("Links");
  await underway(a.id, "emt_links-a");
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: discordOf(b.entries[1]) });
  const url = "https://embernetplay.link/m#brg_t1/emt_links-a";
  const link = async (token: string) => (await call(token, "GET", `/tournaments/${id}`))[1].sets.find((s: any) => s.id === a.id).play_url;
  assert.equal(await link(""), undefined, "signed out");
  assert.equal(await link(tokenOf(b.entries[0])), undefined, "another entrant");
  assert.equal(await link(tokenOf(a.entries[1])), url, "its fighter");
  assert.equal(await link("org"), url, "its organizer");
  assert.equal(await link(tokenOf(b.entries[1])), url, "a streamer");
  const hub = async (token: string) => (await call(token, "GET", `/tournaments/${id}/hub`))[1].tournament.sets.find((s: any) => s.id === a.id).play_url;
  assert.deepEqual([await hub(tokenOf(a.entries[0])), await hub(tokenOf(b.entries[0]))], [url, undefined]);
});

test("watch-next: a playing streamer's own set is theirs to play, not to watch", async () => {
  const { id, round1: [a], underway } = await event("Mine");
  const player = a.entries[0];
  await call("org", "PUT", `/tournaments/${id}/streams/1`, { streamer: { discord: discordOf(player), kind: "plays" } });
  await underway(a.id, "emt_mine-a");
  bridge.asked.length = 0;
  assert.deepEqual((await call(tokenOf(player), "POST", `/tournaments/${id}/watch-next`, { after: "x", stream: 1 }))[1], { match_id: "emt_mine-a", set: a.id, item: a.id, mine: true });
  assert.deepEqual(bridge.asked, [], "no watch grant for their own set");
  assert.equal((await call("org", "POST", `/tournaments/${id}/watch-next`, { after: "x", stream: 1 }))[1].mine, false);
  assert.equal(bridge.asked.length, 1);
});
