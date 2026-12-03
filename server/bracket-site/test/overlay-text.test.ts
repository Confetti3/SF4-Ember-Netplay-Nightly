import { strict as assert } from "node:assert";
import { readdirSync } from "node:fs";
import { test } from "node:test";

import { OVERLAY_KEYS, OVERLAY_TEXT, textFor } from "../src/overlay-text.ts";

const gameLocales = readdirSync(new URL("../../../locales/", import.meta.url))
  .filter((name) => name.endsWith(".po"))
  .map((name) => name.slice(0, -3))
  .sort();

test("overlay text covers every locale of the game", () => {
  assert.deepEqual(Object.keys(OVERLAY_TEXT).sort(), gameLocales);
  assert.equal(gameLocales.length, 14);
});

test("every locale has every key, none empty", () => {
  for (const [lang, table] of Object.entries(OVERLAY_TEXT)) {
    assert.deepEqual(Object.keys(table).sort(), [...OVERLAY_KEYS].sort(), lang);
    for (const key of OVERLAY_KEYS) assert.ok(table[key].trim().length > 0, `${lang} ${key}`);
  }
});

test("placeholders survive translation", () => {
  for (const [lang, table] of Object.entries(OVERLAY_TEXT)) {
    for (const key of OVERLAY_KEYS) {
      const wants = ["overlay.round", "overlay.first_to", "overlay.pool", "overlay.game", "overlay.wins_set"].includes(key);
      assert.equal(table[key].includes("{n}"), wants, `${lang} ${key}`);
      assert.deepEqual(table[key].match(/\{[^}]*\}/g) ?? [], wants ? ["{n}"] : [], `${lang} ${key}`);
    }
  }
});

test("textFor falls back to English", () => {
  assert.equal(textFor("xx"), OVERLAY_TEXT.en);
  assert.equal(textFor(undefined), OVERLAY_TEXT.en);
  assert.equal(textFor("__proto__"), OVERLAY_TEXT.en);
  assert.equal(textFor("de")["overlay.final"], "Finale");
});
