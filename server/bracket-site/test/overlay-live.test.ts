// The overlay pages against the site's real overlay JSON, not fixtures: every
// kind draws each format the site runs, and every round label the data sends
// is worded in the page's language.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { FIGHTERS } from "../src/fighters.ts";
import { OVERLAY_KINDS } from "../src/overlay-page.ts";
import { RENDER } from "../src/overlay-render.ts";
import { OVERLAY_LOCALES, textFor } from "../src/overlay-text.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `50000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghijkl"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 11).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
  },
  getMatch: async () => ({}),
  recordGame: async () => ({}),
  voidGame: async () => ({}),
};

let dir: string;
let store: Store;
let base: string;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-overlay-live-"));
  store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], bridge: bridge as never });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(token: string | null, method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<[number, any]> {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null];
}

async function event(title: string, players: number[], extra: object = {}): Promise<string> {
  const [, made] = await call("org", "POST", "/tournaments", { title, games_to_win: 2, ...extra });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${made.id}/state`, { action });
  for (const n of players) assert.equal((await call(`p${n}`, "POST", `/tournaments/${made.id}/entrants`, {}))[0], 201);
  assert.equal((await call("org", "PUT", `/tournaments/${made.id}/state`, { action: "start" }))[0], 200);
  return made.id;
}

/** Reports every open set won 2-0 by its first entry, `times` rounds over. */
async function play(id: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    const [, t] = await call(null, "GET", `/tournaments/${id}`);
    for (const set of t.sets.filter((each: { status: string; entries: (string | null)[] }) => each.status === "open" && each.entries[0] && each.entries[1])) {
      const [a, b] = set.entries;
      const [status] = await call("connector", "POST", `/tournaments/${id}/ember/sets/${set.id}/report`, { winner: a, scores: [{ entry: a, games: 2 }, { entry: b, games: 0 }], games: [a, a] }, { "ember-brackets-contract": "1", "idempotency-key": `live-${id}-${set.id}` });
      assert.equal(status, 200, `${id} ${set.id}`);
    }
  }
}

type Runtime = { render: (kind: string, data: unknown, labels: Record<string, string>) => string; word: (label: string, labels: Record<string, string>) => string };
const runtime = new Function("FIGHTERS", `${RENDER}\nreturn { render, word };`)(FIGHTERS) as Runtime;

/** Every round label in an overlay answer. */
function labels(body: any): string[] {
  const sets = [body.set, ...body.queue, ...(body.bracket?.rounds ?? []).flatMap((round: { sets: unknown[] }) => round.sets)].filter(Boolean);
  return [...new Set([...sets.map((set: { round_label: string }) => set.round_label), ...(body.bracket?.rounds ?? []).map((round: { label: string }) => round.label)])];
}

/** Draws every kind in every language and checks each label is worded, not left in English. */
function drawsEverywhere(body: any, what: string): void {
  const english = textFor("en");
  for (const lang of OVERLAY_LOCALES) {
    const T = textFor(lang);
    for (const kind of OVERLAY_KINDS) assert.equal(typeof runtime.render(kind, body, T), "string", `${what} ${kind} ${lang}`);
    if (lang === "en") continue;
    for (const label of labels(body)) {
      const worded = runtime.word(label, T);
      // A label made only of words the language shares with English (like "Final") is still worded.
      assert.ok(worded !== label || runtime.word(label, english) === label && Object.values(T).some((value) => label.includes(value)), `${what}: "${label}" in ${lang}`);
    }
  }
}

test("the pages draw the site's own overlay data for every format, worded in every language", async () => {
  const single = await event("Live single", [2, 3, 4, 5, 6, 7, 8, 9]);
  let [, body] = await call(null, "GET", `/tournaments/${single}/overlay`);
  drawsEverywhere(body, "single");
  const english = textFor("en");
  // The queue page names the real players and the round in words.
  const queue = runtime.render("queue", body, english);
  assert.match(queue, /Player 2/);
  assert.match(runtime.render("queue", body, textFor("de")), new RegExp(textFor("de")["overlay.quarterfinal"]));
  assert.equal((await call("org", "PUT", `/tournaments/${single}/stream`, { set: "r1-2", casters: ["Caster One"] }))[0], 200);
  [, body] = await call(null, "GET", `/tournaments/${single}/overlay`);
  const board = runtime.render("scoreboard", body, english);
  assert.ok(body.set.players.every((one: { name: string }) => board.includes(one.name)), "the scoreboard names the stream set's players");
  assert.match(runtime.render("ticker", body, english), /Caster One/);
  await play(single, 3);
  [, body] = await call(null, "GET", `/tournaments/${single}/overlay`);
  assert.equal(body.tournament.state, "finished");
  drawsEverywhere(body, "single finished");
  assert.match(runtime.render("podium", body, english), new RegExp(body.podium[0].name));

  const double = await event("Live double", [2, 3, 4, 5, 6, 7, 8, 9], { format: "double" });
  await play(double, 6);
  [, body] = await call(null, "GET", `/tournaments/${double}/overlay`);
  drawsEverywhere(body, "double");

  const swiss = await event("Live swiss", [2, 3, 4, 5], { format: "swiss", group_rule: { rounds: 2, pools: 1, cut: 4, cut_format: "double" } });
  [, body] = await call(null, "GET", `/tournaments/${swiss}/overlay`);
  drawsEverywhere(body, "swiss");
  assert.match(runtime.render("standings", body, english), /Player 2/);
  await play(swiss, 3);
  [, body] = await call(null, "GET", `/tournaments/${swiss}/overlay`);
  assert.ok(body.bracket, "the cut has started");
  drawsEverywhere(body, "swiss cut");

  const pools = await event("Live pools", [2, 3, 4, 5, 6, 7], { format: "round_robin", group_rule: { pools: 2 } });
  [, body] = await call(null, "GET", `/tournaments/${pools}/overlay`);
  drawsEverywhere(body, "pools");
});
