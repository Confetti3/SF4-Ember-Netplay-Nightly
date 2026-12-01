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
});

test("the staging test guide is served without sign-in, and its script parses", async () => {
  const response = await fetch(`${base}/desk/qa`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Ember tournaments: QA with organisers/);
  assert.ok(!html.includes("fonts.googleapis.com"), "fonts come from the site");
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
});
