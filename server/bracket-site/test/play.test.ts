// Running a live tournament from the desk: no-shows, disqualification and
// withdrawal as walkovers, check-in by an organizer, the seed order, what
// needs the organizers now, and the rules text.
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
  dir = mkdtempSync(join(tmpdir(), "bracket-site-play-"));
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
const feed = async (id: string) => (await call("org", "GET", `/tournaments/${id}/feed`))[1].items.map((item: { text: string }) => item.text);

test("a no-show gives the set away unplayed and only that set; the feed says why", async () => {
  const id = await event("No-show", [2, 3, 4, 5], {}, ["start"]);
  const [, live] = await call("org", "GET", `/tournaments/${id}`);
  const first = setOf(live, 1, 0);
  const [a, b] = first.entries;
  assert.equal((await call("p2", "POST", `/tournaments/${id}/sets/${first.id}/forfeit`, { winner: a, why: "no_show" }))[0], 403, "players may not");
  assert.equal((await call("org", "POST", `/tournaments/${id}/sets/${first.id}/forfeit`, { winner: a, why: "late" }))[0], 400);
  const [status, after] = await call("org", "POST", `/tournaments/${id}/sets/${first.id}/forfeit`, { winner: a, why: "no_show" });
  assert.equal(status, 200, JSON.stringify(after));
  const done = setOf(after, 1, 0);
  assert.deepEqual([done.winner, done.scores, done.forfeit], [a, null, "no_show"]);
  assert.equal(setOf(after, 2, 0).entries[0], a, "the winner goes on");
  assert.equal(after.entrants.find((e: any) => e.ember_id === b).out, undefined, "a no-show is out of this set only, not the event");
  assert.ok((await feed(id)).some((line: string) => line.endsWith(`did not show.`)));
});

test("a disqualified player's sets left are walkovers, down the losers side too, and the event still finishes", async () => {
  const id = await event("DQ", [2, 3, 4, 5], { format: "double" }, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const first = setOf(t, 1, 0);
  const [a, b] = first.entries;
  const discordOf = (ember: string) => t.entrants.find((e: any) => e.ember_id === ember).discord;
  // b is disqualified while their first set is open: it goes to a, and b's losers set is a walkover when it opens.
  const [status, after] = await call("org", "POST", `/tournaments/${id}/entrants/${discordOf(b)}/dq`, { reason: "slurs in chat" });
  assert.equal(status, 200, JSON.stringify(after));
  t = after;
  assert.deepEqual([setOf(t, 1, 0).winner, setOf(t, 1, 0).forfeit], [a, "dq"]);
  assert.equal(t.entrants.find((e: any) => e.ember_id === b).out.note, "slurs in chat");
  // Play the rest; every set b would reach is given away without them.
  for (let guard = 0; guard < 10 && t.state === "live"; guard++) {
    const open = t.sets.find((s: any) => s.status === "open");
    const [x, y] = open.entries;
    [, t] = await call("org", "POST", `/tournaments/${id}/sets/${open.id}/result`, { winner: x, scores: { [x]: 2, [y]: 0 } });
  }
  assert.equal(t.state, "finished");
  assert.ok(t.sets.every((s: any) => !s.entries.includes(b) || s.winner !== b), "b won nothing");
  assert.ok((await feed(id)).some((line: string) => line.includes("is disqualified: slurs in chat.")));
});

test("a player who leaves a live event withdraws: their open set is a walkover", async () => {
  const id = await event("Withdraw", [2, 3, 4, 5], {}, ["start"]);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  const mine = t.sets.find((s: any) => s.entries.includes(emberId(3)));
  assert.equal((await call("p3", "DELETE", `/tournaments/${id}/entrants/${discordId(3)}`))[0], 204);
  const [, after] = await call("org", "GET", `/tournaments/${id}`);
  const set = after.sets.find((s: any) => s.id === mine.id);
  assert.deepEqual([set.forfeit, set.winner !== emberId(3)], ["withdrew", true]);
  assert.equal(after.entrants.find((e: any) => e.discord === discordId(3)).out.why, "withdrew");
  assert.equal((await call("p4", "DELETE", `/tournaments/${id}/entrants/${discordId(2)}`))[0], 403, "not someone else");
});

test("organizers check players in and out; a player only themself", async () => {
  const id = await event("Check-in", [2, 3, 4], { check_in: true }, ["open_check_in"]);
  assert.equal((await call("p2", "POST", `/tournaments/${id}/check-in`, { discord: discordId(3) }))[0], 403);
  assert.equal((await call("p2", "POST", `/tournaments/${id}/check-in`, {}))[0], 200);
  assert.equal((await call("org", "POST", `/tournaments/${id}/check-in`, { discord: discordId(3) }))[0], 200);
  assert.equal((await call("org", "POST", `/tournaments/${id}/check-in`, { discord: discordId(2), checked_in: false }))[0], 200);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  assert.deepEqual(t.entrants.map((e: any) => e.checked_in), [false, true, false]);
  const [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.deepEqual(attention.not_checked_in, ["Player 2", "Player 4"]);
});

test("the organizers' order is the seeding", async () => {
  const id = await event("Seeds", [2, 3, 4, 5], {}, []);
  const order = [5, 4, 3, 2].map(discordId);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/entrants/order`, { order: order.slice(1) }))[0], 422, "every entrant once");
  assert.equal((await call("org", "PUT", `/tournaments/${id}/entrants/order`, { order }))[0], 200);
  const [, t] = await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" });
  // Seed 1 (player 5) meets seed 4 (player 2) first.
  assert.deepEqual(setOf(t, 1, 0).entries, [emberId(5), emberId(2)]);
  assert.equal((await call("org", "PUT", `/tournaments/${id}/entrants/order`, { order }))[0], 409, "fixed once live");
});

test("what needs the organizers: a game in review, a set nobody started, a held set", async () => {
  const id = await event("Attention", [2, 3, 4, 5], {}, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const [first, second] = [setOf(t, 1, 0), setOf(t, 1, 1)];
  // The connector started the first set's match; one of its games waits for a decision.
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${first.id}/underway`, { ember_match: "emt_review" });
  matches.set("emt_review", { attempts: [{ attempt_id: "a1", seq: 1, state: "review" }] });
  let [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.deepEqual(attention.sets.map((each: any) => [each.set, each.reason]), [[first.id, "review"]]);
  // Eleven minutes on, the second set has not started: most likely a no-show.
  clock += 11 * 60_000;
  [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.deepEqual(attention.sets.map((each: any) => [each.set, each.reason]), [[first.id, "review"], [second.id, "waiting"]]);
  await call("org", "POST", `/tournaments/${id}/sets/${second.id}/hold`, { held: true });
  [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.deepEqual(attention.sets.map((each: any) => each.reason), ["review", "held"]);
  assert.equal((await call("p2", "GET", `/tournaments/${id}/attention`))[0], 403);
});

test("players with no Ember account are named before the start, and in the feed when the bracket leaves them out", async () => {
  const id = await event("Unlinked", [2, 3, 9], {}, []);
  const [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.deepEqual(attention.unlinked, ["Player 9"]);
  await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" });
  assert.ok((await feed(id)).includes("Not in the bracket, no Ember account linked to their Discord: Player 9."));
});

test("the rules text: set before the event, shown on its page, kept short, and fixed once it is live", async () => {
  const id = await event("Rules", [2, 3], {}, []);
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { description: "x".repeat(4001) }))[0], 400);
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { description: "  FT2, random stage.\nNo Akuma.  " }))[0], 200);
  await call("org", "PUT", `/tournaments/${id}/state`, { action: "start" });
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { description: "Akuma allowed." }))[0], 409, "players play by the rules they signed up for");
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { title: "Renamed" }))[0], 409, "the rest is fixed once live");
  assert.equal((await call("org", "PATCH", `/tournaments/${id}`, { discord_webhook: null }))[0], 200, "its Discord channel may still change");
  const html = await (await fetch(`${base}/t/${id}`)).text();
  assert.match(html, /FT2, random stage\.\nNo Akuma\./);
});

test("a set under way is held for the stream on the bridge, and its organizer may watch it", async () => {
  const id = await event("Stream", [2, 3], {}, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const set = setOf(t, 1, 0);
  assert.equal((await call("org", "POST", `/tournaments/${id}/sets/${set.id}/watch`))[0], 409, "no Ember match yet");
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${set.id}/underway`, { ember_match: "emt_stream" });
  bridge.asked.length = 0;
  let [status, body] = await call("org", "POST", `/tournaments/${id}/sets/${set.id}/hold`, { held: true });
  assert.equal(status, 200, JSON.stringify(body));
  t = body;
  assert.equal(setOf(t, 1, 0).start_held, true);
  assert.notEqual(setOf(t, 1, 0).held, true, "the connector still sees the set open");
  [, body] = await call("org", "POST", `/tournaments/${id}/sets/${set.id}/hold`, { held: false });
  assert.equal(setOf(body, 1, 0).start_held, undefined);
  [status, body] = await call("org", "POST", `/tournaments/${id}/sets/${set.id}/watch`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body, { match_id: "emt_stream", ember_id: emberId(1) });
  assert.deepEqual(bridge.asked, ["hold emt_stream true", "hold emt_stream false", `watch emt_stream ${emberId(1)}`]);
  assert.equal((await call("p2", "POST", `/tournaments/${id}/sets/${set.id}/watch`))[0], 403, "only its organizers");
});

test("the stream's next set waits ready on deck, and starts after the break once the stream set ends", async () => {
  const id = await event("On deck", [2, 3, 4, 5], {}, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const [live, next] = [setOf(t, 1, 0), setOf(t, 1, 1)];
  let [status, body] = await call("org", "PUT", `/tournaments/${id}/stream`, { set: live.id, queue: [next.id], break_secs: 30 });
  assert.equal(status, 200, JSON.stringify(body));
  [, t] = await call("org", "GET", `/tournaments/${id}`);
  assert.equal(setOf(t, 1, 1).start_held, true);
  assert.equal(setOf(t, 1, 1).on_deck, true);
  assert.equal(setOf(t, 1, 1).held, undefined, "the connector still makes its match");
  bridge.asked.length = 0;
  const contract = { "ember-brackets-contract": "1" };
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${live.id}/underway`, { ember_match: "emt_live" }, contract);
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${next.id}/underway`, { ember_match: "emt_deck" }, contract);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(bridge.asked, ["hold emt_deck true"]);
  // Held for the stream, it is not a set nobody started.
  clock += 11 * 60_000;
  const [, attention] = await call("org", "GET", `/tournaments/${id}/attention`);
  assert.ok(!attention.sets.some((each: any) => each.set === next.id && each.reason === "waiting"));
  // The stream set ends: the set on deck lets go after the 30 s break.
  const [a, b] = setOf(t, 1, 0).entries;
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${live.id}/report`, { winner: a, scores: [{ entry: a, games: 2 }, { entry: b, games: 0 }], games: [a, a] }, { ...contract, "idempotency-key": `deck-${id}` });
  await new Promise((resolve) => setTimeout(resolve, 50));
  [, t] = await call("org", "GET", `/tournaments/${id}`);
  const moved = setOf(t, 1, 1);
  assert.equal(t.stream.set, next.id);
  assert.equal(moved.on_deck, undefined);
  assert.equal(Date.parse(moved.release_at) - Date.parse(new Date(clock).toISOString()) <= 30_000, true);
  assert.match(bridge.asked.at(-1)!, /^hold emt_deck true \d+$/);
  // The desk's Go lets it start at once.
  [, body] = await call("org", "POST", `/tournaments/${id}/sets/${next.id}/hold`, { held: false });
  assert.equal(setOf(body, 1, 1).start_held, undefined);
  assert.equal(bridge.asked.at(-1), "hold emt_deck false");
});

test("after a watched set ends, the organizer watches the stream's next set, or goes back to the desk", async () => {
  const id = await event("Follow", [2, 3, 4, 5], {}, ["start"]);
  const [, t] = await call("org", "GET", `/tournaments/${id}`);
  const [first, second] = [setOf(t, 1, 0), setOf(t, 1, 1)];
  await call("org", "PUT", `/tournaments/${id}/stream`, { set: first.id, queue: [second.id] });
  const contract = { "ember-brackets-contract": "1" };
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${first.id}/underway`, { ember_match: "emt_first" }, contract);
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${second.id}/underway`, { ember_match: "emt_second" }, contract);
  bridge.asked.length = 0;
  let [status, body] = await call("org", "POST", `/tournaments/${id}/watch-next`, { after: "emt_first" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body, { match_id: "emt_second", set: second.id, item: first.id, mine: false });
  assert.ok(bridge.asked.includes(`watch emt_second ${emberId(1)}`));
  [, body] = await call("org", "POST", `/tournaments/${id}/watch-next`, { after: "emt_second" });
  assert.deepEqual(body, { match_id: "emt_first", set: first.id, item: first.id, mine: false }, "the set on stream comes first");
  await call("org", "PUT", `/tournaments/${id}/stream`, { set: null, queue: [] });
  [, body] = await call("org", "POST", `/tournaments/${id}/watch-next`, { after: "emt_first" });
  assert.deepEqual(body, { match_id: null, set: null, item: null, mine: false });
  assert.equal((await call("p2", "POST", `/tournaments/${id}/watch-next`, { after: "x" }))[0], 403);
});

test("the desk fixes a set by hand: score, swap, reset to play again, and a disqualification", async () => {
  const id = await event("Fix", [2, 3, 4, 5], {}, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const first = setOf(t, 1, 0);
  const [a, b] = first.entries;
  const fix = (set: string, body: object, token = "org") => call(token, "POST", `/tournaments/${id}/sets/${set}/fix`, body);
  assert.equal((await fix(first.id, { action: "reset" }, "p2"))[0], 403, "players may not");
  assert.equal((await fix(first.id, { action: "undo" }))[0], 400);
  assert.equal((await fix(first.id, { action: "score", scores: { [a]: 1, [b]: 1 } }))[0], 422, "no level score");
  // An open set's score is its result; the winner goes on.
  let [status, body] = await fix(first.id, { action: "score", scores: { [a]: 0, [b]: 2 } });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([setOf(body, 1, 0).winner, setOf(body, 1, 0).scores, setOf(body, 2, 0).entries[0]], [b, [0, 2], b]);
  // A decided set's score, then its winner swapped: the next set follows.
  [, body] = await fix(first.id, { action: "score", scores: { [a]: 1, [b]: 2 } });
  assert.deepEqual(setOf(body, 1, 0).scores, [1, 2]);
  [, body] = await fix(first.id, { action: "swap", reason: "wrong side reported" });
  assert.deepEqual([setOf(body, 1, 0).winner, setOf(body, 1, 0).scores, setOf(body, 2, 0).entries[0]], [a, [2, 1], a]);
  // Reset: no result, its place in the next set emptied, and the connector told to play it again.
  [status, body] = await fix(first.id, { action: "reset" });
  assert.equal(status, 200, JSON.stringify(body));
  t = body;
  assert.deepEqual([setOf(t, 1, 0).winner, setOf(t, 1, 0).scores, setOf(t, 1, 0).status, setOf(t, 2, 0).entries[0]], [null, null, "open", null]);
  const contract = { "ember-brackets-contract": "1" };
  let [, listed] = await call("connector", "GET", `/tournaments/${id}/ember/sets/${first.id}`, undefined, contract);
  assert.equal(listed.set.replay, true);
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${first.id}/underway`, { ember_match: "emt_again" }, contract);
  [, listed] = await call("connector", "GET", `/tournaments/${id}/ember/sets/${first.id}`, undefined, contract);
  assert.equal(listed.set.replay, undefined, "once under way it is an ordinary set");
  // Reset while its match is played: the bridge ends that match first.
  matches.set("emt_again", { state: "running", revision: "7" });
  bridge.asked.length = 0;
  assert.equal((await fix(first.id, { action: "reset" }))[0], 200);
  assert.deepEqual(bridge.asked, ["cancel emt_again 7"]);
  // A set after it that has started holds the reset back.
  [, body] = await fix(first.id, { action: "score", scores: { [a]: 2, [b]: 0 } });
  const second = setOf(body, 1, 1);
  await fix(second.id, { action: "score", scores: { [second.entries[0]]: 2, [second.entries[1]]: 0 } });
  await call("connector", "POST", `/tournaments/${id}/ember/sets/${setOf(body, 2, 0).id}/underway`, { ember_match: "emt_final" }, contract);
  assert.equal((await fix(first.id, { action: "reset" }))[0], 409);
  // A disqualification: the final goes to the other player.
  [status, body] = await fix(setOf(body, 2, 0).id, { action: "dq", player: a });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.entrants.find((e: any) => e.ember_id === a).out.why, "dq");
  const lines = await feed(id);
  assert.ok(lines.some((line: string) => line.startsWith("Corrected:") && line.endsWith("wrong side reported")));
  assert.ok(lines.some((line: string) => line.includes("reset by the organizer")));
});
