// The stream's overlay data and the organizers' stream set: its shape, that
// nothing private leaks, the ETag, the live per-game score from the bridge
// (a game in review counts for no one) and the queue moving up.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `40000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
/** 1 organizes; 2 to 9 play. */
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
let clock = Date.parse("2026-12-06T18:00:00Z");
/** The bridge's matches, by ID, and how often each was read. */
const matches = new Map<string, object>();
const reads = new Map<string, number>();
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 9).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch(id: string) {
    reads.set(id, (reads.get(id) ?? 0) + 1);
    return matches.get(id) ?? {};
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
  dir = mkdtempSync(join(tmpdir(), "bracket-site-overlay-"));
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

async function call(token: string | null, method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<[number, any, Headers]> {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null, response.headers];
}

/** A tournament of players `players`, signed up in that order, started. */
async function event(title: string, players: number[], extra: object = {}): Promise<string> {
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2, ...extra });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
  for (const n of players) assert.equal((await call(`p${n}`, "POST", `/tournaments/${made.id}/entrants`, {}))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${made.id}/state`, { action: "start" }))[0], 200);
  return made.id;
}

/** A request as ember-brackets makes it. */
const connector = (id: string, path: string, body: object, key?: string) =>
  call("connector", "POST", `/tournaments/${id}/ember${path}`, body, { "ember-brackets-contract": "1", ...(key ? { "idempotency-key": key } : {}) });
const sets = async (id: string) => (await call(null, "GET", `/tournaments/${id}`))[1].sets as { id: string; entries: [string, string] }[];
const overlay = async (id: string, query = "", headers: Record<string, string> = {}) => call(null, "GET", `/tournaments/${id}/overlay${query}`, undefined, headers);
/** Reports `setId` won 2-0 by its first entry. */
async function win(id: string, setId: string, key: string): Promise<void> {
  const [a, b] = (await sets(id)).find((each) => each.id === setId)!.entries;
  const [status] = await connector(id, `/sets/${setId}/report`, { winner: a, scores: [{ entry: a, games: 2 }, { entry: b, games: 0 }], games: [a, a] }, key);
  assert.equal(status, 200);
}

test("the overlay has the contract's shape and nothing private", async () => {
  const id = await event("Shape", [2, 3, 4, 5]);
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { discord_webhook: `https://discord.com/api/webhooks/${discordId(9)}/secret-token` }))[0], 200);
  const [status, body, headers] = await overlay(id);
  assert.equal(status, 200);
  assert.equal(headers.get("etag"), `"${body.version}"`);
  assert.deepEqual(Object.keys(body).sort(), ["bracket", "casters", "feed", "podium", "queue", "set", "standings", "tournament", "version"]);
  assert.deepEqual(body.tournament, { id, title: "Shape", format: "single", state: "live", games_to_win: 2, team: null });
  assert.deepEqual([body.set, body.casters, body.standings, body.podium], [null, [], null, null], "nothing on stream, nothing being played");
  // Both first round sets are about to start.
  assert.deepEqual(body.queue.map((each: { id: string }) => each.id), ["r1-1", "r1-2"]);
  const first = body.queue[0];
  assert.deepEqual(Object.keys(first).sort(), ["games", "games_to_win", "id", "players", "round_label", "state"]);
  assert.deepEqual([first.round_label, first.state, first.games_to_win, first.games], ["Semifinals", "waiting", 2, []]);
  assert.deepEqual(first.players[0], { name: "Player 2", seed: 1, score: 0, characters: [], winner: false });
  assert.deepEqual(body.bracket.rounds.map((round: { label: string; sets: unknown[] }) => [round.label, round.sets.length]), [["Semifinals", 2], ["Final", 1]]);
  assert.deepEqual(body.bracket.rounds[1].sets[0].players.map((each: { name: string; seed: null }) => [each.name, each.seed]), [["TBD", null], ["TBD", null]]);
  assert.ok(body.feed.length > 0 && body.feed.length <= 10);
  for (const item of body.feed) assert.deepEqual(Object.keys(item).sort(), ["at", "kind", "n", "text"]);
  // No Discord ID, Ember ID, match, webhook or key that would name one.
  const json = JSON.stringify(body);
  assert.doesNotMatch(json, /\d{17,20}|emb1_|emt_|webhook|secret-token/);
  const keys = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) keys.add(key), walk(inner);
  };
  walk(body);
  for (const key of keys) assert.doesNotMatch(key, /discord|ember|webhook|mention|match|organizer/i, key);
  assert.equal((await overlay(id, "?set=r9-9"))[0], 404);
  assert.equal((await overlay("nope"))[0], 404);
});

test("the score moves per game from the bridge; a game in review counts for no one; the same version is 304", async () => {
  const id = await event("Live", [2, 3, 4, 5]);
  const [a, b] = (await sets(id)).find((each) => each.id === "r1-1")!.entries;
  // The bridge's P1 is the set's second entry.
  matches.set("emt_live1", {
    participants: [{ slot: 0, ember_id: b }, { slot: 1, ember_id: a }],
    attempts: [
      { attempt_id: "a2", seq: 2, outcome: null, state: "review" },
      { attempt_id: "a1", seq: 1, outcome: "p1_win", state: "accepted", facts: { fighters: [{ character: "RYU", costume: 0, color: 0 }, { character: "KEN", costume: 0, color: 1 }], rounds: [] } },
      { attempt_id: "a3", seq: 3, outcome: null, state: "permitted" },
    ],
  });
  assert.equal((await connector(id, "/sets/r1-1/underway", { ember_match: "emt_live1" }))[0], 204);
  let [, body, headers] = await overlay(id);
  assert.equal(body.set.id, "r1-1", "the first set being played, with no stream set");
  assert.equal(body.set.state, "review");
  assert.deepEqual(body.set.games, [
    { winner: 1, characters: ["KEN", "RYU"], review: false },
    { winner: null, characters: [null, null], review: true },
  ]);
  assert.deepEqual(body.set.players.map((each: { score: number; characters: string[] }) => [each.score, each.characters]), [[0, ["KEN"]], [1, ["RYU"]]]);
  assert.ok(!body.queue.some((each: { id: string }) => each.id === "r1-1"));
  const etag = headers.get("etag")!;
  const [unchanged, empty] = await overlay(id, "", { "if-none-match": etag });
  assert.deepEqual([unchanged, empty], [304, null]);
  assert.equal(reads.get("emt_live1"), 1, "read once within its refresh time");
  // The organizer decides the game in review for the set's first entry.
  matches.set("emt_live1", { participants: [{ slot: 0, ember_id: b }, { slot: 1, ember_id: a }], attempts: [
    { attempt_id: "a1", seq: 1, outcome: "p1_win", state: "accepted" },
    { attempt_id: "a2", seq: 2, outcome: "p2_win", state: "accepted" },
  ] });
  clock += 3000;
  [, body, headers] = await overlay(id, "", { "if-none-match": etag });
  assert.notEqual(headers.get("etag"), etag);
  assert.equal(body.set.state, "live");
  assert.deepEqual(body.set.players.map((each: { score: number }) => each.score), [1, 1]);
  // The site's own page shows the same games.
  const kept = (await sets(id)).find((each) => each.id === "r1-1") as unknown as { live_games: unknown[] };
  assert.equal(kept.live_games.length, 2);
  // Decided: the report's score stands, not the live one.
  await win(id, "r1-1", "k-live-1");
  [, body] = await overlay(id, "?set=r1-1");
  assert.equal(body.set.state, "done");
  assert.deepEqual(body.set.players.map((each: { score: number; winner: boolean }) => [each.score, each.winner]), [[2, true], [0, false]]);
});

test("only its organizers set the stream; unknown sets are 400; the queue moves up as sets finish", async () => {
  const id = await event("Stream", [2, 3, 4, 5]);
  const put = (token: string | null, body: object) => call(token, "PUT", `/tournaments/${id}/stream`, body);
  assert.equal((await put(null, { set: "r1-1" }))[0], 401);
  assert.equal((await put("p2", { set: "r1-1" }))[0], 403);
  assert.equal((await put("org", { set: "r7-1" }))[0], 400);
  assert.equal((await put("org", { queue: ["r1-1", "nope"] }))[0], 400);
  assert.equal((await put("org", { queue: Array(9).fill("r1-1") }))[0], 400);
  assert.equal((await put("org", { casters: ["x".repeat(41)] }))[0], 400);
  assert.equal((await put("org", { casters: ["a", "b", "c", "d", "e"] }))[0], 400);
  assert.equal((await put("org", { casters: [""] }))[0], 400);
  const [status, stream] = await put("org", { set: "r1-1", queue: ["r1-1", "r1-2", "r2-1", "r1-2"], casters: [" Caster One ", "Caster Two"] });
  assert.equal(status, 200);
  assert.deepEqual(stream, { set: "r1-1", queue: ["r1-2", "r2-1"], casters: ["Caster One", "Caster Two"] });
  assert.deepEqual((await put("org", { casters: ["Solo"] }))[1], { set: "r1-1", queue: ["r1-2", "r2-1"], casters: ["Solo"] }, "a field left out stays");
  let [, body] = await overlay(id);
  assert.deepEqual([body.set.id, body.queue.map((each: { id: string }) => each.id), body.casters], ["r1-1", ["r1-2", "r2-1"], ["Solo"]]);
  // The stream set is decided: the next queued moves up.
  await win(id, "r1-1", "k-stream-1");
  assert.deepEqual((await call(null, "GET", `/tournaments/${id}`))[1].stream, { set: "r1-2", queue: ["r2-1"], casters: ["Solo"] });
  assert.equal((await put("org", { queue: ["r1-1"] }))[0], 409, "a decided set");
  // A queued set decided off stream leaves the queue too.
  await win(id, "r1-2", "k-stream-2");
  [, body] = await overlay(id);
  assert.deepEqual([body.set.id, body.set.round_label, body.queue.map((each: { id: string }) => each.id)], ["r2-1", "Final", []]);
  await win(id, "r2-1", "k-stream-3");
  [, body] = await overlay(id);
  assert.equal(body.tournament.state, "finished");
  assert.equal(body.set, null);
  assert.deepEqual(body.podium.map((each: { place: number }) => each.place), [1, 2, 3, 3]);
  assert.deepEqual((await call(null, "GET", `/tournaments/${id}`))[1].stream.set, null);
});

test("Swiss standings, a double cut's labels and a reset that clears the stream", async () => {
  const id = await event("Swiss", [2, 3, 4, 5], { format: "swiss", group_rule: { rounds: 2, pools: 1, cut: 4, cut_format: "double" } });
  let [, body] = await overlay(id);
  assert.equal(body.bracket, null, "no cut yet");
  assert.deepEqual(Object.keys(body.standings[0]).sort(), ["buchholz", "losses", "name", "points", "pool", "rank", "wins"]);
  assert.deepEqual(body.standings.map((row: { rank: number }) => row.rank), [1, 2, 3, 4]);
  assert.equal(body.queue[0].round_label, "Swiss round 1");
  for (const round of [1, 2]) for (const set of (await sets(id)).filter((each) => each.id.startsWith(`s${round}-`))) await win(id, set.id, `k-${set.id}`);
  [, body] = await overlay(id);
  assert.equal(body.standings[0].points, 2);
  assert.equal(typeof body.standings[0].buchholz, "number");
  assert.deepEqual(body.bracket.rounds.map((round: { label: string }) => round.label), ["Winners semifinals", "Winners final", "Losers semifinal", "Losers final", "Grand final"]);
  assert.equal(body.queue[0].round_label, "Winners semifinals");

  const reset = await event("Reset", [2, 3, 4, 5]);
  assert.equal((await call("org", "PUT", `/tournaments/${reset}/stream`, { set: "r1-1", queue: ["r1-2"], casters: ["Kept"] }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${reset}/state`, { action: "reset" }))[0], 200);
  assert.deepEqual((await call(null, "GET", `/tournaments/${reset}`))[1].stream, { set: null, queue: [], casters: ["Kept"] });
});

test("a team event: ties by team name until their legs begin, a leg on stream, the teams' podium", async () => {
  assert.equal((await call("org", "POST", "/teams", { id: "ov-alpha", name: "Alpha", tag: "ALP", members: [{ discord: discordId(2), name: "Two" }, { discord: discordId(5), name: "Five" }] }))[0], 201);
  assert.equal((await call("p3", "POST", "/teams", { id: "ov-beta", name: "Beta" }))[0], 201);
  assert.equal((await call("p3", "POST", "/teams/ov-beta/members", { discord: discordId(4), name: "Four" }))[0], 201);
  const [, made] = await call("org", "POST", "/tournaments", { title: "Crew", team: { size: 2, mode: "crew" } });
  const id = made.id as string;
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${id}/state`, { action });
  assert.equal((await call("p3", "POST", `/tournaments/${id}/teams`, { team: "ov-beta" }))[0], 201);
  assert.equal((await call("org", "POST", `/tournaments/${id}/teams`, { team: "ov-alpha" }))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);
  let [, body] = await overlay(id);
  assert.deepEqual(body.tournament.team, { size: 2, mode: "crew" });
  assert.deepEqual(body.queue.map((each: { id: string; players: { name: string; seed: number }[] }) => [each.id, each.players.map((one) => [one.name, one.seed])]), [["r1-1", [["Beta", 1], ["[ALP] Alpha", 2]]]]);
  assert.equal((await call("p3", "PUT", `/tournaments/${id}/ties/r1-1/order`, { order: [discordId(4), discordId(3)] }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/ties/r1-1/order`, { order: [discordId(2), discordId(5)] }))[0], 200);
  assert.deepEqual((await call("org", "PUT", `/tournaments/${id}/stream`, { set: "r1-1-g1" }))[1].set, "r1-1-g1");
  [, body] = await overlay(id);
  assert.deepEqual([body.set.id, body.set.players.map((one: { name: string }) => one.name), body.queue], ["r1-1-g1", ["Four", "Two"], []]);
  const leg = (legId: string, winner: number, loser: number) =>
    connector(id, `/sets/${legId}/report`, { winner: emberId(winner), scores: [{ entry: emberId(winner), games: 2 }, { entry: emberId(loser), games: 1 }] }, `ov-${legId}`);
  assert.equal((await leg("r1-1-g1", 2, 4))[0], 200);
  assert.equal((await leg("r1-1-g2", 2, 3))[0], 200);
  [, body] = await overlay(id);
  assert.deepEqual([body.tournament.state, body.set, body.podium], ["finished", null, [{ place: 1, name: "[ALP] Alpha" }, { place: 2, name: "Beta" }]]);
});

test("a tie on stream scores from its legs: players left standing in a crew battle", async () => {
  assert.equal((await call("org", "POST", "/teams", { id: "ov-gamma", name: "Gamma", members: [{ discord: discordId(6), name: "Six" }, { discord: discordId(9), name: "Nine" }] }))[0], 201);
  assert.equal((await call("p7", "POST", "/teams", { id: "ov-delta", name: "Delta" }))[0], 201);
  assert.equal((await call("p7", "POST", "/teams/ov-delta/members", { discord: discordId(8), name: "Eight" }))[0], 201);
  const [, made] = await call("org", "POST", "/tournaments", { title: "Crew tie", team: { size: 2, mode: "crew" } });
  const id = made.id as string;
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${id}/state`, { action });
  assert.equal((await call("p7", "POST", `/tournaments/${id}/teams`, { team: "ov-delta" }))[0], 201);
  assert.equal((await call("org", "POST", `/tournaments/${id}/teams`, { team: "ov-gamma" }))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" }))[0], 200);
  assert.equal((await call("p7", "PUT", `/tournaments/${id}/ties/r1-1/order`, { order: [discordId(8), discordId(7)] }))[0], 200);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/ties/r1-1/order`, { order: [discordId(6), discordId(9)] }))[0], 200);
  // What the desk sends: the tie itself, not a leg.
  assert.equal((await call("org", "PUT", `/tournaments/${id}/stream`, { set: "r1-1" }))[0], 200);
  const shown = async () => {
    const [, body] = await overlay(id);
    return [body.set.id, body.set.state, body.set.players.map((one: { name: string; score: number }) => [one.name, one.score])];
  };
  assert.deepEqual(await shown(), ["r1-1", "waiting", [["Delta", 2], ["Gamma", 2]]], "both crews whole before a leg starts");
  assert.equal((await connector(id, "/sets/r1-1-g1/underway", { ember_match: "emt_tie1" }))[0], 204);
  assert.deepEqual(await shown(), ["r1-1", "live", [["Delta", 2], ["Gamma", 2]]]);
  const leg = (legId: string, winner: number, loser: number) =>
    connector(id, `/sets/${legId}/report`, { winner: emberId(winner), scores: [{ entry: emberId(winner), games: 2 }, { entry: emberId(loser), games: 1 }] }, `ov-${legId}`);
  assert.equal((await leg("r1-1-g1", 6, 8))[0], 200);
  assert.deepEqual(await shown(), ["r1-1", "live", [["Delta", 1], ["Gamma", 2]]], "Delta lost a player");
  assert.equal((await leg("r1-1-g2", 6, 7))[0], 200);
  const [, body] = await overlay(id, "?set=r1-1");
  assert.equal(body.set.state, "done");
  assert.deepEqual(body.set.players.map((one: { score: number; winner: boolean }) => [one.score, one.winner]), [[0, false], [2, true]]);
});

test("a round robin's pools keep their own ranks, each row named by its pool", async () => {
  const id = await event("Pools", [2, 3, 4, 5, 6, 7, 8, 9], { format: "round_robin", group_rule: { pools: 2 } });
  const [, table] = await call(null, "GET", `/tournaments/${id}/standings`);
  const [, body] = await overlay(id);
  const rows = body.standings as { rank: number; name: string; pool: string | null }[];
  assert.deepEqual(rows.map((row) => [row.pool, row.rank, row.name]), [
    ...table.pools[0].map((row: { name: string }, i: number) => ["A", i + 1, row.name]),
    ...table.pools[1].map((row: { name: string }, i: number) => ["B", i + 1, row.name]),
  ]);
  const one = await event("One pool", [2, 3, 4, 5], { format: "round_robin" });
  assert.deepEqual((await overlay(one))[1].standings.map((row: { rank: number; pool: string | null }) => [row.rank, row.pool]), [[1, null], [2, null], [3, null], [4, null]]);
});
