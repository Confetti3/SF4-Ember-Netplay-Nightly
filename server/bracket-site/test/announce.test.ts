// Tournament announcements for Discord: what the feed tells the notifier to
// post, who it pings, the start time and the reminder before the start.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { remind, setLive } from "../src/live.ts";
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
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 8).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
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
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-announce-"));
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
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2, starts_at: "2026-12-05T20:00:00.000Z", ...extra });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
  for (const n of players) assert.equal((await call(`p${n}`, "POST", `/tournaments/${made.id}/entrants`, {}))[0], 201);
  for (const action of to) {
    const [status, body] = await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
    assert.equal(status, 200, JSON.stringify(body));
  }
  return made.id;
}
const feed = async (id: string) => (await call("org", "GET", `/tournaments/${id}/feed`))[1].items;
const STARTS = "2026-12-05T20:00:00.000Z";

test("announcing, sign-ups and check-in carry the start time and the page; check-in pings who has not checked in", async () => {
  const id = await event("Announced", [2, 3, 4], { check_in: true }, []);
  await call("p2", "POST", `/tournaments/${id}/check-in`, {}).catch(() => {});
  let items = await feed(id);
  const announced = items.find((item: any) => item.text.startsWith("Announced: Announced."));
  assert.deepEqual([announced.text, announced.starts_at, announced.link, announced.mentions], ["Announced: Announced. Single elimination, first to 2.", STARTS, true, undefined]);
  assert.equal(items.find((item: any) => item.text === "Announced: Sign-ups are open.").starts_at, STARTS);
  await call("org", "PUT", `/tournaments/${id}/state`, { action: "open_check_in" });
  await call("p2", "POST", `/tournaments/${id}/check-in`, {});
  // Check-in opened before player 2 checked in: all three are called.
  items = await feed(id);
  const checkIn = items.find((item: any) => item.text.startsWith("Announced: Check-in is open."));
  assert.deepEqual(checkIn.mentions, [2, 3, 4].map(discordId));
  // The notifier is shown tournaments still to come, not only live ones.
  const [, listed] = await call("org", "GET", "/live");
  assert.ok(listed.tournaments.some((each: any) => each.id === id && each.state === "check_in"));
});

test("a set going live or called again pings its two players; the podium closes the event", async () => {
  const id = await event("Pings", [2, 3], {}, ["start"]);
  let [, t] = await call("org", "GET", `/tournaments/${id}`);
  const final = t.sets.find((s: any) => s.status === "open");
  await call("org", "POST", `/tournaments/${id}/sets/${final.id}/call`, {});
  const called = (await feed(id)).find((item: any) => item.kind === "call");
  assert.deepEqual(called.mentions.sort(), [2, 3].map(discordId));
  const [x, y] = final.entries;
  [, t] = await call("org", "POST", `/tournaments/${id}/sets/${final.id}/result`, { winner: x, scores: { [x]: 2, [y]: 1 } });
  assert.equal(t.state, "finished");
  const winner = t.entrants.find((e: any) => e.ember_id === x).name;
  const loser = t.entrants.find((e: any) => e.ember_id === y).name;
  const over = (await feed(id)).find((item: any) => item.text.startsWith("Pings: The tournament is over."));
  assert.equal(over.text, `Pings: The tournament is over. 1st ${winner}, 2nd ${loser}.`);
  assert.equal(over.link, true);
});

test("the reminder comes once, half an hour before the start, and again if the start moves", () => {
  const entrant = (n: number, checked_in: boolean) => ({ discord: discordId(n), name: `Player ${n}`, ember_id: emberId(n), checked_in });
  const tournament: any = { title: "Weekly", state: "check_in", starts_at: STARTS, entrants: [entrant(2, true), entrant(3, false)], feed: [] };
  assert.equal(remind(tournament, "2026-12-05T19:29:00.000Z"), false, "31 minutes before: not yet");
  assert.equal(remind(tournament, "2026-12-05T19:31:00.000Z"), true);
  assert.deepEqual([tournament.feed[0].kind, tournament.feed[0].text, tournament.feed[0].mentions, tournament.feed[0].starts_at], ["reminder", "Weekly starts soon. Not checked in yet:", [discordId(3)], STARTS]);
  assert.equal(remind(tournament, "2026-12-05T19:40:00.000Z"), false, "once");
  tournament.starts_at = "2026-12-05T21:00:00.000Z";
  assert.equal(remind(tournament, "2026-12-05T20:35:00.000Z"), true, "the new start time");
  assert.equal(remind({ ...tournament, state: "live", reminded: undefined }, "2026-12-05T20:35:00.000Z"), false, "not once it is live");
});

test("a Swiss or round robin event is announced by its format's name", async () => {
  const id = await event("Swiss night", [], { format: "swiss" }, []);
  assert.ok((await feed(id)).some((item: any) => item.text === "Swiss night: Announced. Swiss, first to 2."));
});

test("the feed names a Swiss round and a double cut's losers side as the page does", () => {
  const entrant = (n: number) => ({ discord: discordId(n), name: `Player ${n}`, ember_id: emberId(n), checked_in: false });
  const tournament: any = { title: "Swiss night", format: "swiss", rounds: 2, group: { cut_double: true }, entrants: [entrant(2), entrant(3)], feed: [] };
  setLive(tournament, { id: "s2-1", round: 0, position: 0, label: "Swiss round 2", entries: [emberId(2), emberId(3)] } as any, STARTS);
  setLive(tournament, { id: "l1-1", round: -1, position: 0, entries: [emberId(2), emberId(3)] } as any, STARTS);
  assert.deepEqual(tournament.feed.map((item: any) => item.text.split(":")[0]), ["Swiss round 2", "Losers semifinal"]);
});
