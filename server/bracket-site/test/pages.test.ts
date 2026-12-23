// Every page's inline scripts parse: the desk in each of its three forms, the
// admin page, and the public pages (home, a tournament before, during and
// after, its results, a series, a season and a team).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { adminPage } from "../src/admin-page.ts";
import { deskPage } from "../src/desk.ts";
import { errorPage } from "../src/error-page.ts";
import { home } from "../src/home-page.ts";
import { page } from "../src/page.ts";
import { nextSteps } from "../src/public-data.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `30000000000000000${String(n).padStart(2, "0")}`;
const emberId = (n: number) => `emb1_${"abcdefghij"[n - 1]!.repeat(51)}a`;
const TOKENS: Record<string, Actor> = {
  org: { discord: discordId(1), operator: false, organizer: true, name: "Organizer" },
  ...Object.fromEntries([2, 3, 4, 5].map((n) => [`p${n}`, { discord: discordId(n), operator: false, organizer: false, name: `Player ${n}` }])),
};
const bridge = {
  async lookupPlayers(ids: string[]) {
    return ids.map((id) => Number(id.slice(-2))).filter((n) => n >= 2 && n <= 5).map((n) => ({ discord_user_id: discordId(n), ember_id: emberId(n), participant_id: `prt_${n}` }));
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
  dir = mkdtempSync(join(tmpdir(), "bracket-site-pages-"));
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

async function call(token: string, method: string, path: string, body?: object): Promise<any> {
  const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

/** Every inline script of a page compiles; the page is returned to look at. */
function parses(html: string, page: string): string {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((each) => each[1]!);
  assert.ok(scripts.length > 0, `${page} has a script`);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script), page);
  return html;
}

async function get(path: string): Promise<string> {
  const response = await fetch(base + path);
  assert.equal(response.status, 200, path);
  return parses(await response.text(), path);
}

test("the desk and admin pages' scripts parse, signed out, as a player, as an organizer and as an admin", () => {
  parses(deskPage(null), "desk, signed out");
  parses(deskPage({ name: "Player", organizer: false, discord: discordId(2) }), "desk, a player");
  const desk = parses(deskPage({ name: "Organizer", organizer: true, discord: discordId(1) }), "desk, an organizer");
  for (const name of ["async function show(id)", "function attention(t, name)", 'id="tile-review"']) assert.ok(desk.includes(name), name);
  parses(adminPage({ name: "Admin", admin: true }), "admin");
});

test("the public pages' scripts parse: home, a tournament in each state, its results, a series, a season and a team", async () => {
  await call("org", "POST", "/leagues", { id: "ember", title: "Ember League" });
  await call("org", "POST", "/leagues/ember/seasons", { id: "winter", title: "Winter" });
  await call("org", "POST", "/series", { id: "fri", title: "Friday Fights", every: "weekly", weekday: 5, time: "19:00", league: "ember" });
  await call("org", "POST", "/teams", { id: "emb", name: "Ember Squad", tag: "EMB", size: 2 });
  const open = await call("org", "POST", "/tournaments", { id: "open", title: "Open", games_to_win: 2, season: "winter" });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", `/tournaments/${open.id}/state`, { action });
  for (const n of [2, 3]) await call(`p${n}`, "POST", `/tournaments/${open.id}/entrants`, {});
  await call("org", "POST", "/tournaments", { id: "live", title: "Live", games_to_win: 2 });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", "/tournaments/live/state", { action });
  for (const n of [2, 3, 4, 5]) await call(`p${n}`, "POST", "/tournaments/live/entrants", {});
  await call("org", "PUT", "/tournaments/live/state", { action: "start" });
  await call("org", "POST", "/tournaments", { id: "done", title: "Done", games_to_win: 1 });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", "/tournaments/done/state", { action });
  for (const n of [2, 3]) await call(`p${n}`, "POST", "/tournaments/done/entrants", {});
  await call("org", "PUT", "/tournaments/done/state", { action: "start" });
  const final = (await call("org", "GET", "/tournaments/done")).sets[0];
  await call("org", "POST", `/tournaments/done/sets/${final.id}/result`, { winner: emberId(2), scores: { [emberId(2)]: 1, [emberId(3)]: 0 } });
  assert.equal((await call("org", "GET", "/tournaments/done")).state, "finished");
  for (const path of ["/", "/t/open", "/t/live", "/t/done", "/t/done/report", "/s/fri", "/l/ember/winter", "/team/emb"]) await get(path);
});

test("a full event is shown as full and offers no sign-up, until a player leaves", async () => {
  await call("org", "POST", "/tournaments", { id: "capped", title: "Capped Cup", games_to_win: 2, cap: 2 });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", "/tournaments/capped/state", { action });
  const cardOf = async () => /<a class="tcard" href="\/t\/capped">.*?<\/a>/.exec(await get("/"))![0];
  await call("p2", "POST", "/tournaments/capped/entrants", {});
  assert.match(await cardOf(), /<span>1 spot left<\/span><span class="go">Sign up<\/span>/);
  await call("p3", "POST", "/tournaments/capped/entrants", {});
  // The server's rule: no waiting list, the next sign-up is refused.
  const refused = await fetch(`${base}/tournaments/capped/entrants`, { method: "POST", headers: { authorization: "Bearer p4" }, body: "{}" });
  assert.deepEqual([refused.status, await refused.json()], [409, { error: "the tournament is full" }]);
  const card = await cardOf();
  assert.match(card, /<span>Full: all 2 spots are taken<\/span><span class="go">Details<\/span>/);
  assert.doesNotMatch(card, /Sign up|spots left/);
  assert.doesNotMatch(await get("/"), /Join Capped Cup/, "the home page's big button never leads to a full event");
  const signedOut = await get("/t/capped");
  assert.match(signedOut, /<h2>It is full<\/h2><p>All 2 spots are taken\. A spot opens again if a player leaves\.<\/p>/);
  assert.doesNotMatch(signedOut, /Sign-ups are open<\/h2>/);
  // With sign-in on, a signed-out visitor is not sent to sign in for a spot; someone signed up can still get to theirs.
  const withSignIn = page(store.get("capped")!, null, true);
  assert.match(withSignIn, /<h2>It is full<\/h2>/);
  assert.match(withSignIn, /Already signed up\? <a href="\/signin\?back=%2Ft%2Fcapped">Sign in with Discord<\/a> to see your spot\./);
  assert.doesNotMatch(withSignIn, /Join this tournament|Sign in to take your spot|class="button primary big" href="\/signin/);
  assert.match(page(store.get("capped")!, discordId(4), true, "Player 4"), /<h2>It is full<\/h2>/);
  assert.doesNotMatch(page(store.get("capped")!, discordId(4), true, "Player 4"), />Sign up</);
  assert.match(page(store.get("capped")!, discordId(2), true, "Player 2"), /You are signed up/, "a player who is in sees their spot");
  await call("p3", "DELETE", `/tournaments/capped/entrants/${discordId(3)}`);
  assert.match(await cardOf(), /<span>1 spot left<\/span><span class="go">Sign up<\/span>/);
  assert.match(await get("/t/capped"), /<h2>Sign-ups are open<\/h2>/);
  assert.match(page(store.get("capped")!, discordId(4), true, "Player 4"), />Sign up</);
});

test("an event's page puts the reader's button right after the title, before the numbers and the rules", async () => {
  await call("org", "POST", "/tournaments", { id: "order", title: "Order Cup", description: "Rule one.\nRule two." });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", "/tournaments/order/state", { action });
  const html = page(store.get("order")!, discordId(4), true, "Player 4");
  assert.match(html, /aria-label="Your spot".*>Sign up<\/button>/);
  const at = ["<h1>Order Cup", 'aria-label="Your spot"', '<dl class="facts"', "<h2>Rules</h2>", "<h2>Players</h2>"].map((part) => html.indexOf(part));
  assert.ok(at.every((each, i) => each > (at[i - 1] ?? 0)), String(at));
});

test("an event in check-in asks only its own players to check in, and Join never leads to one", async () => {
  await call("org", "POST", "/tournaments", { id: "tonight", title: "Tonight", games_to_win: 2, check_in: true, starts_at: "2026-01-01T19:00:00Z" });
  for (const action of ["plan", "open_sign_ups"]) await call("org", "PUT", "/tournaments/tonight/state", { action });
  await call("p2", "POST", "/tournaments/tonight/entrants", {});
  await call("org", "PUT", "/tournaments/tonight/state", { action: "open_check_in" });
  const card = (me: string | null) => /<a class="tcard" href="\/t\/tonight">.*?<\/a>/.exec(home([store.get("tonight")!], me && "P", true, false, me))![0];
  assert.match(card(discordId(2)), /<span class="go now">Check in<\/span>/);
  for (const other of [discordId(3), null]) assert.match(card(other), /sign-ups are closed<\/span><span class="go">View</);
  await call("p2", "POST", "/tournaments/tonight/check-in", {});
  assert.match(card(discordId(2)), /You are checked in<\/span><span class="go">View</);
  assert.doesNotMatch(home([store.get("tonight")!], null, true), />Join Tonight</);
});

test("the home page puts a player's next step first, with the one orange button", () => {
  const all = store.all();
  const draw = (me: string | null) => home(all, me && "P", true, false, me, me ? { steps: nextSteps(store, all, me) } : {});
  const section = (html: string) => /<section class="group" aria-labelledby="next">.*?<\/section>/.exec(html)?.[0] ?? "";
  assert.doesNotMatch(draw(null), /Your next step/);
  assert.match(draw(null), /class="button primary big"[^>]*>Join /);

  // "tonight" is in check-in again for Player 3, who signed up for it here.
  const tonight = structuredClone(store.get("tonight")!);
  tonight.entrants = [{ ...tonight.entrants[0]!, discord: discordId(3), checked_in: false }];
  const steps = nextSteps(store, [tonight], discordId(3));
  const mine = home(all, "P", true, false, discordId(3), { steps });
  assert.ok(mine.indexOf("Your next step") < mine.indexOf('<div class="intro">'), "above the intro");
  assert.match(section(mine), /<b>Tonight<\/b>.*?<a class="button primary play" href="\/t\/tonight">Check in<\/a>/);
  assert.equal(mine.match(/class="button primary/g)!.length, 1, "the only orange button on the page");
  assert.doesNotMatch(mine, /class="steps"/);
  assert.doesNotMatch(section(draw(discordId(2))), /href="\/t\/tonight">Check in/, "checked in, so Player 2 has no such row");

  const rows = home([], "P", true, false, "P", {
    steps: [
      { kind: "match", id: "a", title: "A", round: "Final", opponent: "<Bo>", held: false, join: "https://example.test/m" },
      { kind: "match", id: "b", title: "B", round: "Final", opponent: "Cy", held: true, join: "https://example.test/n" },
      { kind: "team_request", id: "duo", title: "Duos", team: "Red", captain: "Di" },
      { kind: "team_invite", id: "emb", title: "Ember Squad" },
      { kind: "signed_up", id: "duo", title: "Duos", starts_at: null, check_in: false, linked: true },
      ...["s1", "s2", "s3", "s4"].map((id) => ({ kind: "signed_up" as const, id, title: id, starts_at: null, check_in: true, linked: false })),
    ],
  });
  assert.match(rows, /Final vs &#60;Bo&#62;<\/span><\/span><a class="button primary play" href="https:\/\/example\.test\/m">Join your match/);
  assert.match(rows, /The organizers are holding this set\.<\/span><\/span><a class="button play" href="\/t\/b">Open match/);
  assert.match(rows, /Di asks you to join Red for Duos<\/span><\/span><a class="button play" href="\/t\/duo#team-box">Answer/);
  assert.match(rows, /href="\/team\/emb">Answer/);
  assert.equal(rows.match(/>Signed up</g)!.length, 3, "three at most, and none beside its own team request");
  assert.match(rows, /Check in when it opens\. Connect Discord in Ember first[^<]*<\/span><\/span><a class="button ghost play" href="\/t\/s1">Open/);
  assert.equal(section(rows).match(/button primary/g)!.length, 1);
});

test("the home page shows three leagues and series at most, and a live card leads to its bracket", async () => {
  const html = await get("/");
  assert.match(html, /<h2>Leagues and series<\/h2>.*?href="\/l\/ember\/winter".*?href="\/s\/fri".*?<a class="button ghost" href="\/l">All leagues and series<\/a>/s);
  assert.doesNotMatch(home([], null, true), /<h2>Leagues and series<\/h2>/);
  assert.match(html, /of \d+ sets<\/span><span class="go">Watch bracket<\/span>/);
});

test("the error page offers the desk only to a reader who is signed in", () => {
  const nav = { name: "P", signIn: true, here: "/x" };
  assert.match(errorPage(404, "no such thing", nav), /<a class="button ghost" href="\/desk">Desk<\/a>/);
  assert.doesNotMatch(errorPage(404, "no such thing", { ...nav, name: null }), /class="button ghost" href="\/desk"/);
});

test("an event leads to its series and its season's table", async () => {
  const event = await call("org", "POST", "/series/fri/next");
  const html = await get(`/t/${event.id}`);
  assert.match(html, /<a class="button ghost" href="\/s\/fri">All Friday Fights events<\/a>/);
  assert.match(await get("/t/open"), /<a class="button ghost" href="\/l\/ember\/winter">Winter table<\/a>/);
  assert.doesNotMatch(await get("/t/live"), /href="\/[sl]\//);
});

test("the admin's tournament list is a table that folds into short rows on a phone", () => {
  const admin = adminPage({ name: "Admin", admin: true });
  // The numbers carry their unit for the folded row, where the column heads are hidden.
  for (const part of ['<table class="brief">', '<td data-unit="players">', '<td data-unit="sets">', '<a class="button" href="/desk#']) assert.ok(admin.includes(part), part);
  assert.match(admin, /@media \(max-width: 640px\) \{[^@]*table\.brief td\[data-unit\]::after \{ content: " " attr\(data-unit\); \}/);
  // Open and More stay in the folded row too, whatever the row holds.
  assert.match(admin, /table\.brief td:last-child:not\(:has\(button\)\) \{ display: block; \}/);
  assert.match(admin, /table\.brief td:first-child > a \{[^}]*min-height: 44px/);
  assert.ok(admin.includes(`'<tr><td><a href="/desk#' + esc(t.id) + '">`));
});

test("a framed box frames once: its rows, inner forms and tables are set off by lines", () => {
  const desk = deskPage({ name: "Organizer", organizer: true, discord: discordId(1) });
  const frame = ":where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players)))";
  for (const rule of [
    `${frame} li { background: none; border: 0; border-radius: 0; padding: 10px 0; }`,
    `${frame} li + li { border-top: 1px solid var(--line); }`,
    `${frame} :is(form, section) { background: none; border: 0;`,
    `${frame} .table { background: none; border: 0; border-radius: 0; }`,
  ]) assert.ok(desk.includes(rule), rule);
  // The rule comes after the ones that frame a row, a form and a table, so it is the one that holds.
  for (const base of ["\nli { background: var(--panel);", "\nform, section { background: var(--panel);", "\n.table { background: var(--panel);"]) {
    assert.ok(desk.indexOf(base) >= 0 && desk.indexOf(base) < desk.indexOf(`${frame} li {`), base.trim());
  }
  assert.ok(!desk.includes(".panel li { background: var(--deep)"), "no rule gives a row in a panel its own fill again");
});
