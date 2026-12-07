// The scheme of "open in Ember" links: ember: unless the site is set to a test build's own.
import assert from "node:assert/strict";
import { test } from "node:test";

import { emberLinkPage, gameUrl, matchPage, setEmberScheme, setLinkPage } from "../src/ember-link.ts";
import { gameLink } from "../src/replays.ts";
import { playUrl } from "../src/page-matches.ts";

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
