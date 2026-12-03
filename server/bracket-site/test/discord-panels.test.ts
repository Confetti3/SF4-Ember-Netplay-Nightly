import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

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
  const dir = mkdtempSync(join(tmpdir(), "bracket-panels-"));
  const store = new Store(join(dir, "site.sqlite3"));
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", botToken: BOT, tokens: (token) => TOKENS[token], bridge: bridge as never, testPlayers: false });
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


test("a sign-up from Discord's button needs a linked Ember ID and changes nothing without one", async () => {
  const s = await site();
  assert.equal((await s.org("POST", "/tournaments", { id: "cup", title: "Friday Cup" })).status, 201);
  for (const action of ["plan", "open_sign_ups"]) await s.org("PUT", "/tournaments/cup/state", { action });
  const refused = await s.as(5, "POST", "/tournaments/cup/entrants", { require_ember: true });
  assert.equal(refused.status, 412);
  assert.equal(refused.body.error, "link your Ember ID first");
  assert.equal((await s.call("GET", "/tournaments/cup")).body.entrants.length, 0, "nothing changed");
  assert.equal((await s.as(2, "POST", "/tournaments/cup/entrants", { require_ember: true })).status, 201);
  // Without the flag, as from the site's own page: signed up, to connect before the start.
  assert.equal((await s.as(5, "POST", "/tournaments/cup/entrants", {})).status, 201);
});

test("the bot's report that it cannot post shows on the desk alone, and goes once it can", async () => {
  const s = await site();
  assert.equal((await s.org("POST", "/tournaments", { id: "cup", title: "Friday Cup" })).status, 201);
  const problem = "missing Send Messages or Embed Links in #friday-cup";
  assert.equal((await s.call("PUT", "/tournaments/cup/discord-problem", "org", { problem })).status, 401, "only the bot");
  assert.equal((await s.as(2, "PUT", "/tournaments/cup/discord-problem", { problem: 5 })).status, 400);
  assert.equal((await s.as(2, "PUT", "/tournaments/cup/discord-problem", { problem })).status, 204);
  assert.equal((await s.org("GET", "/tournaments/cup/attention")).body.discord_problem, problem);
  assert.equal((await s.call("GET", "/tournaments/cup")).body.discord_problem, undefined, "not on the public page");
  assert.equal((await s.as(2, "PUT", "/tournaments/cup/discord-problem", { problem: null })).status, 204);
  assert.equal((await s.org("GET", "/tournaments/cup/attention")).body.discord_problem, undefined);
});
