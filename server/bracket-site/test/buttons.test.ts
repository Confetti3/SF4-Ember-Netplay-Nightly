// What the pages share: a way back is a button, and what an action answers
// stays in view however far the page is scrolled.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { adminPage } from "../src/admin-page.ts";
import { deskPage } from "../src/desk.ts";

test("every way back on the desk is a button", () => {
  const src = new URL("../src/", import.meta.url);
  const back = readdirSync(src).filter((file) => file.endsWith(".ts")).flatMap((file) => readFileSync(new URL(file, src), "utf8").match(/<a[^<>]*(?:>|'>)← /g) ?? []);
  assert.ok(back.length >= 6, `found ${back.length}`);
  for (const link of back) assert.match(link, /^<a class="button ghost back"/);
});

test("the desk and the admin page answer an action where it can be seen", () => {
  for (const html of [deskPage({ name: "Ann", organizer: true }), adminPage({ name: "Ann", admin: true })]) {
    assert.match(html, /<p class="toast error" id="error" role="alert"><\/p>\s*<p class="toast" id="said" role="status"><\/p>/);
    assert.match(html, /\.toast \{ position: fixed;/);
    assert.equal(html.match(/function said\(/g)?.length, 1);
  }
});
