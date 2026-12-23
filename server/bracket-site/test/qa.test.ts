// The tester guides (/desk/qa and /desk/qa/<role>) and the results testers report on them.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Admin } from "../src/admin.ts";
import { adminPage } from "../src/admin-page.ts";
import { allTests, BUILD, REGISTRY } from "../src/qa/index.ts";
import { renderGuide, renderLanding, rich, ROLES, type Guide, type Registry } from "../src/qa/shared.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const discordId = (n: number) => `20000000000000000${String(n).padStart(2, "0")}`;
const ADMIN = discordId(9);
const TOKENS: Record<string, Actor> = {
  admin: { discord: ADMIN, operator: false, organizer: false, name: "Admin" },
  p1: { discord: discordId(1), operator: false, organizer: false, name: "Player 1" },
  p2: { discord: discordId(2), operator: false, organizer: false, name: "Player 2" },
  p3: { discord: discordId(3), operator: false, organizer: false, name: "Player 3" },
};
const bridge = { async lookupPlayers() { return []; }, async getMatch() { return {}; }, async recordGame() { return {}; }, async voidGame() { return {}; } };

let dir: string;
let store: Store;
let base: string;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-qa-"));
  store = new Store(join(dir, "site.sqlite3"));
  const admin = new Admin({ db: store.db, store, admins: [ADMIN], now: () => new Date().toISOString() });
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => TOKENS[token], admin, bridge });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(token: string | null, method: string, path: string, body?: object): Promise<[number, any]> {
  const response = await fetch(base + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return [response.status, text ? JSON.parse(text) : null];
}

/** A role's first test: the data files are filled in later, so the tests do not name ids. */
const first = (role: Guide["role"]) => REGISTRY.guides[role].tests[0]!.id;
const [A, O, P] = [first("admin"), first("organizer"), first("player")];
const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((each) => each[1]!);

test("the landing and the five guides are public, share one look, and their scripts parse", async () => {
  const paths = ["/desk/qa", ...ROLES.map((role) => `/desk/qa/${role}`)];
  for (const path of paths) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.ok(html.includes(BUILD), `${path} names the build`);
    assert.ok(!html.includes("fonts.googleapis.com"), "fonts come from the site");
    assert.ok(html.includes("/assets/inter-latin-400.woff2"), "the site's own head");
    for (const script of scripts(html)) new Function(script);
  }
  const landing = await (await fetch(`${base}/desk/qa`)).text();
  for (const role of ROLES) assert.ok(landing.includes(`href="/desk/qa/${role}"`), `the landing links ${role}`);
  assert.equal(landing.match(/<span class="go">Open guide<\/span>/g)?.length, ROLES.length);
  assert.match(await (await fetch(`${base}/desk/qa/player`)).text(), /<a class="button" href="\/desk\/qa\/player\/check">Open the check-off page<\/a>/);
  // The guides' links are links drawn as tabs, the page shown marked: no button look for navigation.
  assert.match(landing, /<nav class="qa-nav tabs" aria-label="Guides"><a href="\/desk\/qa" aria-current="page">Start here<\/a><a href="\/desk\/qa\/admin">Admin<\/a>/);
  assert.match(await (await fetch(`${base}/desk/qa/player`)).text(), /<a href="\/desk\/qa">Start here<\/a>.*<a href="\/desk\/qa\/player" aria-current="page">Player<\/a>/);
});

test("a placeholder guide says so, and an empty zip link and hash are said to be unpublished", () => {
  const nav = { name: null, signIn: true, here: "/desk/qa" };
  const stub: Guide = { ...REGISTRY.guides.admin, placeholder: true, sections: [{ title: "Example", steps: ["s"], placeholder: true }] };
  const html = renderGuide(stub, REGISTRY, nav);
  assert.match(html, /This guide is a placeholder/);
  assert.match(html, /tag planned">Placeholder/);
  assert.doesNotMatch(renderGuide({ ...stub, placeholder: false, sections: [], tests: [] }, REGISTRY, nav), /class="qa-banner"|>Placeholder</);
  const empty = renderLanding({ ...REGISTRY, landing: { ...REGISTRY.landing, zip: { url: "", sha256: "" } } }, nav);
  assert.match(empty, /not published yet/);
  const set = renderLanding({ ...REGISTRY, landing: { ...REGISTRY.landing, zip: { url: "https://x.example/b.zip", sha256: "ab12", size: "126 MB" } } }, nav);
  assert.match(set, /href="https:\/\/x.example\/b.zip"[^>]*>Download the test build \(126 MB\)/);
  assert.match(set, /<code class="qa-hash">ab12<\/code>/);
});

test("an unknown guide, a nested path and a write are not guides", async () => {
  assert.equal((await fetch(`${base}/desk/qa/nobody`)).status, 404);
  assert.equal((await fetch(`${base}/desk/qa/admin/extra`)).status, 404);
  assert.equal((await fetch(`${base}/desk/qa/Admin`)).status, 404);
  assert.notEqual((await call(null, "POST", "/desk/qa/admin", {}))[0], 200);
});

test("signed out, a guide can be read but not reported on; signed in, its buttons work", () => {
  const out = renderGuide(REGISTRY.guides.admin, REGISTRY, { name: null, signIn: true, here: "/desk/qa/admin" });
  assert.match(out, /Sign in to report/);
  assert.match(out, /class="qa-mark pass"[^>]*disabled/);
  assert.match(out, /signin\?back=%2Fdesk%2Fqa%2Fadmin/);
  const inn = renderGuide(REGISTRY.guides.admin, REGISTRY, { name: "Tester", signIn: true, here: "/desk/qa/admin" });
  assert.doesNotMatch(inn, /class="qa-mark pass"[^>]*disabled/);
  assert.match(inn, /"signedIn":true/);
});

test("text marks make bold, code and site or https links only, and escape the rest", () => {
  assert.equal(rich("Press **Setup** and `Fix all`"), "Press <b>Setup</b> and <code>Fix all</code>");
  assert.equal(rich("[go](/desk/qa)"), '<a href="/desk/qa">go</a>');
  assert.equal(rich("[x](javascript:alert(1))"), "[x](javascript:alert(1))");
  assert.equal(rich("[x](//evil.example)"), "[x](//evil.example)");
  assert.ok(!rich("<img src=x onerror=alert(1)>").includes("<img"));
});

test("a guide with a test id of another role, or a repeated one, is refused", () => {
  const guide = (id: string, role: Guide["role"] = "admin"): Guide => ({ ...REGISTRY.guides[role], role, tests: [{ id, title: "t", steps: ["s"], pass: "p" }] });
  const registry = (admin: Guide): Registry => ({ ...REGISTRY, guides: { ...REGISTRY.guides, admin } });
  assert.throws(() => allTests(registry(guide("P1"))), /not a admin test id/);
  assert.throws(() => allTests(registry(guide("A1xx"))), /not a admin test id/);
  const twice = guide("A1");
  twice.tests.push(twice.tests[0]!);
  assert.throws(() => allTests(registry(twice)), /listed twice/);
  assert.ok(allTests().size >= ROLES.length, "each guide has a test");
});

test("a tester saves, changes and takes back a result, and sees only their own", async () => {
  assert.equal((await call(null, "PUT", `/qa/results/${A}`, { result: "pass" }))[0], 401);
  assert.equal((await call(null, "GET", "/qa/mine"))[0], 401);
  const [saved, row] = await call("p1", "PUT", `/qa/results/${A}`, { result: "fail", note: "  the button did nothing " });
  assert.equal(saved, 200);
  assert.deepEqual([row.result, row.note, row.build], ["fail", "the button did nothing", BUILD]);
  await call("p1", "PUT", `/qa/results/${A}`, { result: "blocked", note: "no second account" });
  await call("p2", "PUT", `/qa/results/${A}`, { result: "pass" });
  const [, mine] = await call("p1", "GET", "/qa/mine");
  assert.deepEqual(mine.results.map((r: { test: string; result: string; note: string }) => [r.test, r.result, r.note]), [[A, "blocked", "no second account"]]);
  assert.equal((await call("p1", "DELETE", `/qa/results/${A}`))[0], 200);
  assert.deepEqual((await call("p1", "GET", "/qa/mine"))[1].results, []);
  assert.equal((await call("p2", "GET", "/qa/mine"))[1].results.length, 1, "someone else's result stays");
});

test("a result is refused for an unknown test, a wrong result or a long note, and the client's build label is ignored", async () => {
  assert.equal((await call("p1", "PUT", "/qa/results/A99", { result: "pass" }))[0], 404);
  assert.equal((await call("p1", "PUT", `/qa/results/${A}`, { result: "maybe" }))[0], 400);
  assert.equal((await call("p1", "PUT", `/qa/results/${A}`, { result: "pass", note: "x".repeat(1001) }))[0], 400);
  assert.equal((await call("p1", "PUT", `/qa/results/${A}`, { result: "pass", note: 5 }))[0], 400);
  // However many labels one account sends, it keeps one row per test, under the site's own build.
  for (const build of ["<script>", "Build 1", "Build 2", "x".repeat(40)]) assert.equal((await call("p3", "PUT", `/qa/results/${A}`, { result: "pass", build }))[1].build, BUILD);
  const [, mine] = await call("p3", "GET", "/qa/mine");
  assert.deepEqual(mine.results.map((r: { build: string }) => r.build), [BUILD]);
  assert.equal((await call("p3", "DELETE", `/qa/results/${A}?build=Build%201`))[0], 200);
  assert.equal((await call("p3", "GET", "/qa/mine"))[1].results.length, 0, "a delete is for the site's build too");
});

test("admins read the results per test with counts and notes, filter by role and build, newest first", async () => {
  // A report from an earlier build, kept as it was written.
  store.qaSet({ discord: discordId(1), name: "Player 1", test: O, role: "organizer", build: "Build 10", result: "pass", note: "easy", at: new Date().toISOString() });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await call("p2", "PUT", `/qa/results/${O}`, { result: "fail", note: "no webhook field" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await call("p1", "PUT", `/qa/results/${P}`, { result: "blocked", note: "no second PC" });
  assert.equal((await call("p1", "GET", "/qa/results"))[0], 403);
  assert.equal((await call(null, "GET", "/qa/results"))[0], 401);

  const [, all] = await call("admin", "GET", "/qa/results");
  assert.equal(all.build, BUILD);
  assert.deepEqual(all.builds.toSorted(), [BUILD, "Build 10"].toSorted());
  assert.deepEqual(all.tests.map((t: { test: string }) => t.test), [P, O, A], "newest report first");
  const o1 = all.tests.find((t: { test: string }) => t.test === O);
  assert.deepEqual(o1.counts, { pass: 1, fail: 1, blocked: 0 });
  assert.deepEqual(o1.reports.map((r: { name: string; note: string }) => [r.name, r.note]), [["Player 2", "no webhook field"], ["Player 1", "easy"]]);

  const [, organizers] = await call("admin", "GET", "/qa/results?role=organizer");
  assert.deepEqual(organizers.tests.map((t: { test: string }) => t.test), [O]);
  assert.deepEqual(organizers.unreported.map((t: { test: string }) => t.test), REGISTRY.guides.organizer.tests.slice(1).map((t) => t.id), "the rest of its tests wait");
  const [, old] = await call("admin", "GET", `/qa/results?build=${encodeURIComponent("Build 10")}`);
  assert.deepEqual(old.tests.map((t: { test: string; counts: object }) => [t.test, t.counts]), [[O, { pass: 1, fail: 0, blocked: 0 }]]);
  assert.deepEqual(old.unreported.map((t: { test: string }) => t.test).toSorted(), [...allTests().keys()].filter((id) => id !== O).toSorted());
  assert.equal((await call("admin", "GET", "/qa/results?role=nobody"))[0], 400);
});

test("the admin page has the Test results section and its script parses", () => {
  const html = adminPage({ name: "Admin", admin: true });
  assert.match(html, /data-section="qa"/);
  assert.match(html, /async function qa\(params\)/);
  for (const script of scripts(html)) new Function(script);
});

test("the landing page's download is a setting with its hash", async () => {
  const { landing, setZip } = await import("../src/qa/landing.ts");
  const before = landing.zip;
  assert.equal(before.url, "");
  assert.throws(() => setZip("http://dl.example/a.zip", "a".repeat(64), ""), /https/);
  assert.throws(() => setZip("https://dl.example/a.zip", "", ""), /sha256/);
  assert.throws(() => setZip("https://dl.example/a.zip", "A".repeat(64), ""), /sha256/);
  assert.equal(landing.zip, before);
  try {
    setZip("https://dl.example/a.zip", "a".repeat(64), "126 MB");
    assert.deepEqual(landing.zip, { url: "https://dl.example/a.zip", sha256: "a".repeat(64), size: "126 MB" });
  } finally {
    landing.zip = before;
  }
});
