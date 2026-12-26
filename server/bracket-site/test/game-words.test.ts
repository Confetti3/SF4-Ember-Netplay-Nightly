// The site names an event's states, moves and desk actions with the game's
// own words: the game's English catalog (locales/en.po) is the reference.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { adminPage } from "../src/admin-page.ts";
import { deskPage } from "../src/desk.ts";
import { tag } from "../src/page.ts";
import type { Tournament } from "../src/tournament.ts";

const catalog = readFileSync(new URL("../../../locales/en.po", import.meta.url), "utf8");
/** The game's English text of a catalog key. */
function game(key: string): string {
  const found = new RegExp(`msgid "${key.replaceAll(".", "\\.")}"\\r?\\nmsgstr "([^"]+)"`).exec(catalog);
  assert.ok(found, `the game's catalog has ${key}`);
  return found[1]!;
}

const desk = deskPage({ name: "Organizer", organizer: true, admin: true, discord: "300000000000000001" });
const STATES = ["draft", "planned", "sign_ups", "check_in", "live", "finished", "archived", "cancelled"] as const;

test("an event's state has the game's name on the desk, the admin page and the public tag", () => {
  const admin = adminPage({ name: "Admin", admin: true });
  for (const state of STATES) {
    const name = game(`desk.site.${state}`);
    assert.ok(desk.includes(`${state}: "${name}"`), `desk: ${state} is ${name}`);
    assert.ok(admin.includes(`${state}: "${name}"`), `admin: ${state} is ${name}`);
    // The public page shows an archived event as finished: its visitors are told nothing about the archive.
    if (state !== "archived") assert.equal(tag({ state } as Tournament), `<span class="tag ${state}">${name}</span>`);
  }
});

test("the desk's moves and set actions have the game's labels", () => {
  for (const move of ["plan", "open_sign_ups", "close_sign_ups", "open_check_in", "reopen_sign_ups", "archive", "cancel"]) {
    assert.ok(desk.includes(`${move}: "${game(`desk.move.${move}`)}"`), move);
  }
  assert.ok(desk.includes(`start: "${game("desk.start")}"`));
  // The tab that lists the sets is named as the game's desk names its list.
  assert.ok(desk.includes(`["sets", "${game("desk.view.queue")}"]`));
  assert.ok(!desk.includes("Matches"), "one word for the sets");
  for (const key of ["desk.hold", "desk.release", "desk.call"]) assert.ok(desk.includes(`"${game(key)}"`) || desk.includes(`>${game(key)}<`), key);
  for (const key of ["desk.need.no_ember_id", "desk.need.not_checked_in"]) assert.ok(desk.includes(`"${game(key)}"`), key);
  assert.ok(!desk.includes("No Ember link"));
});

test("the create and settings forms name their fields as the game's event form does", () => {
  for (const key of ["desk.draft.title", "desk.draft.first_to", "tm.draft.cap"]) {
    const label = game(key);
    assert.ok(desk.includes(`cfield("${label}"`), `create: ${label}`);
  }
  for (const key of ["desk.draft.first_to", "tm.draft.cap"]) assert.ok(desk.includes(`<label class="stack">${game(key)} <input`), `settings: ${game(key)}`);
});
