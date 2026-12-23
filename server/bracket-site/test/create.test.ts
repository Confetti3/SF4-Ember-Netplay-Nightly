// What the desk's Create page relies on: a tournament counted for a league
// season from the start, and the desk page's script with its new screens.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { deskPage } from "../src/desk.ts";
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
  dir = mkdtempSync(join(tmpdir(), "bracket-site-create-"));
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

test("a tournament counts for a league season from its creation, and can be moved to another or none", async () => {
  assert.equal((await call("org", "POST", "/leagues", { id: "ember", title: "Ember League" }))[0], 201);
  assert.equal((await call("org", "POST", "/leagues/ember/seasons", { id: "ember-winter", title: "Winter" }))[0], 201);
  const [status, made] = await call("org", "POST", "/tournaments", { id: "cup", title: "Cup", season: "ember-winter" });
  assert.equal(status, 201, JSON.stringify(made));
  assert.equal(made.season, "ember-winter");
  assert.equal((await call("org", "POST", "/tournaments", { id: "cup-2", title: "Cup", season: "nope" }))[0], 400);
  assert.equal((await call("org", "PATCH", "/tournaments/cup", { season: null }))[1].season, null);
});

test("the desk page carries the home and the Create page, and its script parses", () => {
  const html = deskPage({ name: "Organizer", organizer: true, admin: false, discord: discordId(1) });
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
  for (const name of ["async function home()", "async function create(kind, query)", "function route()"]) assert.ok(html.includes(name), name);
  // The home's filter is one segmented control whose choice is its pressed button, not a row of action buttons.
  assert.ok(html.includes(`<span class="seg" role="group" aria-label="Show">' + FILTERS.map(([key, label]) => '<button type="button" data-filter="' + key + '" aria-pressed="' + (key === homeFilter) + '">'`));
  assert.match(html, /\.seg button\[aria-pressed=true\]/);
});

test("who organizes an event is changed from the desk only where the server takes it", () => {
  const me = discordId(1), friend = discordId(2), player = discordId(3), lost = "300000000000009876";
  const html = deskPage({ name: "Organizer", organizer: true, admin: true, discord: me });
  // The desk's script without its start, on a tournament put in its hands.
  const script = /<script>(const ME[\s\S]*?)\nonhashchange = route;/.exec(html)![1]!;
  const panel = new Function("t", "known", `${script}\ncurrent = t; return organizersPanel(t, known);`) as (t: object, known: object[]) => string;
  const known = [{ discord: me, name: "Organizer", organizer: true }, { discord: friend, name: "Kai", organizer: true }, { discord: player, name: "Ann", organizer: false }];
  const mine = panel({ state: "sign_ups", organizers: [me, lost] }, known);
  assert.match(mine, /<b>You<\/b><\/span><\/li>/, "no Remove on yourself");
  assert.match(mine, /ID ends in 9876.*data-org-remove="300000000000009876"/);
  assert.match(mine, new RegExp(`<optgroup label="Organizes with you"><option value="${friend}">Kai</option></optgroup><optgroup label="Players of your events"><option value="${player}">Ann</option></optgroup>`));
  assert.ok(!mine.includes(`<option value="${me}"`));
  assert.ok(!panel({ state: "planned", organizers: [me, friend] }, known).includes(`<option value="${friend}"`), "who organizes it already is not offered");
  for (const [state, organizers, why] of [["finished", [me, friend], "Fixed: the event is over."], ["live", [friend], "Only its own organizers can change this list."], ["sign_ups", [friend], "Only its own organizers can change this list."]] as const) {
    const fixed = panel({ state, organizers }, known);
    assert.ok(fixed.includes(why) && fixed.includes("Kai"), `${state}: ${why}`);
    assert.doesNotMatch(fixed, /<button|<form|<select/);
  }
});
