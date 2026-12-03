// A player gives up on the site: forfeits their open set (the other goes on,
// shown FF, and they stay in) or leaves the tournament (every set left to
// them is a walkover). Their opponent is pinged, the connector reads why the
// set ended, and the organizers' desk shows it for a while.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { countedScores, type BracketSet } from "../src/bracket.ts";
import { page } from "../src/page.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const BOT = "bot-token";
const discordId = (n: number) => `30000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = { org: { discord: discordId(9), operator: false, organizer: true, name: "Org" } };
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  async getMatch() {
    return {};
  },
};

const cleanups: (() => void)[] = [];
after(() => {
  for (const each of cleanups) each();
});

/** A live single elimination cup of players 1 to 4: round 1 is 1 v 4 and 2 v 3. */
async function live() {
  const dir = mkdtempSync(join(tmpdir(), "bracket-forfeit-"));
  const store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never });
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
  const org = (method: string, path: string, body?: unknown) => call(method, path, "org", body);
  const as = (n: number, method: string, path: string, body?: unknown) => call(method, path, BOT, body, { "x-discord-user": discordId(n) });
  assert.equal((await org("POST", "/tournaments", { id: "cup", title: "Cup" })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await org("PUT", "/tournaments/cup/state", { action });
  for (const n of [1, 2, 3, 4]) assert.equal((await as(n, "POST", "/tournaments/cup/entrants", {})).status, 201);
  assert.equal((await org("PUT", "/tournaments/cup/state", { action: "start" })).status, 200);
  const setOf = (n: number) => store.get("cup")!.sets.find((set) => set.round === 1 && set.entries.includes(emberId(n)))!;
  return { store, call, org, as, setOf };
}

test("Forfeit this set: the opponent goes on with FF, the player stays in, and everyone who should hears of it", async () => {
  const s = await live();
  const set = s.setOf(2);
  // Only its own players, only while it waits for a result.
  assert.equal((await s.as(1, "POST", `/tournaments/cup/sets/${set.id}/concede`)).status, 403, "a player of another set");
  assert.equal((await s.call("POST", `/tournaments/cup/sets/${set.id}/concede`)).status, 401, "signed out");
  assert.equal((await s.as(2, "POST", `/tournaments/cup/sets/${set.id}/concede`)).status, 204);
  assert.equal((await s.as(2, "POST", `/tournaments/cup/sets/${set.id}/concede`)).status, 409, "already decided");

  const t = s.store.get("cup")!;
  const done = t.sets.find((each) => each.id === set.id)!;
  assert.deepEqual([done.winner, done.forfeit, done.scores], [emberId(3), "conceded", null]);
  assert.equal(t.entrants.find((each) => each.discord === discordId(2))!.out, undefined, "still in the tournament");
  const item = t.feed!.at(-1)!;
  assert.equal(item.kind, "set_done");
  assert.match(item.text, /goes on, .* forfeited the set\.$/);
  assert.deepEqual(item.mentions, [discordId(3)], "Discord pings the opponent, who would otherwise wait");
  assert.equal(item.result?.forfeit, "conceded");

  // The bracket card says FF; the connector reads why, so the ended match tells its players.
  assert.match(page(t, null, true, null, false, false, {}), /<td>FF<\/td>/);
  const read = await s.call("GET", "/tournaments/cup/ember/sets", "connector");
  assert.equal(read.status, 200);
  assert.equal(read.body.sets.find((each: { id: string }) => each.id === set.id).forfeit, "conceded");

  // The desk shows it under Needs you for a while, as nothing to decide.
  const gave = (await s.org("GET", "/tournaments/cup/attention")).body.gave_up;
  assert.equal(gave.length, 1);
  assert.equal(gave[0].reason, "conceded");
  assert.ok(gave[0].since);
});

test("Leave the tournament: every set left to the player is a walkover, played results stay, and the opponent is pinged", async () => {
  const s = await live();
  // Player 1 wins round 1 by hand, then leaves before the semifinal is played.
  const first = s.setOf(1);
  assert.equal((await s.org("POST", `/tournaments/cup/sets/${first.id}/result`, { winner: emberId(1), scores: { [emberId(1)]: 2, [emberId(4)]: 0 } })).status, 200);
  await s.org("POST", `/tournaments/cup/sets/${s.setOf(2).id}/result`, { winner: emberId(2), scores: { [emberId(2)]: 2, [emberId(3)]: 1 } });
  assert.equal((await s.as(1, "DELETE", `/tournaments/cup/entrants/${discordId(1)}`)).status, 204);

  const t = s.store.get("cup")!;
  assert.deepEqual(t.sets.find((each) => each.id === first.id)!.scores, [2, 0], "the played result stays");
  const final = t.sets.find((each) => each.round === 2)!;
  assert.deepEqual([final.winner, final.forfeit], [emberId(2), "withdrew"]);
  assert.equal(t.state, "finished");
  const walk = t.feed!.find((item) => item.kind === "set_done" && item.set === final.id)!;
  assert.deepEqual(walk.mentions, [discordId(2)]);
  // Its desk line is the player's own leaving, not an organizer's disqualification.
  assert.equal(t.entrants.find((each) => each.discord === discordId(1))!.out!.why, "withdrew");
});

test("the desk's line names a leave in a running event", async () => {
  const s = await live();
  assert.equal((await s.as(4, "DELETE", `/tournaments/cup/entrants/${discordId(4)}`)).status, 204);
  const gave = (await s.org("GET", "/tournaments/cup/attention")).body.gave_up;
  assert.deepEqual(gave.map((each: { reason: string; name: string }) => each.reason), ["left"]);
  // An organizer's disqualification is theirs: no line.
  await s.org("POST", `/tournaments/cup/entrants/${discordId(3)}/dq`, {});
  assert.equal((await s.org("GET", "/tournaments/cup/attention")).body.gave_up.length, 1);
});

test("the panel offers both, with a question first, to a player still in a singles event", async () => {
  const s = await live();
  const mine = page(s.store.get("cup")!, discordId(2), true, "P", false, false, {});
  assert.match(mine, /data-path="\/tournaments\/cup\/sets\/[^"]+\/concede" data-confirm="Forfeit this set\?[^"]*">Forfeit this set</);
  assert.match(mine, /data-method="DELETE" data-path="\/tournaments\/cup\/entrants\/\d+" data-confirm="Leave the tournament\?[^"]*">Leave the tournament</);
  assert.doesNotMatch(page(s.store.get("cup")!, null, true, null, false, false, {}), /Forfeit this set/, "not for a spectator");
  await s.as(2, "DELETE", `/tournaments/cup/entrants/${discordId(2)}`);
  const out = page(s.store.get("cup")!, discordId(2), true, "P", false, false, {});
  assert.doesNotMatch(out, /Forfeit this set|Leave the tournament/);
  assert.match(out, /You left this tournament/);
});

test("standings count a set its player forfeited as a full win, as if played; other walkovers count no games", () => {
  const set = (forfeit?: BracketSet["forfeit"]): BracketSet => ({ id: "s", round: 1, position: 0, entries: ["a", "b"], winner: "b", scores: null, underway: false, key: null, ...(forfeit ? { forfeit } : {}) });
  assert.deepEqual(countedScores(set("conceded"), 2), [0, 2]);
  assert.deepEqual(countedScores(set("conceded"), 3), [0, 3]);
  assert.equal(countedScores(set("no_show"), 2), null);
  assert.deepEqual(countedScores({ ...set(), scores: [1, 2] }, 2), [1, 2]);
});
