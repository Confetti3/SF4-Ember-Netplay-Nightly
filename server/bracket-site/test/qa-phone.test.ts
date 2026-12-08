// The phone check-off pages (/desk/qa/<role>/check), the "Report on your phone" boxes on the
// PC pages, and the line in each guide that sends a tester there.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Admin } from "../src/admin.ts";
import { qaPage, REGISTRY } from "../src/qa/index.ts";
import { phoneUrl } from "../src/qa/phone.ts";
import { qrSvg } from "../src/qa/qr.ts";
import { renderGuide, ROLES, type Guide } from "../src/qa/shared.ts";
import { renderCheck } from "../src/qa/check.ts";
import { bracketSite, type Actor } from "../src/server.ts";
import { Store } from "../src/store.ts";

const ORIGIN = "https://brackets.example.test";
const TESTER: Actor = { discord: "20000000000000000001", operator: false, organizer: false, name: "Player 1" };
const bridge = { async lookupPlayers() { return []; }, async getMatch() { return {}; }, async recordGame() { return {}; }, async voidGame() { return {}; } };

let dir: string;
let store: Store;
let port: number;
let close: () => void;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "bracket-site-phone-"));
  store = new Store(join(dir, "site.sqlite3"));
  const admin = new Admin({ db: store.db, store, admins: [], now: () => new Date().toISOString() });
  const server = bracketSite({ store, operatorToken: "operator", connectorToken: "connector", tokens: (token) => (token === "p1" ? TESTER : undefined), admin, bridge, origin: ORIGIN });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  close = () => server.close();
});

after(() => {
  close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A GET with any Host header: fetch will not let a test forge one. */
function get(path: string, host?: string): Promise<[number, string]> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers: host ? { host } : {} }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve([response.statusCode!, Buffer.concat(chunks).toString()]));
    });
    req.on("error", reject);
    req.end();
  });
}

const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((each) => each[1]!);
const anon = (here: string) => ({ name: null, signIn: true, here });
const named = (here: string) => ({ name: "Tester", signIn: true, here });

test("each role has a public check-off page with a card per test, and its script parses", async () => {
  for (const role of ROLES) {
    const [status, html] = await get(`/desk/qa/${role}/check`);
    assert.equal(status, 200, role);
    const guide = REGISTRY.guides[role];
    assert.equal(html.match(/<article class="panel ck"/g)?.length, guide.tests.length, `${role}: one card per test`);
    for (const each of guide.tests) {
      assert.ok(html.includes(`data-test="${each.id}"`), each.id);
      assert.ok(html.includes(`<details class="ck-steps"><summary>Steps (${each.steps.length})</summary>`), `${each.id}: steps sit behind a tap`);
    }
    assert.equal(html.match(/class="ck-mark pass"/g)?.length, guide.tests.length);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.ok(html.includes("/assets/inter-latin-400.woff2"), "the site's own head");
    // A link to follow (the footer's to the Ember website) is no request; a src or a <link> would be.
    assert.doesNotMatch(html.replace(/xmlns="[^"]*"/g, ""), /(?:\ssrc|<link[^>]*\shref)="https?:\/\/(?!brackets\.example)/, "no outside request");
    assert.doesNotMatch(html, /<script[^>]* src=|<link[^>]*stylesheet/, "no external script or style");
    for (const script of scripts(html)) new Function(script);
  }
});

test("an unknown role, another case, a nested path and a write are not check-off pages", async () => {
  for (const path of ["/desk/qa/nobody/check", "/desk/qa/Admin/check", "/desk/qa/admin/check/extra", "/desk/qa/admin/checks", "/desk/qa/check"]) assert.equal((await get(path))[0], 404, path);
  const [status] = await new Promise<[number]>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path: "/desk/qa/admin/check", method: "POST" }, (response) => {
      response.resume();
      resolve([response.statusCode!]);
    });
    req.on("error", reject);
    req.end();
  });
  assert.notEqual(status, 200);
});

test("signed out, the buttons are off and the sign-in returns to the same check-off page", () => {
  const html = renderCheck(REGISTRY.guides.player, REGISTRY, anon("/desk/qa/player/check"));
  assert.ok(html.includes('href="/signin?back=%2Fdesk%2Fqa%2Fplayer%2Fcheck"'), "the sign-in link comes back here");
  assert.match(html, /class="ck-mark pass"[^>]*disabled/);
  assert.match(html, /"signedIn":false/);
  const inn = renderCheck(REGISTRY.guides.player, REGISTRY, named("/desk/qa/player/check"));
  assert.doesNotMatch(inn, /class="ck-mark pass"[^>]*disabled/);
  assert.match(inn, /"signedIn":true/);
  assert.match(inn, /Signed in as <b>Tester<\/b>/);
  assert.equal(qaPage("/desk/qa/player/check", anon("/desk/qa/player/check"))?.includes("signin?back=%2Fdesk%2Fqa%2Fplayer%2Fcheck"), true);
});

test("a card has the id, the pass line, three tall buttons and a hidden note; later tests are a collapsed group at the end", () => {
  const base = REGISTRY.guides.organizer;
  const guide: Guide = {
    ...base,
    tests: [
      { id: "O1", title: "First <b>test</b>", steps: ["Do `this`"], pass: "It **works**" },
      { id: "O2", title: "Postponed", steps: ["Wait"], pass: "Later", later: true },
      { id: "O3", title: "Second", steps: ["a", "b"], pass: "ok" },
    ],
  };
  const html = renderCheck(guide, REGISTRY, named("/desk/qa/organizer/check"));
  const order = [...html.matchAll(/data-test="(O\d)"/g)].map((each) => each[1]);
  assert.deepEqual(order, ["O1", "O3", "O2"], "the later test follows the others");
  assert.ok(html.indexOf('<details class="ck-later"') < html.indexOf('data-test="O2"'), "inside the group");
  assert.ok(html.indexOf('data-test="O3"') < html.indexOf('<details class="ck-later"'), "the others are outside it");
  assert.match(html, /<details class="ck-later"><summary>Later: 1 test /, "collapsed: no open attribute");
  assert.ok(html.includes("<h2>First &#60;b&#62;test&#60;/b&#62;</h2>"), "titles are escaped");
  assert.match(html, /<p class="qa-pass"><b>Passes when<\/b> It <b>works<\/b><\/p>/);
  assert.match(html, /<label class="ck-note" hidden>/, "the note opens on Fail or Blocked");
  assert.match(html, /0 of 2 done/, "the progress counts the tests outside the later group");
  assert.match(html, /\.ck-mark \{ min-height: 56px; width: 100%/, "buttons at least 48 px tall and as wide as their cell");
  assert.match(html, /\.ck-buttons \{ display: grid; grid-template-columns: repeat\(3, 1fr\)/);
  assert.match(html, /\.ck \{[^}]*min-width: 0/, "a card cannot push the page wider");
});

test("the PC pages show a QR code of the check-off address from the configured origin, even with a forged Host", async () => {
  for (const role of ROLES) {
    const url = `${ORIGIN}/desk/qa/${role}/check`;
    assert.equal(phoneUrl(ORIGIN + "/", role), url, "a trailing slash is dropped");
    for (const host of [undefined, "evil.example", "evil.example:8080"]) {
      const [status, html] = await get(`/desk/qa/${role}`, host);
      assert.equal(status, 200);
      assert.ok(html.includes("Report on your phone"), role);
      assert.ok(html.includes(`<a class="qa-phone-url" href="${url}">${url}</a>`), "the address as text");
      assert.ok(html.includes(qrSvg(url, `QR code for ${url}`)), "the QR code of that address");
      assert.ok(!html.includes("evil.example"), "the request's Host is never used");
    }
  }
  const [, landing] = await get("/desk/qa", "evil.example");
  assert.ok(landing.includes(qrSvg(`${ORIGIN}/desk/qa`, `QR code for ${ORIGIN}/desk/qa`)));
  for (const role of ROLES) assert.ok(landing.includes(`href="/desk/qa/${role}/check"`), `the landing links ${role}'s check-off page`);
  assert.ok(!landing.includes("evil.example"));
});

test("without a configured origin the PC pages have no phone box, and the check-off page still works", () => {
  assert.doesNotMatch(renderGuide(REGISTRY.guides.admin, REGISTRY, anon("/desk/qa/admin")), /qa-phone"/);
  assert.match(renderGuide(REGISTRY.guides.admin, REGISTRY, anon("/desk/qa/admin"), ORIGIN), /<section class="panel qa-phone"/);
  assert.ok(qaPage("/desk/qa/admin/check", anon("/desk/qa/admin/check")));
  assert.equal(qaPage("/desk/qa/admin/check", anon("/desk/qa/admin/check"), ORIGIN)?.includes("Report on your phone"), false, "the phone page has no box of its own");
});

test("every guide tells the tester, once and from the shared template, to open the check-off page first", () => {
  for (const role of ROLES) {
    const html = renderGuide(REGISTRY.guides[role], REGISTRY, anon(`/desk/qa/${role}`));
    assert.equal(html.match(/Before you start the game,<\/b> open the <a href="\/desk\/qa\/[a-z]+\/check">check-off page<\/a> on your phone/g)?.length, 1, role);
    assert.ok(html.includes(`href="/desk/qa/${role}/check"`));
    assert.ok(!JSON.stringify(REGISTRY.guides[role]).includes("check-off"), "not repeated in the data file");
  }
});

test("the check-off script keeps a result that did not reach the server and says so", () => {
  const script = scripts(renderCheck(REGISTRY.guides.admin, REGISTRY, named("/desk/qa/admin/check"))).find((each) => each.includes("CK"))!;
  assert.match(script, /Not saved\. /);
  assert.match(script, /ck-retry/);
  assert.match(script, /addEventListener\("online"/);
  assert.match(script, /beforeunload/);
  new Function(script);
});

test("the guide page reloads the tester's marks when its tab is shown again", () => {
  const html = renderGuide(REGISTRY.guides.admin, REGISTRY, named("/desk/qa/admin"));
  const script = scripts(html).find((each) => each.includes("/qa/mine"))!;
  assert.match(script, /addEventListener\("focus", load\)/);
  assert.match(script, /visibilitychange/);
  new Function(script);
});
