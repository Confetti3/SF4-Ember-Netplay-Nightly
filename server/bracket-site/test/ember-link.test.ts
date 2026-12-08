// The scheme of "open in Ember" links: ember: unless the site is set to a test build's own.
import assert from "node:assert/strict";
import { test } from "node:test";

import { emberLinkPage, emberWebsite, gameUrl, matchPage, setEmberScheme, setLinkPage, setWebsite } from "../src/ember-link.ts";
import { gameLink } from "../src/replays.ts";
import { playUrl } from "../src/page-matches.ts";
import { foot, head } from "../src/style.ts";

test("links use ember: by default and the test build's scheme once set", () => {
  assert.equal(playUrl("brg_1", "emt_abc-1"), "https://embernetplay.link/m#brg_1/emt_abc-1");
  assert.equal(gameLink("brg_1", "emt_1", "0a0b0c0d"), "ember://replay?bridge=brg_1&match=emt_1&crc=0a0b0c0d");
  try {
    setEmberScheme("ember-test");
    assert.equal(playUrl("brg_1", "emt_abc-1"), "https://embernetplay.link/m?scheme=ember-test#brg_1/emt_abc-1");
    assert.equal(matchPage(), "https://embernetplay.link/m?scheme=ember-test#");
    assert.equal(gameLink("brg_1", "emt_1", "0a0b0c0d"), "ember-test://replay?bridge=brg_1&match=emt_1&crc=0a0b0c0d");
    assert.equal(gameUrl("x"), "ember-test://x");
  } finally {
    setEmberScheme("ember");
  }
  assert.equal(playUrl("brg_1", "emt_abc-1"), "https://embernetplay.link/m#brg_1/emt_abc-1");
});

test("only ember or ember-test is a scheme", () => {
  for (const bad of ["javascript", "ember-", "Ember", "ember:", "ember-x y", "https", "ember-qa"]) assert.throws(() => setEmberScheme(bad), /EMBER_LINK_SCHEME/, bad);
});

test("the link page is embernetplay.link unless set, and only a plain https origin is taken", () => {
  assert.equal(matchPage(), "https://embernetplay.link/m#");
  try {
    setLinkPage("https://ember.example.test");
    assert.equal(playUrl("brg_1", "emt_abc-1"), "https://ember.example.test/m#brg_1/emt_abc-1");
    setEmberScheme("ember-test");
    assert.equal(playUrl("brg_1", "emt_abc-1"), "https://ember.example.test/m?scheme=ember-test#brg_1/emt_abc-1");
    setLinkPage("https://ember.example.test:8443");
    assert.equal(matchPage(), "https://ember.example.test:8443/m?scheme=ember-test#");
  } finally {
    setEmberScheme("ember");
    setLinkPage("https://embernetplay.link");
  }
  assert.equal(emberLinkPage(), "https://embernetplay.link");
  for (const bad of ["http://ember.example.test", "https://ember.example.test/", "https://ember.example.test/x", "https://ember.example.test?a=1", "https://u:p@ember.example.test", "ember.example.test", "", "https://"]) {
    assert.throws(() => setLinkPage(bad), /EMBER_LINK_PAGE/, bad);
  }
  assert.equal(emberLinkPage(), "https://embernetplay.link", "a refused value changes nothing");
});

test("the header and footer link to embernetplay.link unless the website is set, and only a plain https origin is taken", () => {
  const page = () => head("A page") + foot();
  const hrefs = (html: string) => [...html.matchAll(/href="(https:\/\/[^"]*)"/g)].map((match) => match[1]!);
  const usual = page();
  assert.match(usual, /<a class="out" href="https:\/\/embernetplay\.link\/" rel="noopener">Ember site<\/a>/);
  assert.ok(usual.includes('<a href="https://embernetplay.link/rooms" rel="noopener">Public rooms</a>'));
  assert.ok(usual.includes('<a href="https://embernetplay.link/docs/code-of-conduct" rel="noopener">Code of conduct</a>'));
  assert.ok(usual.includes('<a href="https://embernetplay.link/assets/fonts/OFL.txt" rel="noopener">SIL Open Font License</a>'));
  try {
    setWebsite("https://ember.example.test");
    const set = page();
    assert.match(set, /<a class="out" href="https:\/\/ember\.example\.test\/" rel="noopener">Ember site<\/a>/);
    assert.ok(set.includes('<a href="https://ember.example.test/docs/install" rel="noopener">Install</a>'));
    assert.ok(set.includes('<a href="https://ember.example.test/assets/fonts/OFL.txt" rel="noopener">SIL Open Font License</a>'));
    assert.deepEqual(hrefs(set).filter((href) => href.includes("embernetplay.link")), [], "no link is left on the default website");
    assert.equal(set.replaceAll("https://ember.example.test", "https://embernetplay.link"), usual, "nothing else changes");
  } finally {
    setWebsite("https://embernetplay.link");
  }
  for (const bad of ["http://ember.example.test", "https://ember.example.test/", "https://ember.example.test/x", "https://u:p@ember.example.test", "ember.example.test", ""]) {
    assert.throws(() => setWebsite(bad), /EMBER_WEBSITE/, bad);
  }
  assert.equal(emberWebsite(), "https://embernetplay.link", "a refused value changes nothing");
});
