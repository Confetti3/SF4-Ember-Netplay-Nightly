import assert from "node:assert/strict";
import { test } from "node:test";

import { correct, report, status, type BracketSet } from "../src/bracket.ts";
import { groupSection } from "../src/group-page.ts";
import { page } from "../src/page.ts";
import { groupPlaces, isDouble, table } from "../src/group.ts";
import { placements, standings } from "../src/league.ts";
import { enter, move, tidy, withdraw, type Tournament } from "../src/tournament.ts";

const AT = "2026-12-01T20:00:00.000Z";

function started(count: number, format: "swiss" | "round_robin", rule: Tournament["group_rule"] = { rounds: null, pools: 1, cut: null }): Tournament {
  const t: Tournament = { id: "g", title: "G", games_to_win: 2, check_in: false, cap: null, starts_at: null, season: "s1", organizers: [], state: "sign_ups", entrants: [], rounds: 0, sets: [], log: [], format, group_rule: rule };
  for (let n = 1; n <= count; n++) enter(t, { discord: `d${n}`, name: `P${n}`, ember_id: `e${n}`, checked_in: false }, false);
  move(t, "start", "o", AT);
  tidy(t, AT);
  return t;
}

const open = (t: Tournament) => t.sets.filter((set) => status(set) === "open" && !set.winner);
const seedOf = (ember: string) => Number(ember.slice(1));

/** Plays every open set, the better seed winning 2-1 (or `pick` choosing), then lets the site move on. */
function playRound(t: Tournament, pick = (set: BracketSet) => (seedOf(set.entries[0]!) < seedOf(set.entries[1]!) ? set.entries[0]! : set.entries[1]!)): void {
  for (const set of open(t)) {
    const winner = pick(set);
    const loser = set.entries.find((entry) => entry !== winner)!;
    report(t.sets, set.id, { winner, scores: { [winner]: 2, [loser]: 1 }, key: null }, t.rounds, isDouble(t));
  }
  tidy(t, AT);
}

const pairs = (sets: BracketSet[]) => sets.map((set) => set.entries.map((entry) => seedOf(entry!)).join("v"));
const met = (t: Tournament) => t.sets.filter((set) => set.pool !== undefined).map((set) => [...set.entries].sort().join(" "));

test("Swiss: round one is upper half against lower half, later rounds pair equal scores, never twice the same pair", () => {
  const t = started(8, "swiss");
  assert.deepEqual(t.group!.rounds, [3], "ceil(log2(8))");
  assert.deepEqual(pairs(open(t)), ["1v5", "2v6", "3v7", "4v8"]);
  assert.equal(t.sets[0]!.label, "Swiss round 1");
  playRound(t);
  // 1, 2, 3, 4 have a win: 1 v 3 and 2 v 4; the rest 5 v 7, 6 v 8.
  assert.deepEqual(pairs(open(t)), ["1v3", "2v4", "5v7", "6v8"]);
  playRound(t);
  playRound(t);
  assert.equal(t.state, "finished");
  assert.equal(new Set(met(t)).size, met(t).length, "no rematch");
  assert.deepEqual(table(t, 0).slice(0, 3).map((row) => [row.name, row.wins, row.losses]), [["P1", 3, 0], ["P2", 2, 1], ["P3", 2, 1]]);
  assert.deepEqual(Object.fromEntries(placements(t)), { d1: 1, d2: 2, d3: 3, d4: 4, d5: 5, d6: 6, d7: 7, d8: 8 });
  assert.ok(t.report, "a singles report at the end");
});

test("Swiss byes: each round to the lowest-ranked player without one, counted as a match won", () => {
  const t = started(5, "swiss");
  assert.deepEqual([t.group!.rounds, t.group!.byes], [[3], [{ pool: 0, round: 1, entry: "e5" }]]);
  playRound(t);
  playRound(t);
  const byes = t.group!.byes.map((each) => each.entry);
  assert.equal(new Set(byes).size, 3, "three different players");
  assert.equal(table(t, 0).find((row) => row.ember === "e5")!.byes, 1);
  // P5 lost nothing it played and has its bye as a win.
  const five = table(t, 0).find((row) => row.ember === "e5")!;
  assert.equal(five.wins, five.byes + t.sets.filter((set) => set.winner === "e5").length);
});

test("Buchholz breaks a tie on wins in Swiss: the stronger opponents first", () => {
  const t = started(4, "swiss", { rounds: 2, pools: 1, cut: null });
  // Round 1: 1v3, 2v4; 3 and 4 win. Round 2: 3v4 (winners), 1v2 (losers).
  playRound(t, (set) => (set.entries.includes("e3") ? "e3" : "e4"));
  assert.deepEqual(pairs(open(t)), ["3v4", "1v2"]);
  playRound(t, (set) => (set.entries.includes("e4") ? "e4" : "e1"));
  const rows = table(t, 0);
  // P3 and P1 are on one win: P3 met P1 and P4 (1 + 2), P1 met P3 and P2 (1 + 0).
  assert.deepEqual(rows.map((row) => [row.name, row.wins, row.buchholz]), [["P4", 2, 1], ["P3", 1, 3], ["P1", 1, 1], ["P2", 0, 3]]);
});

test("Swiss: a player who withdrew is not paired again, and a disqualified one's open set is a walkover with no games", () => {
  const t = started(6, "swiss", { rounds: 3, pools: 1, cut: null });
  withdraw(t, "d6", { why: "withdrew", at: AT, by: "d6" });
  const walked = t.sets.find((set) => set.entries.includes("e6"))!;
  assert.deepEqual([walked.winner, walked.scores, walked.forfeit], ["e3", null, "withdrew"]);
  playRound(t);
  assert.ok(!open(t).some((set) => set.entries.includes("e6")), "not paired again");
  assert.equal(t.group!.byes.at(-1)!.round, 2, "five left: a bye");
  withdraw(t, "d1", { why: "dq", at: AT, by: "o" });
  const forfeit = t.sets.find((set) => set.round === 2 && set.entries.includes("e1"))!;
  assert.deepEqual([forfeit.forfeit, forfeit.scores], ["dq", null]);
  // P2 beat P5 2-1, then met P1 (disqualified): two wins, the walkover adds no games.
  assert.deepEqual(forfeit.entries.slice().sort(), ["e1", "e2"]);
  const two = table(t, 0).find((row) => row.ember === "e2")!;
  assert.deepEqual([two.wins, two.game_diff], [2, 1]);
  playRound(t);
  assert.ok(!open(t).some((set) => set.entries.includes("e1") || set.entries.includes("e6")), "neither is paired in round 3");
  playRound(t);
  assert.equal(t.state, "finished");
  // A disqualified player earns no season points.
  const rows = standings({ id: "s1", title: "S1", points: { "1": 10, "*": 1 }, best_of: null }, [t]);
  assert.ok(!rows.some((row) => row.discord === "d1"));
});

test("round robin: everyone plays everyone once, an odd pool sits one out each round, byes are not wins", () => {
  const four = started(4, "round_robin");
  for (let round = 0; round < 3; round++) playRound(four);
  assert.equal(four.state, "finished");
  assert.deepEqual(met(four).sort(), ["e1 e2", "e1 e3", "e1 e4", "e2 e3", "e2 e4", "e3 e4"]);
  assert.equal(four.sets[0]!.label, "Round robin, round 1");
  const five = started(5, "round_robin");
  assert.deepEqual(five.group!.rounds, [5]);
  for (let round = 0; round < 5; round++) playRound(five);
  assert.equal(new Set(met(five)).size, 10);
  assert.deepEqual(five.group!.byes.map((each) => each.entry).sort(), ["e1", "e2", "e3", "e4", "e5"]);
  assert.deepEqual(table(five, 0).map((row) => [row.name, row.wins]), [["P1", 4], ["P2", 3], ["P3", 2], ["P4", 1], ["P5", 0]]);
});

test("round robin pools by snake seeding, head-to-head breaks a tie on wins, and a top cut plays single elimination", () => {
  const t = started(6, "round_robin", { rounds: null, pools: 2, cut: 4 });
  assert.deepEqual(t.group!.pools, [["e1", "e4", "e5"], ["e2", "e3", "e6"]]);
  assert.match(t.sets[0]!.label!, /^Pool A, round 1$/);
  // Pool A: P4 beats P1, P1 beats P5, P5 beats P4: one win each, then set and game difference are level; head-to-head among all three is one each, so seed decides.
  const upset = new Map([["e1 e4", "e4"], ["e1 e5", "e1"], ["e4 e5", "e5"]]);
  for (let round = 0; round < 3; round++) playRound(t, (set) => upset.get([...set.entries].sort().join(" ")) ?? (seedOf(set.entries[0]!) < seedOf(set.entries[1]!) ? set.entries[0]! : set.entries[1]!));
  assert.deepEqual(table(t, 0).map((row) => [row.name, row.wins, row.head_to_head]), [["P1", 1, 1], ["P4", 1, 1], ["P5", 1, 1]]);
  // Group over: the cut is the two of each pool. P2 won pool B on 2 wins, so seeds 1 P2, 2 P1, 3 P3 (B), 4 P4 (A): no pool mates meet first.
  const cut = t.sets.filter((set) => set.pool === undefined);
  assert.equal(t.rounds, 2);
  assert.deepEqual(pairs(cut.filter((set) => set.round === 1)), ["2v4", "1v3"]);
  playRound(t);
  playRound(t);
  assert.equal(t.state, "finished");
  assert.deepEqual(Object.fromEntries(groupPlaces(t)), { e1: 1, e2: 2, e3: 3, e4: 3, e5: 5, e6: 6 });
});

test("a group set's result moves no one on, and a cut's bracket ignores group rounds of the same number", () => {
  const t = started(4, "swiss", { rounds: 2, pools: 1, cut: 2 });
  playRound(t);
  playRound(t);
  const final = t.sets.find((set) => set.pool === undefined)!;
  assert.deepEqual([t.rounds, final.round, final.id, pairs([final])], [1, 1, "r1-1", ["1v2"]]);
  assert.equal(t.sets.filter((set) => set.pool !== undefined && set.round === 1).every((set) => set.entries.every(Boolean)), true, "group round 1 untouched");
  playRound(t);
  assert.equal(t.state, "finished");
  assert.deepEqual(Object.fromEntries(groupPlaces(t)), { e1: 1, e2: 2, e3: 3, e4: 4 });
});

test("correcting a group set changes the standings only: no later set is touched", () => {
  const t = started(4, "swiss", { rounds: 2, pools: 1, cut: null });
  playRound(t);
  const round2 = JSON.stringify(t.sets.filter((set) => set.round === 2));
  correct(t.sets, "s1-1", { winner: "e3", scores: { e1: 0, e3: 2 }, key: null }, t.rounds);
  assert.equal(JSON.stringify(t.sets.filter((set) => set.round === 2)), round2);
  assert.deepEqual(table(t, 0).find((row) => row.ember === "e3")!.wins, 1);
});

test("a Swiss bye is no opponent in Buchholz: not for the player who had it, and its win does not raise their opponents'", () => {
  const t = started(5, "swiss", { rounds: 3, pools: 1, cut: null });
  for (let round = 0; round < 3; round++) playRound(t);
  assert.equal(t.group!.byes.length, 3);
  const played = t.sets.filter((set) => set.pool !== undefined && set.winner);
  const setWins = (ember: string) => played.filter((set) => set.winner === ember).length;
  for (const row of table(t, 0)) {
    // Buchholz is the opponents' wins in sets played: a bye adds no opponent and no win to it.
    const opponents = played.filter((set) => set.entries.includes(row.ember)).map((set) => set.entries.find((entry) => entry !== row.ember)!);
    assert.equal(row.buchholz, opponents.reduce((sum, other) => sum + setWins(other), 0), row.name);
    assert.equal(row.wins, setWins(row.ember) + row.byes, "the bye is still a full win in the player's own record");
  }
});

test("a double elimination cut: a Swiss of 6 into a top 4 with a losers side, a grand final reset, and places 1 to 4 then the standings", () => {
  const t = started(6, "swiss", { rounds: 3, pools: 1, cut: 4, cut_format: "double" });
  for (let round = 0; round < 3; round++) playRound(t);
  const cut = () => t.sets.filter((set) => set.pool === undefined);
  assert.equal(t.group!.cut_double, true);
  assert.deepEqual(pairs(cut().filter((set) => set.round === 1)), ["1v4", "2v3"], "same seeding as a single cut");
  assert.ok(cut().some((set) => set.round < 0), "a losers side");
  assert.match(groupSection(t), /top 4 go on to a double elimination bracket/);
  assert.match(page(t, null, false), /Losers bracket/);
  // Winners side to P1; P2 comes back through the losers side and wins the grand final twice.
  const p2 = (set: BracketSet) => (set.entries.includes("e2") ? "e2" : seedOf(set.entries[0]!) < seedOf(set.entries[1]!) ? set.entries[0]! : set.entries[1]!);
  playRound(t, (set) => (set.round > 0 && set.entries.includes("e1") ? "e1" : p2(set)));
  for (let guard = 0; guard < 6 && t.state === "live"; guard++) playRound(t, (set) => (set.round > 0 && set.round <= t.rounds && set.entries.includes("e1") ? "e1" : p2(set)));
  assert.equal(t.state, "finished");
  assert.deepEqual(cut().filter((set) => set.round > t.rounds).map((set) => set.winner), ["e2", "e2"], "the grand final and its reset");
  assert.deepEqual(Object.fromEntries(groupPlaces(t)), { e2: 1, e1: 2, e3: 3, e4: 4, e5: 5, e6: 6 });
  assert.deepEqual(Object.fromEntries(placements(t)), { d2: 1, d1: 2, d3: 3, d4: 4, d5: 5, d6: 6 });
});

test("a cut rule from before cut_format plays single elimination", () => {
  const t = started(4, "swiss", { rounds: 2, pools: 1, cut: 4 });
  playRound(t);
  playRound(t);
  assert.equal(t.group!.cut_double, undefined);
  assert.ok(!t.sets.some((set) => set.round < 0));
});
