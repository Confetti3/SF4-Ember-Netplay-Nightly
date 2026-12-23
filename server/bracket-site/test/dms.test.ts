// Private match messages (docs/design/BRACKET_SITE.md, "Private match
// messages"): a set called with its Ember match carries `dm` in the feed for
// the bot's notifier alone, a new attempt tells its players privately, and the
// notifier's report of a player it could not reach shows on the desk.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { deskPage } from "../src/desk.ts";
import { answer } from "../src/event-teams.ts";
import { dmOf } from "../src/live.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { enterTeam, submitOrder } from "../src/team.ts";
import { move, type Tournament } from "../src/tournament.ts";

const BOT = "bot-token";
const discordId = (n: number) => `30000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = { org: { discord: discordId(1), operator: false, organizer: true, name: "Org" } };
/** Discord accounts 01 to 04 are connected in Ember; 05 is not. */
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n <= 4).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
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

const cleanups: (() => void)[] = [];
after(() => {
  for (const each of cleanups) each();
});

async function site() {
  const dir = mkdtempSync(join(tmpdir(), "bracket-dms-"));
  const store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, testPlayers: true });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(() => {
    server.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, body: text && response.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
  };
  return {
    store,
    call,
    org: (method: string, path: string, body?: unknown) => call(method, path, "org", body),
    as: (n: number, method: string, path: string, body?: unknown) => call(method, path, BOT, body, { "x-discord-user": discordId(n) }),
    connector: (path: string, body: unknown) => call("POST", path, "connector", body),
  };
}

/** A live cup of players 2 to 5; 5 plays as a test player. Its round 1 sets, the linked one first. */
async function liveCup(s: Awaited<ReturnType<typeof site>>) {
  assert.equal((await s.org("POST", "/tournaments", { id: "cup", title: "Friday Cup" })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await s.org("PUT", "/tournaments/cup/state", { action });
  for (const n of [2, 3, 4, 5]) assert.equal((await s.as(n, "POST", "/tournaments/cup/entrants", {})).status, 201);
  const t = (await s.org("PUT", "/tournaments/cup/state", { action: "start" })).body;
  const open = t.sets.filter((set: { status: string }) => set.status === "open");
  const linked = open.find((set: { entries: string[] }) => set.entries.every((each) => each.startsWith("emb1_")));
  const mixed = open.find((set: { entries: string[] }) => set.entries.some((each) => each.startsWith("test:")));
  assert.ok(linked && mixed);
  return { linked, mixed };
}

const feed = async (s: Awaited<ReturnType<typeof site>>, token?: string) => (await s.call("GET", "/tournaments/cup/feed", token)).body.items;

/** A live 2v2 crew battle `duo`, Red (2, 3) against Blue (4, 6), orders in: its first leg is open, 2 against 4. */
function liveDuo(s: Awaited<ReturnType<typeof site>>): string {
  const at = "2026-12-05T18:00:00.000Z";
  const t = { id: "duo", title: "Duo Night", games_to_win: 2, check_in: false, cap: null, starts_at: null, season: null, organizers: [discordId(1)], state: "sign_ups", entrants: [], rounds: 0, sets: [], log: [], team: { size: 2, mode: "crew" }, teams: [] } as unknown as Tournament;
  for (const [id, members] of [["red", [2, 3]], ["blue", [4, 6]]] as const) {
    enterTeam(t, { id, name: id, captain: discordId(members[0]), members: members.map((n) => ({ discord: discordId(n), name: `P${n}`, role: "starter" as const })), created_at: at }, false, at);
    answer(t, id, discordId(members[1]), true);
  }
  for (const entrant of t.entrants) entrant.ember_id = emberId(Number(entrant.discord.slice(-2)));
  move(t, "start", discordId(1), at);
  submitOrder(t, "r1-1", "red", [discordId(2), discordId(3)]);
  submitOrder(t, "r1-1", "blue", [discordId(4), discordId(6)]);
  assert.ok(s.store.add(t));
  const leg = t.ties![0]!.legs[0]!;
  assert.deepEqual(leg.entries, [emberId(2), emberId(4)]);
  return leg.id;
}

test("a live set's feed item carries its match for the bot alone, and a new attempt tells its players privately", async () => {
  const s = await site();
  const { linked } = await liveCup(s);
  assert.equal((await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_first" })).status, 204);
  const live = (await feed(s, BOT)).at(-1);
  assert.equal(live.kind, "set_live");
  const discordOf = Object.fromEntries([2, 3, 4].map((n) => [emberId(n), discordId(n)]));
  const { players, ...rest } = live.dm;
  assert.deepEqual(rest, { set: linked.id, ember_match: "emt_first", title: "Friday Cup", round_label: "Semifinals", games_to_win: 2 });
  assert.deepEqual(players.map((each: { discord: string }) => each.discord), linked.entries.map((entry: string) => discordOf[entry]));
  assert.ok(players.every((each: { name: unknown }) => typeof each.name === "string" && each.name));
  assert.ok(live.dm.players.every((each: { test?: boolean }) => !each.test));
  // Anyone else reads the same item without it.
  assert.equal((await feed(s)).at(-1).dm, undefined);
  assert.equal((await feed(s, "org")).at(-1).dm, undefined);

  // The same match again adds nothing; a new attempt's match is a private message only.
  const before = (await feed(s, BOT)).length;
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_first" });
  assert.equal((await feed(s, BOT)).length, before);
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_second" });
  const again = (await feed(s, BOT)).at(-1);
  assert.equal(again.kind, "rematch", "the channel news leaves it out");
  assert.equal(again.mentions, undefined, "it pings no one in public");
  assert.match(again.text, /, your new match is ready\.$/);
  assert.equal(again.dm.ember_match, "emt_second");

  // An organizer's call carries the match too.
  assert.equal((await s.org("POST", `/tournaments/cup/sets/${linked.id}/call`, {})).status, 200);
  const called = (await feed(s, BOT)).at(-1);
  assert.deepEqual([called.kind, called.dm.ember_match], ["call", "emt_second"]);
});

test("a set reported by hand gets no message, and a test player is marked", async () => {
  const s = await site();
  const { mixed } = await liveCup(s);
  assert.equal((await s.org("POST", `/tournaments/cup/sets/${mixed.id}/call`, {})).status, 200);
  assert.equal((await feed(s, BOT)).at(-1).dm, undefined, "a test player's set is reported by hand: it has no match");

  // A set with a match and a player tagged as a test player (staging data): that player is marked.
  const t = {
    title: "Cup",
    rounds: 2,
    entrants: [
      { discord: discordId(2), name: "Two", ember_id: emberId(2), checked_in: true },
      { discord: discordId(3), name: "Three", ember_id: emberId(3), checked_in: true, test: true },
    ],
  } as unknown as Tournament;
  const set = { id: "r1-1", round: 1, position: 0, entries: [emberId(2), emberId(3)], winner: null, scores: null, underway: true, key: null, ember_match: "emt_x" } as const;
  const made = dmOf(t, { ...set, entries: [...set.entries] }) as { dm: { players: { test?: true }[] } };
  assert.deepEqual(made.dm.players.map((each) => !!each.test), [false, true]);
  assert.deepEqual(dmOf(t, { ...set, entries: [...set.entries], ember_match: undefined }), {}, "no match, no message");
});

test("the bot reports how its messages went, and a player it did not reach shows on the desk", async () => {
  const s = await site();
  const { linked } = await liveCup(s);
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_first" });
  const [one, two] = (await feed(s, BOT)).at(-1).dm.players;
  const path = `/tournaments/cup/sets/${linked.id}/dms`;
  const report = { ember_match: "emt_first", players: [{ discord: one.discord, state: "delivered" }] };
  assert.equal((await s.call("POST", path, "org", report)).status, 401, "only the bot's notifier");
  assert.equal((await s.call("POST", path, undefined, report)).status, 401);
  assert.equal((await s.call("POST", path, BOT, { ember_match: "emt_first", players: [{ discord: one.discord, state: "lost" }] })).status, 400);
  assert.equal((await s.call("POST", path, BOT, report)).status, 204);
  assert.equal((await s.call("POST", path, BOT, { ember_match: "emt_first", players: [{ discord: two.discord, state: "refused" }] })).status, 204);

  const attention = (await s.org("GET", "/tournaments/cup/attention")).body.sets;
  const missed = attention.filter((each: { reason: string }) => each.reason === "not_reached");
  assert.deepEqual(missed.map((each: { set: string; not_reached: string[] }) => [each.set, each.not_reached]), [[linked.id, [two.name]]]);
  assert.equal((await s.call("GET", "/tournaments/cup")).body.sets.find((set: { id: string }) => set.id === linked.id).dms, undefined, "kept off the public view");
  // The game's desk: each player's message state, in the set's entries order.
  const messages = (await s.org("GET", "/tournaments/cup/attention")).body.messages;
  const shown = messages.find((each: { set: string }) => each.set === linked.id);
  const entrants = (await s.call("GET", "/tournaments/cup")).body.entrants as { discord: string; ember_id: string }[];
  const states: Record<string, string> = { [one.discord]: "delivered", [two.discord]: "refused" };
  const expected = linked.entries.map((entry: string) => states[entrants.find((each) => each.ember_id === entry)!.discord] ?? null);
  assert.deepEqual(shown.players.map((each: { dm: string | null }) => each.dm), expected);
  assert.ok(expected.includes("refused"));
  assert.deepEqual(shown.players.map((each: { ready: boolean }) => each.ready), [false, false]);

  // A new attempt: the old match's report no longer counts, and a late report on it is passed over.
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_second" });
  assert.equal((await s.call("POST", path, BOT, { ember_match: "emt_first", players: [{ discord: one.discord, state: "stale" }] })).status, 204);
  assert.deepEqual((await s.org("GET", "/tournaments/cup/attention")).body.sets.filter((each: { reason: string }) => each.reason === "not_reached"), []);
  await s.call("POST", path, BOT, { ember_match: "emt_second", players: [{ discord: one.discord, state: "stale" }, { discord: two.discord, state: "delivered" }] });
  const now = (await s.org("GET", "/tournaments/cup/attention")).body.sets.filter((each: { reason: string }) => each.reason === "not_reached");
  assert.deepEqual(now.map((each: { not_reached: string[] }) => each.not_reached), [[one.name]]);
});

test("a team event's leg: its message results stay off the public view", async () => {
  const s = await site();
  const leg = liveDuo(s);
  assert.equal((await s.connector(`/tournaments/duo/ember/sets/${leg}/underway`, { ember_match: "emt_leg" })).status, 204);
  const report = { ember_match: "emt_leg", players: [{ discord: discordId(2), state: "delivered" }, { discord: discordId(4), state: "refused" }] };
  assert.equal((await s.call("POST", `/tournaments/duo/sets/${leg}/dms`, BOT, report)).status, 204);
  const shown = (await s.call("GET", "/tournaments/duo")).body;
  assert.equal(shown.ties[0].legs[0].id, leg);
  assert.equal(shown.ties[0].legs[0].ember_match, "emt_leg", "the leg itself is shown");
  assert.equal(shown.ties[0].legs[0].dms, undefined, "who was not reached is for the desk");
});

test("a team event's leg not reached shows on the desk without the bracket set's buttons", async () => {
  const s = await site();
  const leg = liveDuo(s);
  await s.connector(`/tournaments/duo/ember/sets/${leg}/underway`, { ember_match: "emt_leg" });
  await s.call("POST", `/tournaments/duo/sets/${leg}/dms`, BOT, { ember_match: "emt_leg", players: [{ discord: discordId(4), state: "refused" }] });
  const missed = (await s.org("GET", "/tournaments/duo/attention")).body.sets.filter((each: { reason: string }) => each.reason === "not_reached");
  assert.deepEqual(missed.map((each: { set: string; not_reached: string[]; leg?: boolean }) => [each.set, each.not_reached, each.leg]), [[leg, ["P4"], true]]);
  // Call again and No-show act on the bracket's sets: a leg has neither.
  assert.equal((await s.org("POST", `/tournaments/duo/sets/${leg}/call`, {})).status, 404);
  const desk = deskPage({ name: "Organizer", organizer: true, discord: discordId(1) });
  assert.match(desk, /s\.leg \? "" : s\.reason === "held"/, "a leg's row has no buttons");
});

test("the desk has words for a player the bot did not reach", () => {
  const desk = deskPage({ name: "Organizer", organizer: true, discord: discordId(1) });
  const why = /const WHY = \{([\s\S]*?)\n\};/.exec(desk)?.[1] ?? "";
  // The desk's home lists every event's reasons: one without words there would leave the page empty.
  const home = /const WHY = \{(.*)\};/.exec(desk)?.[1] ?? "";
  for (const words of [why, home]) for (const reason of ["review", "waiting", "held", "not_reached"]) assert.match(words, new RegExp(`\\b${reason}: \\[`), reason);
});

test("a player presses Ready from their message when the tournament asks for it", async () => {
  const s = await site();
  const { linked, mixed } = await liveCup(s);
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_first" });
  const [one, two] = (await feed(s, BOT)).at(-1).dm.players;
  const n = (discord: string) => Number(discord.slice(-2));
  const path = `/tournaments/cup/sets/${linked.id}/ready`;
  assert.equal((await s.as(n(one.discord), "POST", path, {})).status, 409, "not asked for");
  assert.equal((await s.org("PATCH", "/tournaments/cup", { ready_check: true })).status, 200);
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_second" });
  assert.equal((await feed(s, BOT)).at(-1).dm.ready, true, "the message offers Ready");
  const pressed = await s.as(n(one.discord), "POST", path, {});
  assert.deepEqual([pressed.status, pressed.body.ready], [200, [one.discord]]);
  assert.deepEqual((await s.as(n(one.discord), "POST", path, {})).body.ready, [one.discord], "twice counts once");
  assert.deepEqual((await s.as(n(two.discord), "POST", path, {})).body.ready, [one.discord, two.discord]);
  const other = [2, 3, 4].find((each) => ![n(one.discord), n(two.discord)].includes(each))!;
  assert.equal((await s.as(other, "POST", path, {})).status, 403, "only a player of the set");
  assert.equal((await s.as(n(one.discord), "POST", `/tournaments/cup/sets/${mixed.id}/ready`, {})).status, 403);
  assert.equal((await s.call("GET", "/tournaments/cup")).body.sets.find((set: { id: string }) => set.id === linked.id).ready, undefined, "kept off the public view");
});

test("a player's problem is an alert in the bot's feed and on the desk until handled, and nowhere public", async () => {
  const s = await site();
  const { linked } = await liveCup(s);
  await s.connector(`/tournaments/cup/ember/sets/${linked.id}/underway`, { ember_match: "emt_first" });
  const [one] = (await feed(s, BOT)).at(-1).dm.players;
  const path = `/tournaments/cup/sets/${linked.id}/problem`;
  assert.equal((await s.as(Number(one.discord.slice(-2)), "POST", path, { text: "" })).status, 400);
  assert.equal((await s.as(Number(one.discord.slice(-2)), "POST", path, { text: "Cannot connect, tried twice" })).status, 204);
  const alert = (await feed(s, BOT)).at(-1);
  assert.equal(alert.kind, "alert");
  assert.deepEqual([alert.alert.kind, alert.alert.set, alert.alert.from, alert.alert.text, alert.alert.organizers], ["problem", linked.id, one.name, "Cannot connect, tried twice", [discordId(1)]]);
  assert.equal(alert.alert.players.length, 2);
  assert.ok(!(await feed(s)).some((item: { kind: string }) => item.kind === "alert"), "not in the public feed");
  assert.ok(!(await feed(s, "org")).some((item: { kind: string }) => item.kind === "alert"));
  const overlay = (await s.call("GET", "/tournaments/cup/overlay")).body;
  assert.ok(!overlay.feed.some((item: { kind: string }) => item.kind === "alert"), "nor on stream");
  const page = (await s.call("GET", "/t/cup")).body as string;
  assert.ok(!page.includes("reports a problem"), "nor on the page");
  assert.ok(!JSON.stringify((await s.call("GET", "/tournaments/cup")).body).includes("Cannot connect"), "nor in the public tournament");

  const player = Number(one.discord.slice(-2));
  const problems = async () => (await s.org("GET", "/tournaments/cup/attention")).body.problems.map((each: { text: string }) => each.text);
  assert.equal((await s.as(player, "GET", "/tournaments/cup/attention")).status, 403, "its organizers' list");
  assert.deepEqual(await problems(), ["Cannot connect, tried twice"]);
  const old = alert.alert.id;
  await new Promise((resolve) => setTimeout(resolve, 2)); // A report's ID holds its millisecond.
  assert.equal((await s.as(player, "POST", path, { text: "Still not" })).status, 204);
  assert.deepEqual(await problems(), ["Still not"], "a player's last word on the set");
  assert.equal((await s.as(player, "POST", `/tournaments/cup/problems/${old}/handled`)).status, 403);
  assert.equal((await s.call("POST", `/tournaments/cup/problems/${old}/handled`)).status, 401);
  assert.equal((await s.org("POST", "/tournaments/cup/problems/problem-none/handled")).status, 404);
  assert.equal((await s.org("POST", `/tournaments/cup/problems/${old}/handled`)).status, 204);
  assert.deepEqual(await problems(), ["Still not"], "what was written after the handled one stays");
  const newer = (await feed(s, BOT)).at(-1).alert.id;
  assert.equal((await s.org("POST", `/tournaments/cup/problems/${newer}/handled`)).status, 204);
  assert.deepEqual(await problems(), []);
  assert.equal((await s.as(player, "POST", path, { text: "Again" })).status, 204);
  assert.deepEqual(await problems(), ["Again"]);
  const [a, b] = linked.entries as [string, string];
  assert.equal((await s.org("POST", `/tournaments/cup/sets/${linked.id}/result`, { winner: a, scores: { [a]: 2, [b]: 0 } })).status, 200);
  assert.deepEqual(await problems(), [], "over with its set");
});

test("a live event's organizers may gain a name, never lose one", async () => {
  const s = await site();
  await liveCup(s);
  const patch = (organizers: number[], extra: object = {}) => s.org("PATCH", "/tournaments/cup", { organizers: organizers.map(discordId), ...extra });
  assert.equal((await s.as(2, "PATCH", "/tournaments/cup", { organizers: [discordId(1), discordId(2)] })).status, 403);
  assert.equal((await patch([1, 7])).status, 200);
  assert.equal((await patch([1])).status, 409, "nobody is removed");
  assert.equal((await patch([1, 8])).status, 409, "nor swapped");
  assert.equal((await patch([1, 7, 8], { title: "Other" })).status, 409, "the rest stays fixed");
  assert.deepEqual((await s.call("GET", "/tournaments/cup")).body.organizers, [discordId(1), discordId(7)]);
});

test("a set's result in the feed has names, games, fighters and where each player goes, for Discord's result post", async () => {
  const s = await site();
  const { linked } = await liveCup(s);
  const [a, b] = linked.entries as [string, string];
  const fighters = (one: string, two: string) => ({ fighters: [{ character: one, costume: 0, color: 0 }, { character: two, costume: 0, color: 0 }], rounds: [] });
  const report = { winner: b, scores: [{ entry: a, games: 1 }, { entry: b, games: 2 }], games: [b, a, b], facts: [fighters("RYU", "CMY"), fighters("RYU", "CMY"), fighters("KEN", "CMY")], ember_match: "emt_first" };
  const sent = await s.call("POST", `/tournaments/cup/ember/sets/${linked.id}/report`, "connector", report, { "ember-brackets-contract": "1", "idempotency-key": "result-1" });
  assert.equal(sent.status, 200);
  const done = (await feed(s)).find((item: { kind: string }) => item.kind === "set_done");
  // The game's desk lists it under Done recently.
  assert.deepEqual((await s.org("GET", "/tournaments/cup/attention")).body.done, [{ set: linked.id, at: done.at }]);
  const names = (await s.call("GET", "/tournaments/cup")).body.entrants;
  const nameOf = (ember: string) => names.find((each: { ember_id: string }) => each.ember_id === ember).name;
  assert.deepEqual(done.result, {
    round_label: "Semifinals",
    players: [nameOf(a), nameOf(b)],
    winner: 1,
    scores: [1, 2],
    games: [1, 0, 1],
    characters: [["RYU", "CMY"], ["RYU", "CMY"], ["KEN", "CMY"]],
    next: [null, "Final"],
  });
  assert.doesNotMatch(JSON.stringify(done.result), /emb1_|emt_/, "names, not Ember IDs or matches");
});
