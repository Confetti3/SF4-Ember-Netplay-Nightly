// The OBS overlay pages: served without sign-in, self-contained, their options,
// what each kind draws from the overlay JSON, and the page's polling loop and
// OBS cues run against a stand-in browser.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { FIGHTERS } from "../src/fighters.ts";
import { FIT, OVERLAY_KINDS, overlayOptions, overlayPage, type OverlayKind } from "../src/overlay-page.ts";
import { RENDER } from "../src/overlay-render.ts";
import { textFor } from "../src/overlay-text.ts";
import { bracketSite } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { doubleFixture, finishedFixture, singleFixture, swissFixture, teamFixture } from "./overlay-fixtures.ts";

const OPERATOR = "operator-test-token";
let dir: string;
let store: Store;
let base: string;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-overlay-"));
  store = new Store(join(dir, "site.sqlite3"));
  const bridge = { lookupPlayers: async () => [], getMatch: async () => ({}), recordGame: async () => ({}), voidGame: async () => ({}) };
  const server = bracketSite({ store, operatorToken: OPERATOR, connectorToken: "connector", bridge: bridge as never });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
  const made = await fetch(`${base}/tournaments`, { method: "POST", headers: { authorization: `Bearer ${OPERATOR}` }, body: JSON.stringify({ id: "cup", title: "Cup" }) });
  assert.equal(made.status, 201);
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const T = textFor("en");
type Runtime = {
  render: (kind: string, data: unknown, labels: Record<string, string>) => string;
  word: (label: string, labels: Record<string, string>) => string;
  cues: (memo: unknown, data: unknown, options: object) => { memo: unknown; scene: string | null; clip: boolean };
  tickerLines: (data: unknown, labels: Record<string, string>) => string[];
};
const runtime = new Function("FIGHTERS", `${RENDER}\nreturn { render, word, cues, tickerLines };`)(FIGHTERS) as Runtime;
const draw = (kind: OverlayKind, data: unknown) => runtime.render(kind, data, T);
const page = (kind: OverlayKind, query = "") => overlayPage("cup", overlayOptions(kind, new URLSearchParams(query)));
const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((each) => each[1]!);
/** The options the page's script was given. */
const optionsOf = (html: string) => JSON.parse(/const O = (\{.*?\});\n/.exec(html)![1]!) as Record<string, unknown>;

test("every overlay page is served without signing in, and an unknown kind or tournament is 404", async () => {
  for (const kind of OVERLAY_KINDS) {
    const response = await fetch(`${base}/overlay/cup/${kind}`);
    assert.equal(response.status, 200, kind);
    assert.match(response.headers.get("content-type")!, /^text\/html/);
    assert.match(response.headers.get("content-security-policy")!, /default-src 'none'.*connect-src 'self'/);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.ok((await response.text()).includes(`<title>Ember ${kind}</title>`));
  }
  assert.equal((await fetch(`${base}/overlay/cup/nope`)).status, 404);
  assert.equal((await fetch(`${base}/overlay/nobody/scoreboard`)).status, 404);
  assert.equal((await fetch(`${base}/overlay/cup/scoreboard`, { method: "POST" })).status, 404);
});

test("each page's script parses, loads nothing from elsewhere and polls the overlay JSON", () => {
  for (const kind of OVERLAY_KINDS) {
    const html = page(kind, "theme=clean&lang=en&scale=1.5&motion=reduce&chroma=1&scenes=1&clip=1&live_scene=Game&break_scene=Break");
    const found = scripts(html);
    assert.equal(found.length, 1);
    for (const script of found) new Function(script);
    assert.doesNotMatch(html, /https?:\/\/|src=|<link/i, kind);
    for (const [, url] of html.matchAll(/url\("([^"]+)"\)/g)) assert.match(url!, /^\/assets\/inter-latin-\d+\.woff2$/);
    assert.ok(html.includes('"/tournaments/" + encodeURIComponent(O.id) + "/overlay?set="'));
  }
});

test("the query's options reach the page, and wrong ones fall back", () => {
  const html = page("scoreboard", "set=w2-1&theme=clean&lang=en&scale=1.5&motion=reduce&chroma=1&scenes=1&clip=1&live_scene=Game%20cam&break_scene=Break");
  assert.match(html, /<html lang="en" class="clean still chroma" style="--scale: 1.5">/);
  assert.deepEqual(optionsOf(html), { kind: "scoreboard", set: "w2-1", theme: "clean", lang: "en", scale: 1.5, still: true, chroma: true, scenes: true, live_scene: "Game cam", break_scene: "Break", clip: true, safe: false, id: "cup" });
  const plain = optionsOf(page("dock", "set=%3Cscript%3E&theme=pink&lang=xx&scale=9&live_scene=a%0Ab"));
  assert.deepEqual([plain.set, plain.theme, plain.lang, plain.scale, plain.still, plain.chroma, plain.scenes, plain.clip, plain.live_scene], ["stream", "ember", "en", 2, false, false, false, false, null]);
  assert.equal(optionsOf(page("ticker", "scale=0.1")).scale, 0.5);
  assert.equal(optionsOf(page("ticker", "scale=abc")).scale, 1);
  assert.match(page("dock"), /<html lang="en" class="dock"/);
  assert.match(page("scoreboard", "safe=1"), /<html lang="en" class="safe"/);
  assert.equal(optionsOf(page("scoreboard", "safe=1")).safe, true);
});

test("the page's data cannot close its script", () => {
  const html = overlayPage("cup", { ...overlayOptions("queue", new URLSearchParams()), live_scene: "</script><script>alert(1)" });
  assert.equal(scripts(html).length, 1);
  assert.ok(html.includes("\\u003c/script>\\u003cscript>alert(1)"));
});

test("the scoreboard shows names, seeds, the score without games in review, the round, first-to and the latest characters", () => {
  const html = draw("scoreboard", singleFixture());
  for (const shown of ["Daigo Fan", "Infiltration with a Very Long Sponsor Name", '<span class="seed">1</span>', '<span class="seed">8</span>', "Semifinal · First to 2", "In review", "<b>Ken</b>", "<b>Abel</b>"]) {
    assert.ok(html.includes(shown), shown);
  }
  // Game 3 is in review: 1-1, not 2-1.
  assert.deepEqual([...html.matchAll(/class="score">(\d+)</g)].map((each) => each[1]), ["1", "1"]);
  assert.equal(draw("scoreboard", { ...singleFixture(), set: null }), "");
  const team = draw("scoreboard", teamFixture());
  assert.ok(team.includes("Team Ember") && team.includes("Brussels Beatdown") && team.includes("Round 2 · First to 3"));
  assert.doesNotMatch(team, /class="seed"/);
});

test("a finished set marks its winner by shape and text, not by colour alone", () => {
  const data = finishedFixture();
  const html = draw("scoreboard", data);
  assert.match(html, /<div class="side p1 won">.*?<span class="name fit won-mark"[^>]*>Daigo Fan/);
  assert.doesNotMatch(html, /p2 won/);
});

test("the queue lists the stream set first, then the sets after it", () => {
  const html = draw("queue", singleFixture());
  assert.ok(html.includes("Up next"));
  const order = [...html.matchAll(/<span class="fit p1[^"]*"[^>]*>([^<]+)</g)].map((each) => each[1]);
  assert.deepEqual(order, ["Daigo Fan", "Momochi Jr", "Tokido Lite"]);
  assert.match(html, /class="row on".*On stream/);
  assert.ok(html.includes(">TBD<"));
  assert.equal(draw("queue", { ...singleFixture(), set: null, queue: [] }), "");
  // Six rows end above the ticker's band (y 856) from the queue's top at y 230.
  const full = singleFixture();
  full.queue = Array.from({ length: 6 }, (_, i) => ({ ...full.queue[0]!, id: `q${i}` }));
  assert.equal([...draw("queue", full).matchAll(/<div class="row/g)].length, 6);
});

test("both names of a pair are fitted to one size, and a cut name keeps its full name as a title", () => {
  const long = "Infiltration with a Very Long Sponsor Name";
  const data = singleFixture();
  data.set.players[1]!.name = long;
  data.queue[0]!.players[1]!.name = long;
  for (const kind of ["scoreboard", "queue", "dock"] as const) assert.ok(draw(kind, data).includes(`title="${long}"`), kind);
  assert.match(draw("queue", data), /class="who even"/);
  assert.match(draw("scoreboard", data), /class="panel sb even"/);
  // A stand-in layout: text as wide as its size, a short name in a box it fits and a long one that must shrink.
  type El = { style: { fontSize: string }; base: number; text: number; clientWidth: number; scrollWidth: number };
  const el = (text: number): El => ({
    style: { fontSize: "" }, base: 32, text, clientWidth: 400,
    get scrollWidth() { return (this.text * parseFloat(this.style.fontSize || "32")) / 32; },
  });
  const short = el(200), cut = el(500), alone = el(500);
  const pair = { querySelectorAll: (q: string) => (q === ".fit" ? [short, cut] : []) };
  const root = { querySelectorAll: (q: string) => (q === ".fit" ? [short, cut, alone] : q === ".even" ? [pair] : []) };
  const fitText = new Function("getComputedStyle", `${FIT}\nreturn fitText;`)((each: El) => ({ fontSize: each.style.fontSize || `${each.base}px` })) as (root: unknown) => void;
  fitText(root);
  assert.equal(cut.style.fontSize, "25px");
  assert.equal(short.style.fontSize, cut.style.fontSize, "the pair shares the smaller size");
  assert.equal(alone.style.fontSize, "25px");
});

test("the bracket puts winners above losers and the grand final and its reset beside them, the stream set marked", () => {
  const html = draw("bracket", doubleFixture());
  const winners = html.indexOf('class="side winners"'), losers = html.indexOf('class="side losers"'), final = html.indexOf('class="final"');
  assert.ok(winners > 0 && losers > winners && final > losers);
  for (const label of ["Winners Round 1", "Winners Semifinal", "Winners Final", "Losers Round 2", "Losers Semifinal", "Losers Final", "Grand Final", "Grand Final · Bracket Reset"]) {
    assert.ok(html.includes(`<h2>${label}</h2>`), label);
  }
  assert.match(html, /<div class="card live on" data-set="gf2">/);
  const single = draw("bracket", singleFixture());
  assert.ok(single.includes("<h2>Quarterfinal</h2>") && single.includes("<h2>Final</h2>"));
  assert.doesNotMatch(single, /class="side losers"|class="final"/);
  // A reset nobody plays yet waits off screen.
  const early = doubleFixture();
  early.bracket.rounds[8]!.sets = [{ ...early.bracket.rounds[8]!.sets[0]!, state: "waiting", games: [], players: [{ name: "TBD", seed: null, score: 0, characters: [], winner: false }, { name: "TBD", seed: null, score: 0, characters: [], winner: false }] }];
  assert.doesNotMatch(draw("bracket", { ...early, set: null }), /Bracket Reset/);
});

test("a bracket too big for 1080p shows its last rounds and says how many are left out", () => {
  const data = singleFixture();
  const many = Array.from({ length: 16 }, (_, i) => ({ ...data.bracket.rounds[0]!.sets[0]!, id: `r-${i}` }));
  data.bracket.rounds.unshift({ label: "Round 1", sets: many });
  const html = draw("bracket", data);
  assert.doesNotMatch(html, /<h2>Round 1<\/h2>/);
  assert.ok(html.includes('<span class="more">+1</span>'));
});

test("Swiss standings carry Buchholz, a round robin's leave it out, and the cut is its bracket", () => {
  const swiss = draw("standings", swissFixture());
  assert.ok(swiss.includes("<th>Buchholz</th>") && swiss.includes("<th>Pts</th>"));
  assert.equal([...swiss.matchAll(/<tr><td>/g)].length, 12);
  assert.ok(draw("bracket", swissFixture()).includes("<h2>Semifinal</h2>"));
  const robin = draw("standings", teamFixture());
  assert.doesNotMatch(robin, /Buchholz/);
  assert.ok(robin.includes("Ghent Grapplers"));
  assert.equal(draw("standings", singleFixture()), "");
  const crowd = swissFixture();
  crowd.standings = Array.from({ length: 40 }, (_, i) => ({ ...crowd.standings[0]!, rank: i + 1, name: `P${i + 1}` }));
  const wide = draw("standings", crowd);
  assert.equal([...wide.matchAll(/<table>/g)].length, 2);
  assert.equal([...wide.matchAll(/<tr><td>/g)].length, 32);
});

test("a round robin's pools get a table each, ranked from 1 under the pool's name", () => {
  const data = swissFixture();
  data.standings = data.standings.map((row, i) => ({ ...row, rank: (i % 6) + 1, pool: i < 6 ? "A" : "B", buchholz: null }) as never);
  const html = draw("standings", data);
  assert.equal([...html.matchAll(/<table>/g)].length, 2);
  assert.deepEqual([...html.matchAll(/<caption>([^<]+)<\/caption>/g)].map((each) => each[1]), ["Pool A", "Pool B"]);
  const firsts = [...html.matchAll(/<tbody><tr><td>(\d+)<\/td><td class="fit">([^<]+)</g)].map((each) => [each[1], each[2]]);
  assert.deepEqual(firsts, [["1", "Daigo Fan"], ["1", "Bonchan"]]);
  assert.ok(runtime.render("standings", data, textFor("de")).includes("<caption>Gruppe B</caption>"));
  // One pool, or Swiss: one table and no caption.
  assert.doesNotMatch(draw("standings", swissFixture()), /<caption>/);
});

test("the podium stands second, champion, then the thirds, each named in words", () => {
  const html = draw("podium", finishedFixture());
  const order = [...html.matchAll(/<span class="place">([^<]+)<\/span><span class="who fit">([^<]+)</g)].map((each) => `${each[1]} ${each[2]}`);
  assert.deepEqual(order, ["2nd Tokido Lite", "Champion Daigo Fan", "3rd Momochi Jr", "3rd Infiltration"]);
  assert.equal(draw("podium", singleFixture()), "");
});

test("the ticker cycles the feed newest first, then the casters", () => {
  assert.deepEqual(runtime.tickerLines(singleFixture(), T), [
    "Tokido Lite has won 3 sets in a row.",
    "Upset: seed 6 Gamerbee knocks out seed 3 Momochi Jr.",
    "Winners semifinals: Daigo Fan vs Infiltration is live.",
    "Casters: Ultra Dave & Mika Commentary",
  ]);
  const html = draw("ticker", singleFixture());
  assert.equal([...html.matchAll(/class="item on"/g)].length, 1);
  assert.equal(draw("ticker", { ...teamFixture(), feed: [] }), "");
});

test("the dock shows the stream set, its scores and review, the queue and the casters", () => {
  const html = draw("dock", singleFixture());
  for (const shown of ["On stream", "LIVE", "Daigo Fan", "In review", "Up next", "Momochi Jr", "Casters", "Mika Commentary"]) assert.ok(html.includes(shown), shown);
  // At 300px wide names keep their size and are cut, never shrunk; the characters get their own line.
  assert.doesNotMatch(html, /class="[^"]*\bfit\b/);
  assert.ok(html.includes('Ken<span class="vs">vs</span>Abel'));
  const empty = draw("dock", { ...teamFixture(), set: null, queue: [] });
  assert.ok(empty.includes(">TBD<"));
  assert.doesNotMatch(empty, /Up next|Casters/);
});

test("every value from the JSON is escaped", () => {
  const data = singleFixture();
  data.set.players[0]!.name = '<img src=x onerror="alert(1)">';
  data.tournament.title = "<b>Cup</b>";
  data.feed[0]!.text = "<script>x</script>";
  for (const kind of OVERLAY_KINDS) {
    const html = draw(kind, data);
    assert.doesNotMatch(html, /<img|<b>Cup|<script>/, kind);
  }
});

test("round labels are worded in the page's language", () => {
  const word = (label: string) => runtime.word(label, T);
  assert.equal(word("Pool B, round 1"), "Pool B · Round 1");
  assert.equal(runtime.word("Pool B, round 1", textFor("de")), "Gruppe B · Runde 1");
  assert.equal(word("Swiss round 2"), "Round 2");
  assert.equal(word("Round robin, round 3"), "Round 3");
  assert.equal(word("Quarterfinals"), "Quarterfinal");
  assert.equal(word("overlay.grand_final"), "Grand Final");
  assert.equal(word("Top 8 exhibition"), "Top 8 exhibition");
  const other = { ...T, "overlay.losers": "L-side", "overlay.round": "R{n}" };
  assert.equal(runtime.word("Losers round 4", other), "L-side R4");
});

test("the fighter names are the game's own table", () => {
  const table = readFileSync(new URL("../../../src/common/FighterMetadata.inc", import.meta.url), "utf8");
  const game = Object.fromEntries([...table.matchAll(/\{"([A-Z]{3})", "([^"]+)"/g)].map((each) => [each[1], each[2]]));
  assert.deepEqual(FIGHTERS, game);
});

test("OBS cues: a scene when the set goes live or ends, a clip on a new upset, nothing on the first data or unasked", () => {
  const options = { scenes: true, clip: true, live_scene: "Game", break_scene: "Break" };
  const waiting = { ...singleFixture(), set: { ...singleFixture().set, state: "waiting" } };
  const first = runtime.cues(null, singleFixture(), options);
  assert.deepEqual([first.scene, first.clip], [null, false]);
  const memo = runtime.cues(null, waiting, options).memo;
  const live = runtime.cues(memo, singleFixture(), options);
  assert.equal(live.scene, "Game");
  assert.equal(live.clip, false);
  assert.equal(runtime.cues(live.memo, singleFixture(), options).scene, null);
  const done = { ...singleFixture(), set: { ...singleFixture().set, state: "done" } };
  assert.equal(runtime.cues(live.memo, done, options).scene, "Break");
  assert.equal(runtime.cues(live.memo, { ...singleFixture(), set: null }, options).scene, "Break");
  const upset = { ...singleFixture(), feed: [...singleFixture().feed, { n: 14, kind: "upset", text: "Upset", at: "" }] };
  assert.equal(runtime.cues(live.memo, upset, options).clip, true);
  assert.equal(runtime.cues(live.memo, upset, { ...options, clip: false }).clip, false);
  assert.equal(runtime.cues(memo, singleFixture(), { ...options, scenes: false }).scene, null);
  assert.equal(runtime.cues(memo, singleFixture(), { ...options, live_scene: null }).scene, null);
});

/** Runs a page's script with a stand-in browser: fetch answers come from `answers`, timers are kept for the test to run. */
function browser(html: string, answers: (() => Promise<Response>)[]) {
  const stage = { innerHTML: "", style: {} as Record<string, string>, firstElementChild: null, querySelectorAll: () => [] };
  const asked: Record<string, string>[] = [];
  const timers: (() => void)[] = [];
  const obs: unknown[][] = [];
  const intervals: number[] = [];
  const window = { obsstudio: { setCurrentScene: (name: string) => obs.push(["scene", name]), saveReplayBuffer: () => { obs.push(["clip"]); throw new Error("no permission"); } } };
  const fetch = (_: string, init: { headers: Record<string, string> }) => {
    asked.push(init.headers);
    return answers.shift()!();
  };
  const document = { getElementById: (id: string) => (id === "stage" ? stage : null) };
  new Function("document", "window", "fetch", "setTimeout", "setInterval", "addEventListener", "innerWidth", "innerHeight", "getComputedStyle", scripts(html)[0]!)(
    document, window, fetch, (run: () => void) => timers.push(run), (_: unknown, ms: number) => intervals.push(ms), () => undefined, 1280, 720, () => ({ fontSize: "20px" }),
  );
  // Each poll ends by setting its next timer.
  const settle = async () => {
    for (let wait = 0; !timers.length && wait < 200; wait++) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  return { stage, asked, obs, intervals, next: async () => { timers.shift()!(); await settle(); }, settle };
}

test("the page polls with If-None-Match, keeps the last data on a 304 or a network error, and cues OBS", async () => {
  const json = (body: object, etag: string) => async () => new Response(JSON.stringify(body), { status: 200, headers: { etag, "content-type": "application/json" } });
  const waiting = { ...singleFixture(), set: { ...singleFixture().set, state: "waiting" } };
  const upset = { ...singleFixture(), feed: [...singleFixture().feed, { n: 20, kind: "upset", text: "Upset!", at: "" }] };
  const page = browser(overlayPage("cup", overlayOptions("scoreboard", new URLSearchParams("scenes=1&clip=1&live_scene=Game&break_scene=Break"))), [
    json(waiting, '"v1"'),
    async () => new Response(null, { status: 304 }),
    async () => { throw new TypeError("offline"); },
    json(upset, '"v2"'),
  ]);
  await page.settle();
  assert.ok(page.stage.innerHTML.includes("Daigo Fan"));
  assert.deepEqual(page.asked[0], {});
  assert.equal(page.stage.style.transform, `scale(${1280 / 1920})`);
  const shown = page.stage.innerHTML;
  await page.next();
  assert.deepEqual(page.asked[1], { "if-none-match": '"v1"' });
  assert.equal(page.stage.innerHTML, shown);
  await page.next();
  assert.equal(page.stage.innerHTML, shown);
  await page.next();
  assert.deepEqual(page.asked[3], { "if-none-match": '"v1"' });
  // It went live and an upset came: OBS is asked, and a missing permission throws nothing.
  assert.deepEqual(page.obs, [["scene", "Game"], ["clip"]]);
  assert.ok(page.stage.innerHTML.includes("In review"));
});

test("with motion=reduce the ticker swaps its items less often", async () => {
  const quiet = async () => new Response(null, { status: 304 });
  assert.deepEqual(browser(overlayPage("cup", overlayOptions("ticker", new URLSearchParams())), [quiet]).intervals, [7000]);
  assert.deepEqual(browser(overlayPage("cup", overlayOptions("ticker", new URLSearchParams("motion=reduce"))), [quiet]).intervals, [12000]);
});
