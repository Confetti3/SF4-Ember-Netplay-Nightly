import assert from "node:assert/strict";
import { test } from "node:test";

import { teamAwards } from "../src/awards.ts";
import { placements, standings } from "../src/league.ts";
import { enterTeam, reportLeg, seedTeams, shownTie, submitOrder, begin, withdrawTeam, addMember, removeMember, type Team } from "../src/team.ts";
import { answer } from "../src/event-teams.ts";
import { move, settle, withdraw, type Tournament } from "../src/tournament.ts";

const AT = "2026-12-01T20:00:00.000Z";

/** Team `x` with players x1, x2, ... (Discord `x<n>`, Ember `ex<n>`). */
function team(x: string, size: number, subs = 0): Team {
  const members = Array.from({ length: size + subs }, (_, i) => ({ discord: `${x}${i + 1}`, name: `${x.toUpperCase()}${i + 1}`, role: i < size ? ("starter" as const) : ("sub" as const) }));
  return { id: x, name: `Team ${x.toUpperCase()}`, captain: `${x}1`, members, created_at: AT };
}

function event(mode: "crew" | "points", size: number): Tournament {
  return { id: "t", title: "Teams", games_to_win: 2, check_in: false, cap: null, starts_at: null, season: "s1", organizers: [], state: "sign_ups", entrants: [], rounds: 0, sets: [], log: [], team: { size, mode }, teams: [] };
}

/** Enters a standing team and every member accepts. */
function enterAll(t: Tournament, each: Team): void {
  enterTeam(t, each, false, AT);
  for (const request of t.requests!.filter((one) => one.team === each.id)) answer(t, each.id, request.discord, true);
}

/** Enters the teams, links every player, and starts the bracket. */
function started(mode: "crew" | "points", size: number, teams: Team[]): Tournament {
  const t = event(mode, size);
  for (const each of teams) enterAll(t, each);
  for (const entrant of t.entrants) entrant.ember_id = `e${entrant.discord}`;
  move(t, "start", "o", AT);
  return t;
}

/** The open leg's winner by Discord ID, 2-0. */
function win(t: Tournament, setId: string, discord: string): void {
  const leg = t.ties!.find((tie) => tie.set === setId)!.legs.find((each) => !each.winner && each.entries.includes(`e${discord}`))!;
  const other = leg.entries.find((entry) => entry !== `e${discord}`)!;
  reportLeg(t, leg.id, { winner: `e${discord}`, scores: { [`e${discord}`]: 2, [other]: 0 }, key: null }, AT);
}

test("rosters: members once, at most 15 (10 players and 5 substitutes), the captain stays", () => {
  const a = team("a", 2);
  assert.throws(() => addMember(a, { discord: "a2", name: "A2", role: "sub" }), /already/);
  assert.throws(() => removeMember(a, "a1"), /captain stays/);
  removeMember(a, "a2");
  for (let n = 2; n <= 15; n++) addMember(a, { discord: `a${n}`, name: `A${n}`, role: n <= 10 ? "starter" : "sub" });
  assert.throws(() => addMember(a, { discord: "a16", name: "A16", role: "sub" }), /at most 15/);
});

test("a standing team enters: its captain is in, each other member is asked and plays only after accepting", () => {
  const t = event("crew", 3);
  const a = team("a", 3, 1);
  enterTeam(t, a, false, AT);
  assert.deepEqual([t.teams![0]!.players, t.entrants.map((each) => each.discord)], [["a1"], ["a1"]], "only the captain at first");
  assert.deepEqual(t.requests!.map((each) => [each.discord, !!each.sub]), [["a2", false], ["a3", false], ["a4", true]]);
  assert.deepEqual(t.feed!.at(-1)!.mentions, ["a2", "a3", "a4"]);
  assert.match(t.feed!.at(-1)!.text, /^Team A entered Teams\. A2, A3, A4: accept on the tournament's page/);
  // Accepting signs a member up and puts them in; a substitute joins as one.
  answer(t, "a", "a2", true, "ea2");
  answer(t, "a", "a4", true, null);
  answer(t, "a", "a3", false);
  assert.deepEqual([t.teams![0]!.players, t.teams![0]!.subs, t.entrants.find((each) => each.discord === "a2")!.ember_id], [["a1", "a2", "a4"], ["a4"], "ea2"]);
  a.members.push({ discord: "a9", name: "A9", role: "starter" });
  assert.equal(t.requests!.length, 0, "a later roster change does not reach the entry");
  assert.throws(() => enterTeam(t, a, false, AT), /already entered/);
  assert.throws(() => enterTeam(t, { ...team("b", 3), captain: "a2", members: [...team("b", 2).members, { discord: "a2", name: "A2", role: "starter" }] }, false, AT), /A2 is already entered/);
  assert.throws(() => enterTeam(t, team("c", 2), false, AT), /at least 3/);
  // Withdrawn, the team breaks up and its players stay signed up.
  withdrawTeam(t, "a");
  assert.deepEqual([t.teams, t.entrants.map((each) => [each.discord, each.team ?? null])], [[], [["a1", null], ["a2", null], ["a4", null]]]);
});

test("the start drops a team without enough linked players and brackets the rest", () => {
  const t = event("points", 2);
  for (const each of [team("a", 2), team("b", 2), team("c", 2)]) enterAll(t, each);
  for (const entrant of t.entrants) entrant.ember_id = entrant.discord === "c2" ? null : `e${entrant.discord}`;
  assert.deepEqual(seedTeams(t).dropped.map((each) => each.id), ["c"]);
  move(t, "start", "o", AT);
  assert.deepEqual([t.sets.length, t.sets[0]!.entries, t.entrants.length, t.log.at(-1)!.note], [1, ["a", "b"], 4, "dropped Team C"]);
});

test("crew battle: winner stays on, the loser's team sends its next, a team out of players loses", () => {
  const t = started("crew", 3, [team("a", 3), team("b", 3)]);
  submitOrder(t, "r1-1", "a", ["a1", "a2", "a3"]);
  assert.deepEqual(shownTie(t.ties![0]!).orders, [null, null], "blind until both are in");
  assert.deepEqual(shownTie(t.ties![0]!).orders_in, [true, false]);
  assert.equal(t.ties![0]!.legs.length, 0);
  submitOrder(t, "r1-1", "b", ["b3", "b1", "b2"]);
  assert.deepEqual(t.ties![0]!.legs.map((leg) => leg.entries), [["ea1", "eb3"]]);
  win(t, "r1-1", "a1"); // a1 stays, b1 comes in
  win(t, "r1-1", "a1"); // b2 comes in
  win(t, "r1-1", "b2"); // b2 stays, a2 comes in
  assert.deepEqual(t.ties![0]!.legs.map((leg) => leg.entries.join(" v ")), ["ea1 v eb3", "ea1 v eb1", "ea1 v eb2", "ea2 v eb2"]);
  win(t, "r1-1", "a2");
  assert.deepEqual([t.sets[0]!.winner, t.sets[0]!.scores], ["a", [2, 0]], "two of A's players left standing");
  settle(t, AT);
  assert.equal(t.state, "finished");
  assert.equal(t.report, undefined, "a team event has no singles report");
  // Everyone who played a leg gets the team's place; a3 never played.
  assert.deepEqual(Object.fromEntries(placements(t)), { a1: 1, a2: 1, b1: 2, b2: 2, b3: 2 });
  assert.deepEqual(teamAwards(t, AT).map((award) => [award.discord, award.kind, award.detail]).slice(0, 2), [["a1", "champion", "1st place with Team A"], ["a2", "champion", "1st place with Team A"]]);
});

test("points: order k meets order k at once; a level score goes to an ace match between the firsts", () => {
  const t = started("points", 2, [team("a", 2, 1), team("b", 2)]);
  submitOrder(t, "r1-1", "a", ["a3", "a1"]);
  assert.throws(() => submitOrder(t, "r1-1", "b", ["b1", "b1"]), /different players/);
  assert.throws(() => submitOrder(t, "r1-1", "b", ["b1", "a1"]), /different players/);
  submitOrder(t, "r1-1", "b", ["b1", "b2"]);
  assert.deepEqual(t.ties![0]!.legs.map((leg) => [leg.id, leg.entries]), [["r1-1-g1", ["ea3", "eb1"]], ["r1-1-g2", ["ea1", "eb2"]]]);
  win(t, "r1-1", "a3");
  win(t, "r1-1", "b2");
  assert.equal(t.sets[0]!.winner, null);
  assert.deepEqual(t.ties![0]!.legs.at(-1)!.entries, ["ea3", "eb1"], "the ace match");
  win(t, "r1-1", "b1");
  assert.deepEqual([t.sets[0]!.winner, t.sets[0]!.scores], ["b", [1, 2]]);
  assert.throws(() => submitOrder(t, "r1-1", "a", ["a1", "a2"]), /begun/);
});

test("an organizer begins a tie with the team's first players for a missing order", () => {
  const t = started("points", 2, [team("a", 2, 1), team("b", 2)]);
  submitOrder(t, "r1-1", "b", ["b2", "b1"]);
  begin(t, "r1-1");
  assert.deepEqual(t.ties![0]!.legs.map((leg) => leg.entries), [["ea1", "eb2"], ["ea2", "eb1"]]);
});

test("a team event counts for the season: each player who played gets the team's points", () => {
  const t = started("crew", 2, [team("a", 2), team("b", 2)]);
  begin(t, "r1-1");
  win(t, "r1-1", "a1");
  win(t, "r1-1", "a1");
  settle(t, AT);
  const rows = standings({ id: "s1", title: "S1", points: { "1": 10, "2": 6 }, best_of: null }, [t]);
  assert.deepEqual(rows.map((row) => [row.name, row.points, row.sets_won]), [["A1", 10, 2], ["B1", 6, 0], ["B2", 6, 0]]);
});

test("a disqualified player's leg goes to the other unplayed, the tie moves on, and they earn no season points", () => {
  const t = started("crew", 2, [team("a", 2), team("b", 2)]);
  begin(t, "r1-1");
  withdraw(t, "b1", { why: "dq", at: AT, by: "o" });
  const tie = t.ties![0]!;
  assert.deepEqual([tie.legs[0]!.winner, tie.legs[0]!.scores, tie.legs[0]!.forfeit], ["ea1", null, "dq"]);
  assert.deepEqual(tie.legs[1]!.entries, ["ea1", "eb2"], "B's next player comes in");
  win(t, "r1-1", "b2");
  win(t, "r1-1", "b2");
  settle(t, AT);
  assert.deepEqual([t.sets[0]!.winner, t.state], ["b", "finished"]);
  assert.ok(t.feed!.some((item) => item.text === "Team B beats Team A 1-0."));
  const rows = standings({ id: "s1", title: "S1", points: { "1": 10, "2": 6 }, best_of: null }, [t]);
  // b1 played (a forfeit) and is disqualified: nothing. The forfeit counts as no set for anyone.
  assert.deepEqual(rows.map((row) => [row.name, row.points, row.sets_won, row.sets_lost]), [["B2", 10, 2, 0], ["A1", 6, 0, 1], ["A2", 6, 0, 1]]);
});

test("a team that can no longer field enough players loses the tie unplayed", () => {
  const t = started("points", 2, [team("a", 2), team("b", 2)]);
  withdraw(t, "a2", { why: "withdrew", at: AT, by: "a2" });
  begin(t, "r1-1", AT);
  assert.deepEqual([t.sets[0]!.winner, t.sets[0]!.scores, t.sets[0]!.forfeit, t.ties![0]!.legs], ["b", null, "withdrew", []]);
});

test("a 10v10 crew battle with substitutes: the roster holds them, and the tie lasts up to 19 legs", () => {
  const t = started("crew", 10, [team("a", 10, 5), team("b", 10, 5)]);
  assert.equal(t.teams![0]!.players.length, 15);
  begin(t, "r1-1");
  // Each side wins in turn: everyone goes out but A's last player.
  for (let leg = 0; !t.sets[0]!.winner; leg++) {
    const open = t.ties![0]!.legs.at(-1)!;
    win(t, "r1-1", open.entries[leg % 2]!.slice(1));
  }
  assert.deepEqual([t.ties![0]!.legs.length, t.sets[0]!.winner, t.sets[0]!.scores], [19, "a", [1, 0]]);
});
