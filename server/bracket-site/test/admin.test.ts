// The admins' desk over HTTP: who may use it, invites and organizers, an
// admin's change to someone else's tournament (with its reason in the log),
// official events, and score corrections.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Admin } from "../src/admin.ts";
import { correct, generate, report, type BracketSet } from "../src/bracket.ts";
import { EmberSignIn } from "../src/ember.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `20000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefgh"[n - 1]!.repeat(51)}a`;
const ADMIN = discordId(9);
/** Tokens: the admin, an organizer the site made (01), and players 02 to 05. */
const TOKENS: Record<string, Actor> = {
  admin: { discord: ADMIN, operator: false, organizer: false, name: "Admin" },
  /** The same admin signed in from the game (an Ember token), which cannot send a reason. */
  game: { discord: ADMIN, operator: false, organizer: false, name: "Admin", game: true },
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n <= 8).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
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
  dir = mkdtempSync(join(tmpdir(), "bracket-site-admin-"));
  store = new Store(join(dir, "site.sqlite3"));
  const ember = new EmberSignIn({ db: store.db, origin: "https://brackets.example", bridgeId: "brg_test", bridge: { prover: async () => assert.fail("no game signs in here") } });
  const admin = new Admin({ db: store.db, store, admins: [ADMIN], now: () => new Date().toISOString() });
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], ember, admin, bridge });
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

const reason = (text: string) => ({ "x-admin-reason": encodeURIComponent(text) });

test("only admins use the admin desk, and an admin's invite makes an organizer the log names", async () => {
  assert.equal((await call("p1", "GET", "/admin/overview"))[0], 403);
  const [status, overview] = await call("admin", "GET", "/admin/overview");
  assert.equal(status, 200);
  assert.deepEqual(overview.admins.map((a: { discord: string }) => a.discord), [ADMIN]);

  const [made, invite] = await call("admin", "POST", "/admin/invites", { note: "Player 1" });
  assert.equal(made, 201);
  assert.match(invite.id, /^inv_/);
  const [, listed] = await call("admin", "GET", "/admin/organizers");
  assert.deepEqual(listed.invites.map((i: { note: string }) => i.note), ["Player 1"]);

  assert.equal((await call("p1", "POST", "/organizer-invites/redeem", { code: invite.code }))[0], 200);
  const [, after] = await call("admin", "GET", "/admin/organizers");
  assert.equal(after.invites.length, 0, "a used code is gone");
  const one = after.organizers.find((o: { discord: string }) => o.discord === discordId(1));
  assert.equal(one.added_by, "Admin");
  const [, log] = await call("admin", "GET", "/admin/log");
  assert.deepEqual(log.log.map((r: { action: string }) => r.action), ["invite.make"]);
});

test("a removed organizer makes no tournaments until an admin gives access back, and removing needs a reason", async () => {
  const [, invite] = await call("admin", "POST", "/admin/invites", {});
  await call("p5", "POST", "/organizer-invites/redeem", { code: invite.code });
  assert.equal((await call("p5", "POST", "/tournaments", { title: "Five's" }))[0], 201);
  assert.equal((await call("admin", "DELETE", `/admin/organizers/${discordId(5)}`, {}))[0], 400);
  assert.equal((await call("admin", "DELETE", `/admin/organizers/${discordId(5)}`, { note: "spam events" }))[0], 204);
  assert.equal((await call("p5", "POST", "/tournaments", { title: "Again" }))[0], 403);
  assert.equal((await call("admin", "DELETE", `/admin/organizers/${ADMIN}`, { note: "no" }))[0], 409, "an admin stays an organizer");
  assert.equal((await call("admin", "PUT", `/admin/organizers/${discordId(5)}`, {}))[0], 200);
  assert.equal((await call("p5", "POST", "/tournaments", { title: "Back" }))[0], 201);
  const [, log] = await call("admin", "GET", "/admin/log?kind=organizer");
  assert.deepEqual(log.log.map((r: { action: string; note: string }) => [r.action, r.note]), [["organizer.restore", ""], ["organizer.remove", "spam events"]]);
});

test("a player asks to organize and an admin makes them one", async () => {
  assert.equal((await call("p4", "POST", "/organizer-requests", {}))[0], 400, "a request says what they want to run");
  assert.equal((await call("p4", "POST", "/organizer-requests", { message: "Weekly FT2s" }))[0], 201);
  const [, overview] = await call("admin", "GET", "/admin/overview");
  assert.ok(overview.attention.some((a: { kind: string; discord: string }) => a.kind === "request" && a.discord === discordId(4)));
  await call("admin", "PUT", `/admin/organizers/${discordId(4)}`, { note: "ok" });
  const [, listed] = await call("admin", "GET", "/admin/organizers");
  assert.equal(listed.requests.length, 0);
  assert.equal((await call("p4", "POST", "/tournaments", { title: "Four's weekly" }))[0], 201);
});

/** Player 1's live four-player single elimination, first to 2. */
async function liveEvent(title: string): Promise<any> {
  const [, made] = await call("p1", "POST", "/tournaments", { title, games_to_win: 2 });
  for (const n of [1, 2, 3, 4]) await call("p1", "POST", `/tournaments/${made.id}/entrants`, { name: `Player ${n}`, discord: discordId(n) });
  await call("p1", "PUT", `/tournaments/${made.id}/state`, { action: "plan" });
  await call("p1", "PUT", `/tournaments/${made.id}/state`, { action: "open_sign_ups" });
  const [status, live] = await call("p1", "PUT", `/tournaments/${made.id}/state`, { action: "start" });
  assert.equal(status, 200, JSON.stringify(live));
  return live;
}

test("an admin changes someone else's tournament only with a reason, which the log keeps", async () => {
  const [, made] = await call("p1", "POST", "/tournaments", { title: "One's draft" });
  assert.equal((await call("admin", "PATCH", `/tournaments/${made.id}`, { title: "Renamed" }))[0], 400, "no reason");
  assert.equal((await call("admin", "PATCH", `/tournaments/${made.id}`, { title: "Renamed" }, reason("title had a slur")))[0], 200);
  assert.equal((await call("p1", "PATCH", `/tournaments/${made.id}`, { title: "Mine" }))[0], 200, "its organizer needs none");
  const [, log] = await call("admin", "GET", `/admin/log?tournament=${made.id}`);
  assert.deepEqual((await call("admin", "GET", "/admin/overview"))[1].log[0], log.log[0], "the overview names what the log names");
  assert.deepEqual(log.log.map((r: { action: string; target: string; note: string }) => [r.action, r.target, r.note]), [["tournament.change", "PATCH /", "title had a slur"]]);
  const [, own] = await call("admin", "GET", "/tournaments");
  assert.ok(!own.tournaments.some((t: { id: string }) => t.id === made.id), "the desk lists an admin's own tournaments only");
  const [, all] = await call("admin", "GET", "/admin/tournaments?q=mine");
  assert.deepEqual(all.tournaments.map((t: { id: string }) => t.id), [made.id]);
});

test("an admin makes an event official and revokes it with a reason", async () => {
  const [, made] = await call("p1", "POST", "/tournaments", { title: "Monthly" });
  assert.equal((await call("p1", "PUT", `/admin/tournaments/${made.id}/official`, { official: true }))[0], 403);
  assert.equal((await call("admin", "PUT", `/admin/tournaments/${made.id}/official`, { official: true, note: "monthly" }))[0], 200);
  const [, shown] = await call("p1", "GET", `/tournaments/${made.id}`);
  assert.equal(shown.official.note, "monthly");
  assert.equal((await call("admin", "PUT", `/admin/tournaments/${made.id}/official`, { official: false }))[0], 400, "revoking needs a reason");
  assert.equal((await call("admin", "PUT", `/admin/tournaments/${made.id}/official`, { official: false, note: "wrong game" }))[0], 200);
  assert.equal((await call("p1", "GET", `/tournaments/${made.id}`))[1].official, null);
});

test("a correction changes a set's score, or its winner while the next set has not started", async () => {
  const live = await liveEvent("Correct me");
  const id = live.id;
  const first = live.sets.find((s: { round: number; position: number }) => s.round === 1 && s.position === 0);
  const [a, b] = first.entries as [string, string];
  await call("p1", "POST", `/tournaments/${id}/sets/${first.id}/result`, { winner: a, scores: { [a]: 2, [b]: 0 } });
  const path = `/tournaments/${id}/sets/${first.id}/correction`;
  assert.equal((await call("admin", "POST", path, { winner: a, scores: { [a]: 2, [b]: 1 } }, reason("x")))[0], 400, "the body's reason is required");
  assert.equal((await call("admin", "POST", path, { winner: a, scores: { [a]: 2, [b]: 1 }, reason: "game 2 went to B" }))[0], 400, "an admin's header too");
  let [status, now] = await call("admin", "POST", path, { winner: a, scores: { [a]: 2, [b]: 1 }, reason: "game 2 went to B" }, reason("game 2 went to B"));
  assert.equal(status, 200, JSON.stringify(now));
  const final = () => now.sets.find((s: { round: number }) => s.round === 2);
  assert.deepEqual(now.sets.find((s: { id: string }) => s.id === first.id).scores, [2, 1]);
  assert.equal(final().entries[0], a);
  [status, now] = await call("p1", "POST", path, { winner: b, scores: { [a]: 1, [b]: 2 }, reason: "disconnect, replay shows B" });
  assert.equal(status, 200, JSON.stringify(now));
  assert.equal(final().entries[0], b, "the new winner moves on in the old one's place");

  // Once the final is decided, the first set's winner is fixed.
  const other = now.sets.find((s: { round: number; position: number }) => s.round === 1 && s.position === 1);
  const [c, d] = other.entries as [string, string];
  await call("p1", "POST", `/tournaments/${id}/sets/${other.id}/result`, { winner: c, scores: { [c]: 2, [d]: 0 } });
  await call("p1", "POST", `/tournaments/${id}/sets/${final().id}/result`, { winner: b, scores: { [b]: 2, [c]: 0 } });
  assert.equal((await call("p1", "POST", path, { winner: a, scores: { [a]: 2, [b]: 0 }, reason: "no" }))[0], 409);
  const [, feed] = await call("p1", "GET", `/tournaments/${id}/feed`);
  assert.ok(feed.items.some((item: { text: string }) => item.text.startsWith("Corrected:")));
  const [, log] = await call("admin", "GET", "/admin/log?kind=score");
  assert.deepEqual(log.log.map((r: { by: string }) => r.by), [ADMIN], "an organizer's own correction is not an admin's");
});

test("correcting a double elimination grand final adds or takes away its reset", () => {
  const entries = [1, 2].map(emberId);
  const { rounds, sets } = generate(entries, true) as { rounds: number; sets: BracketSet[] };
  const winners = sets.find((s) => s.round === 1)!;
  report(sets, winners.id, { winner: entries[0]!, scores: { [entries[0]!]: 2, [entries[1]!]: 0 }, key: null }, rounds, true);
  const grand = sets.find((s) => s.round === rounds + 1)!;
  report(sets, grand.id, { winner: grand.entries[1]!, scores: { [grand.entries[1]!]: 2, [grand.entries[0]!]: 1 }, key: null }, rounds, true);
  assert.ok(sets.some((s) => s.round === rounds + 2), "the losers side's win makes a reset");
  correct(sets, grand.id, { winner: grand.entries[0]!, scores: { [grand.entries[0]!]: 2, [grand.entries[1]!]: 1 }, key: null }, rounds, true);
  assert.ok(!sets.some((s) => s.round === rounds + 2), "the winners side's win takes it away");
});

test("an admin in the game: watching asks for no reason, any other change is logged as from the game, a browser still gives one", async () => {
  const live = await liveEvent("Game admin");
  const set = live.sets[0];
  const url = `/tournaments/${live.id}`;
  // Watching changes nothing in the event: no reason for an admin in a browser either (409: this admin has no Ember ID).
  assert.equal((await call("admin", "POST", `${url}/sets/${set.id}/watch`))[0], 409, "asked for a reason before");
  assert.equal((await call("game", "POST", `${url}/sets/${set.id}/watch`))[0], 409);
  assert.equal((await call("admin", "POST", `${url}/watch-next`, { after: "x" }))[0], 200, "watch-next");
  // Every other write needs a reason in a browser; the game has no field for one.
  assert.equal((await call("admin", "PUT", `${url}/stream`, { casters: ["Game"] }))[0], 400, "a browser without a reason");
  assert.equal((await call("game", "PUT", `${url}/stream`, { casters: ["Game"] }))[0], 200);
  assert.equal((await call("game", "PUT", `${url}/stream`, { casters: ["Typed"] }, reason("typed reason")))[0], 200, "a reason that is given wins");
  const [, log] = await call("admin", "GET", `/admin/log?tournament=${live.id}`);
  assert.deepEqual(log.log.map((r: { note: string }) => r.note), ["typed reason", "from the game"]);
});

test("the admin page's actions are buttons, and a tournament row keeps the rest under More", async () => {
  const { adminPage } = await import("../src/admin-page.ts");
  const page = adminPage({ name: "Admin", admin: true });
  for (const part of ['<a class="button ghost" href="#log">Whole admin log</a>', ">Tournaments</a>", '<details class="more"><summary class="button ghost" aria-label="More for ']) assert.ok(page.includes(part), part);
  assert.doesNotMatch(page, /Their tournaments|class="button open"/);
});
