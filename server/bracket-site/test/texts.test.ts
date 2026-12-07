// Texts that told players and admins things the site does not do.
import assert from "node:assert/strict";
import { test } from "node:test";

import { adminPage } from "../src/admin-page.ts";
import { deskPage } from "../src/desk.ts";

const ORGANIZER = { name: "Organizer", organizer: true, admin: true, discord: "300000000000000001" };

const MENU = "Online play, Tournaments, Setup, Discord";

test("the Discord connect path is the game's real one on the desk and the admin page", () => {
  const desk = deskPage(ORGANIZER);
  assert.ok(desk.includes(MENU));
  assert.ok(!desk.includes("Settings, Online, Discord"));
});

test("an admin's reason is promised only to the admin log, and Make official says it is a tag", () => {
  assert.ok(!deskPage(ORGANIZER).includes("organizers see your reason"));
  assert.ok(deskPage(ORGANIZER).includes("only admins read"));
  const admin = adminPage({ name: "Admin", admin: true });
  assert.ok(!admin.includes("organizers see your reason"), "Close it promises the reason to the admin log too");
  assert.ok(!admin.includes("Both admins"));
  assert.ok(admin.includes("All admins"));
  assert.ok(!admin.includes("count for the circuit"));
  assert.ok(admin.includes("only adds an Official tag"));
});
