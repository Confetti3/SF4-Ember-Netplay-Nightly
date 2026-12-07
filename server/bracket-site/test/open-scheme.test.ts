// The /m and /start pages (ember-short's open.js) open the scheme a test build's links ask for, and ember: otherwise.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../../ember-short/deploy/site/assets/open.js", import.meta.url), "utf8");
const BRIDGE = "brg_0dbc0598-2312-4ce3-9df8-e160330565e6";
const MATCH = "emt_1195478b-ac7e-4bc9-90af-c74eac5c747b";

/** The Open in Ember button's href after open.js ran on `url`. */
function opens(url: string): string {
  const where = new URL(url);
  const elements = new Map<string, Record<string, unknown>>();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false, href: "", style: {}, addEventListener() {}, setAttribute() {}, classList: { add() {}, remove() {} } });
    return elements.get(id)!;
  };
  const window: Record<string, unknown> = { EmberSite: { STABLE_VERSION: "1.6.5" }, addEventListener() {} };
  const context = {
    window,
    location: { search: where.search, hash: where.hash, pathname: where.pathname, href: where.href },
    document: { getElementById: element, title: "", hidden: false, hasFocus: () => false, addEventListener() {} },
    navigator: { userAgent: "Windows", maxTouchPoints: 0 },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout: () => 0,
    clearTimeout() {},
  };
  vm.runInNewContext(SOURCE, Object.assign(context, { self: window }));
  return String(element("open").href);
}

test("a match page opens ember: by default and ember-test: when its link asks", () => {
  assert.equal(opens(`https://embernetplay.link/m#${BRIDGE}/${MATCH}`), `ember://tournament/open?bridge=${BRIDGE}&match=${MATCH}`);
  assert.equal(opens(`https://embernetplay.link/m?scheme=ember-test#${BRIDGE}/${MATCH}`), `ember-test://tournament/open?bridge=${BRIDGE}&match=${MATCH}`);
  assert.equal(opens(`https://embernetplay.link/m?scheme=javascript#${BRIDGE}/${MATCH}`), `ember://tournament/open?bridge=${BRIDGE}&match=${MATCH}`, "only ember-test is accepted");
});

test("the connect Discord page follows the same scheme", () => {
  assert.equal(opens(`https://embernetplay.link/start?scheme=ember-test#${BRIDGE}`), `ember-test://discord/connect?bridge=${BRIDGE}`);
  assert.equal(opens(`https://embernetplay.link/start#${BRIDGE}`), `ember://discord/connect?bridge=${BRIDGE}`);
});
