// Teams formed in a team event: players sign up alone, start a team, ask
// others to join, and the captain's roles and default order decide who plays
// a tie that gets no order of its own (src/event-teams.ts).
import assert from "node:assert/strict";
import { test } from "node:test";

import { answer, callOrders, keepTeam, leave, place, requestJoin, setDefaultOrder, setRole, startTeam, withoutTeam } from "../src/event-teams.ts";
import { begin, enterTeam, submitOrder } from "../src/team.ts";
import { enter, move, type Tournament } from "../src/tournament.ts";

const AT = "2026-12-01T20:00:00.000Z";

/** A team event of `size` a side with players p1 to p`n` signed up on their own (Ember `ep<n>`). */
function event(size: number, n: number, cap: number | null = null): Tournament {
  const t: Tournament = { id: "t", title: "Trios", games_to_win: 2, check_in: false, cap, starts_at: null, season: null, organizers: ["o"], state: "sign_ups", entrants: [], rounds: 0, sets: [], log: [], team: { size, mode: "points" }, teams: [] };
  for (let i = 1; i <= n; i++) enter(t, { discord: `p${i}`, name: `P${i}`, ember_id: `ep${i}`, checked_in: false }, false);
  return t;
}
const team = (t: Tournament, id: string) => t.teams!.find((each) => each.id === id)!;
const teamOf = (t: Tournament, discord: string) => t.entrants.find((each) => each.discord === discord)!.team;

test("a player starts a team, asks others, and each accepts or declines; one team per player", () => {
  const t = event(2, 6, 2);
  const red = startTeam(t, "p1", "Red Fox", "RED", false);
  assert.deepEqual([red.id, red.captain, red.players, teamOf(t, "p1")], ["red-fox", "p1", ["p1"], "red-fox"]);
  assert.throws(() => startTeam(t, "p1", "Again", undefined, false), /already in a team/);
  assert.throws(() => startTeam(t, "p2", "red fox", undefined, false), /already called/);
  startTeam(t, "p2", "Blue", undefined, false);
  assert.throws(() => startTeam(t, "p3", "Green", undefined, false), /full: 2 teams/, "the cap counts teams");

  requestJoin(t, "red-fox", "p3", AT);
  requestJoin(t, "blue", "p3", AT);
  assert.throws(() => requestJoin(t, "red-fox", "p3", AT), /asked already/);
  assert.throws(() => requestJoin(t, "red-fox", "p2", AT), /already in a team/);
  // Discord pings the player asked, and no one else.
  assert.deepEqual(t.feed!.at(-1)!.mentions, ["p3"]);
  assert.match(t.feed!.at(-1)!.text, /Blue asks P3 to join their team/);

  answer(t, "blue", "p3", true);
  assert.deepEqual([team(t, "blue").players, teamOf(t, "p3")], [["p2", "p3"], "blue"]);
  assert.deepEqual(t.requests, [], "the request from Red Fox lapsed");
  assert.throws(() => answer(t, "red-fox", "p3", true), /no longer open/);

  requestJoin(t, "red-fox", "p4", AT);
  answer(t, "red-fox", "p4", false);
  assert.deepEqual([teamOf(t, "p4"), t.requests], [undefined, []]);
  assert.deepEqual(withoutTeam(t).map((each) => each.discord), ["p4", "p5", "p6"]);
});

test("leaving: a captain hands over, an empty team is gone, an organizer moves a player", () => {
  const t = event(2, 4);
  startTeam(t, "p1", "Red", undefined, false);
  requestJoin(t, "red", "p2", AT);
  answer(t, "red", "p2", true);
  leave(t, "p1", false);
  assert.deepEqual([team(t, "red").captain, team(t, "red").players, teamOf(t, "p1")], ["p2", ["p2"], undefined]);
  startTeam(t, "p3", "Blue", undefined, false);
  place(t, "blue", "p2");
  assert.deepEqual([t.teams!.map((each) => each.id), team(t, "blue").players], [["blue"], ["p3", "p2"]], "Red lost its last player");
  t.state = "live";
  assert.throws(() => leave(t, "p2", true), /fixed while live/);
});

test("the start drops a team short of players and lists players in no team; both captains are asked for orders once", () => {
  const t = event(2, 7);
  for (const [captain, name, mate] of [["p1", "A", "p2"], ["p3", "B", "p4"], ["p5", "C", null]] as const) {
    startTeam(t, captain, name, undefined, false);
    if (mate) place(t, name.toLowerCase(), mate);
  }
  requestJoin(t, "c", "p6", AT);
  move(t, "start", "o", AT);
  const said = t.feed!.filter((item) => item.kind === "state").map((item) => item.text);
  assert.ok(said.includes("Not in the bracket: C, 1 of 2 players can play (linked to Ember)."));
  assert.ok(said.includes("Not in the bracket, in no team: P6, P7."));
  assert.deepEqual([t.teams!.map((each) => each.id), t.entrants.length, t.requests], [["a", "b"], 4, undefined]);
  assert.equal(callOrders(t, AT), true);
  assert.deepEqual(t.feed!.at(-1)!.mentions, ["p1", "p3"]);
  assert.match(t.feed!.at(-1)!.text, /A vs B is next\. Captains, send your play order/);
  assert.equal(callOrders(t, AT), false, "pinged once per tie");
});

test("a tie without an order of its own plays the captain's default order, substitutes last", () => {
  const t = event(2, 6);
  startTeam(t, "p1", "A", undefined, false);
  for (const each of ["p2", "p3"]) place(t, "a", each);
  startTeam(t, "p4", "B", undefined, false);
  for (const each of ["p5", "p6"]) place(t, "b", each);
  // A: P3 first, then P1; P2 sits out. B sends nothing and plays its roster order.
  setRole(t, "a", "p2", "sub");
  setDefaultOrder(t, "a", ["p2", "p3", "p1"]);
  assert.throws(() => setDefaultOrder(t, "a", ["p3", "p1"]), /every member/);
  move(t, "start", "o", AT);
  begin(t, "r1-1", AT);
  assert.deepEqual(t.ties![0]!.orders, [["p3", "p1"], ["p4", "p5"]]);
  assert.deepEqual(t.ties![0]!.legs.map((leg) => leg.entries), [["ep3", "ep4"], ["ep1", "ep5"]]);
});

test("a captain swaps a substitute in for one tie", () => {
  const t = event(2, 6);
  startTeam(t, "p1", "A", undefined, false);
  for (const each of ["p2", "p3"]) place(t, "a", each);
  startTeam(t, "p4", "B", undefined, false);
  place(t, "b", "p5");
  setRole(t, "a", "p3", "sub");
  move(t, "start", "o", AT);
  submitOrder(t, "r1-1", "a", ["p3", "p1"]);
  submitOrder(t, "r1-1", "b", ["p5", "p4"]);
  assert.deepEqual(t.ties![0]!.legs.map((leg) => leg.entries), [["ep3", "ep5"], ["ep1", "ep4"]], "P3 plays this tie, P2 sits out");
  assert.deepEqual(t.teams!.find((each) => each.id === "a")!.subs, ["p3"], "the roles stay for the next tie");
});

test("after the event a captain keeps the team as a standing team, once; entered again, its members are asked", () => {
  const t = event(2, 4);
  startTeam(t, "p1", "Red", "RED", false);
  for (const each of ["p2", "p3"]) place(t, "red", each);
  setRole(t, "red", "p3", "sub");
  assert.throws(() => keepTeam(t, "red", "red", AT), /once the event is over/);
  t.state = "finished";
  const kept = keepTeam(t, "red", "red", AT);
  assert.deepEqual([kept.name, kept.tag, kept.captain, kept.size, kept.members.map((each) => [each.discord, each.name, each.role, !!each.invited])], ["Red", "RED", "p1", 2, [["p1", "P1", "starter", false], ["p2", "P2", "starter", false], ["p3", "P3", "sub", false]]]);
  assert.equal(t.teams![0]!.kept, "red");
  assert.throws(() => keepTeam(t, "red", "red-2", AT), /standing team already/);

  const next = event(2, 0);
  enterTeam(next, kept, false, AT);
  assert.deepEqual([next.teams![0]!.players, next.requests!.map((each) => each.discord)], [["p1"], ["p2", "p3"]]);
  next.state = "finished";
  assert.throws(() => keepTeam(next, "red", "red-3", AT), /standing team already/, "an entered standing team is one already");
});
