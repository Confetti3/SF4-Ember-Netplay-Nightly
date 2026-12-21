// The /m and /start pages (ember-short's open.js) open the scheme a test build's links ask for, and ember: otherwise.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const ASSETS = new URL("../../ember-short/deploy/site/assets/", import.meta.url);
// open.js reads each game's words and scheme from game.js (window.EmberGame), which the page loads first.
const GAME = readFileSync(new URL("game.js", ASSETS), "utf8");
const SOURCE = readFileSync(new URL("open.js", ASSETS), "utf8");
const BRIDGE = "brg_0dbc0598-2312-4ce3-9df8-e160330565e6";
const MATCH = "emt_1195478b-ac7e-4bc9-90af-c74eac5c747b";

/** A promise's `then` that runs at once, so the page draws before `run` returns. */
type Settled = { then: (next: (value: any) => unknown) => Settled };
const settled = (value: unknown): Settled => ({ then: (next) => settled(next(value)) });

/** What the page did on `url`: the Open in Ember button's href, where it sent the browser by itself, and its address rewrites. */
function run(url: string, stored: Record<string, string> = {}) {
  const where = new URL(url);
  const elements = new Map<string, Record<string, unknown>>();
  const clicks = new Map<string, () => void>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false, href: "", style: {}, addEventListener(type: string, handler: () => void) { if (type === "click") clicks.set(id, handler); }, setAttribute() {}, classList: { add() {}, remove() {} } });
    return elements.get(id)!;
  };
  const replaced: string[] = [];
  const copied: string[] = [];
  const window: Record<string, unknown> = { EmberSite: { STABLE_VERSION: "1.6.5", copy: (_: unknown, text: string) => copied.push(text) }, addEventListener() {}, dispatchEvent() {} };
  const location = { origin: where.origin, search: where.search, hash: where.hash, pathname: where.pathname, href: where.href };
  const context = {
    window,
    location,
    document: { getElementById: element, title: "", hidden: false, hasFocus: () => false, addEventListener() {},
      readyState: "complete", documentElement: { setAttribute() {} }, querySelectorAll: () => [] },
    navigator: { userAgent: "Windows", maxTouchPoints: 0 },
    history: { replaceState: (_: unknown, __: string, address: string) => replaced.push(address) },
    localStorage: { getItem: (key: string) => stored[key] ?? null, setItem() {}, removeItem() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    URLSearchParams,
    Event,
    // A match page asks its bridge whether the match is over; this one answers
    // nothing at once, so the page draws as it would after its wait.
    fetch: () => settled({ ok: false }),
  };
  const sandbox = vm.createContext(Object.assign(context, { self: window }));
  vm.runInContext(GAME, sandbox);
  vm.runInContext(SOURCE, sandbox);
  clicks.get("copy-link")?.();
  return { button: String(element("open").href), copied, sent: location.href === where.href ? null : location.href, replaced };
}
/** The Open in Ember button's href after open.js ran on `url`. */
const opens = (url: string) => run(url).button;

test("a match page opens ember: by default and ember-test: when its link asks", () => {
  assert.equal(opens(`https://embernetplay.link/m#${BRIDGE}/${MATCH}`), `ember://tournament/open?bridge=${BRIDGE}&match=${MATCH}`);
  assert.equal(opens(`https://embernetplay.link/m?scheme=ember-test#${BRIDGE}/${MATCH}`), `ember-test://tournament/open?bridge=${BRIDGE}&match=${MATCH}`);
  assert.equal(opens(`https://embernetplay.link/m?scheme=javascript#${BRIDGE}/${MATCH}`), `ember://tournament/open?bridge=${BRIDGE}&match=${MATCH}`, "only ember-test is accepted");
});

test("the connect Discord page follows the same scheme", () => {
  assert.equal(opens(`https://embernetplay.link/start?scheme=ember-test#${BRIDGE}`), `ember-test://discord/connect?bridge=${BRIDGE}`);
  assert.equal(opens(`https://embernetplay.link/start#${BRIDGE}`), `ember://discord/connect?bridge=${BRIDGE}`);
});

test("a browser that opened a normal Ember does not open the test build by itself, and the other way round", () => {
  const link = `#${BRIDGE}/${MATCH}`;
  const normal = `ember://tournament/open?bridge=${BRIDGE}&match=${MATCH}`;
  const test = `ember-test://tournament/open?bridge=${BRIDGE}&match=${MATCH}`;
  assert.equal(run(`https://embernetplay.link/m${link}`, { "ember.opened": "1.6.5" }).sent, normal, "the flag production already sets still works");
  assert.equal(run(`https://embernetplay.link/m?scheme=ember-test${link}`, { "ember.opened": "1.6.5" }).sent, null, "a normal Ember's flag is not the test build's");
  assert.equal(run(`https://embernetplay.link/m?scheme=ember-test${link}`, { "ember-test.opened": "1.6.5" }).sent, test);
  assert.equal(run(`https://embernetplay.link/m${link}`, { "ember-test.opened": "1.6.5" }).sent, null, "nor the other way round");
});

test("the connect page keeps the scheme in its address when it drops the name from the fragment", () => {
  assert.deepEqual(run(`https://embernetplay.link/start?scheme=ember-test#${BRIDGE}/BluMint`).replaced, [`/start?scheme=ember-test#${BRIDGE}`]);
  assert.deepEqual(run(`https://embernetplay.link/start#${BRIDGE}/BluMint`).replaced, [`/start#${BRIDGE}`], "no query: the address is as before");
});

test("the link a page hands out to copy is on the page's own origin", () => {
  const link = `#${BRIDGE}/${MATCH}`;
  assert.deepEqual(run(`https://embernetplay.link/m${link}`).copied, [`https://embernetplay.link/m${link}`], "production is as before");
  assert.deepEqual(run(`https://ember.example.test/m${link}`).copied, [`https://ember.example.test/m${link}`]);
  assert.deepEqual(run(`https://ember.example.test/start#${BRIDGE}`).copied, [`https://ember.example.test/start#${BRIDGE}`]);
});
