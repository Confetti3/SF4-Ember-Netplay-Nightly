// The desk's Sets tab: how a set stands in words, one button a row for what its
// state asks, the rest under More, and what Start says before it starts.
import assert from "node:assert/strict";
import { test } from "node:test";

import { deskPage } from "../src/desk.ts";

const script = /<script>(const ME[\s\S]*?)\nonhashchange = route;/.exec(deskPage({ name: "Organizer", organizer: true, discord: "300000000000000001" }))![1]!;
const desk = new Function(`${script}\nreturn { setsPanel, startAsks };`)() as { setsPanel: (t: object, name: (entry: string | null) => string) => string; startAsks: (t: object) => string };

const entrants = [{ ember_id: "a", name: "Ann" }, { ember_id: "b", name: "Bo" }];
const set = (id: string, extra: object = {}) => ({ id, status: "open", round: 1, position: 0, round_label: "Round 1", entries: ["a", "b"], ...extra });
const name = (entry: string | null) => entrants.find((each) => each.ember_id === entry)?.name ?? "TBD";
/** Each row of the tab, by its set: the whole row, the buttons in it and those under More. */
function rows(state: string, sets: object[], extra: object = {}) {
  const html = desk.setsPanel({ id: "cup", state, entrants, sets, ...extra }, name);
  const labels = (part: string) => [...part.matchAll(/<(?:button|a)\b[^>]*>([^<]+)</g)].map(([, label]) => label!);
  return new Map([...html.matchAll(/<tr data-status.*?<\/tr>/g)].map(([row]) => {
    const more = /<details class="more">.*<\/details>/.exec(row)?.[0] ?? "";
    return [/id="games-([^"]+)"/.exec(row)![1]!, { row, main: labels(row.replace(more, "")), more: labels(more) }] as const;
  }));
}

test("each set has one button for what its state asks, and the rest under More", () => {
  const since = new Date(Date.now() - 12 * 60_000).toISOString();
  const shown = rows("live", [
    set("done", { status: "decided", scores: [2, 1] }),
    set("later", { status: "pending", entries: ["a", null] }),
    set("ready"),
    set("held", { held: true }),
    set("late", { need: { reason: "waiting", since } }),
    set("review", { underway: true, ember_match: "emt", need: { reason: "review" } }),
  ]);
  assert.deepEqual([...shown.keys()], ["review", "late", "held", "ready", "later", "done"], "what waits for the organizer first");
  assert.deepEqual([...shown.values()].map((each) => each.main), [["Open games"], ["Call again"], ["Let go"], ["Enter result"], ["Put on stream"], ["Correct score"]]);
  assert.match(shown.get("review")!.row, />Needs review<.*A game ended in a disconnect or the two games disagreed\./);
  assert.match(shown.get("late")!.row, />Not started<\/span> for 12 min/);
  assert.deepEqual(shown.get("review")!.more, ["Enter result", "Call again", "Hold", "No-show…", "Put on stream"]);
  assert.match(shown.get("review")!.row, /aria-label="More for Ann vs Bo"/);
  assert.doesNotMatch(shown.get("later")!.row, /class="more"/, "nothing else to do");
  for (const { row } of shown.values()) assert.ok(!row.includes("primary"));
});

test("a set the stream holds says so and is let go under More, and one on stream is not put there again", () => {
  const shown = rows("live", [set("a1", { start_held: true, stream_hold: true }), set("a2", { start_held: true, position: 1 })], { stream: { set: "a1" } });
  assert.deepEqual(shown.get("a1")!.main, ["Enter result"]);
  assert.match(shown.get("a1")!.row, />Held for the stream<.*>On stream<.*data-held="false">Let go</);
  assert.ok(!shown.get("a1")!.more.includes("Put on stream"));
  assert.deepEqual(shown.get("a2")!.main, ["Let go"], "a game held between two games of the set is the desk's to let go");
});

test("the filter starts on what is to do, else on every set", () => {
  const pressed = (state: string, sets: object[]) => /data-sets="(\w+)" aria-pressed="true">([^<]+)</.exec(desk.setsPanel({ id: "cup", state, entrants, sets }, name))!.slice(1);
  assert.deepEqual(pressed("live", [set("a"), set("b", { status: "pending" })]), ["open", "To do (1)"]);
  assert.deepEqual(pressed("live", [set("b", { status: "pending" })]), ["all", "All (1)"]);
  assert.deepEqual(pressed("finished", [set("a", { status: "decided" })]), ["all", "All (1)"]);
});

test("Start says how many it leaves out and why", () => {
  const t = { title: "Cup", check_in: true, entrants: [{ ember_id: "a", checked_in: true }, { ember_id: null, checked_in: true }, { ember_id: "c", checked_in: false }] };
  assert.equal(desk.startAsks(t), "Start Cup now? 2 players are left out: not checked in, no Ember ID, unless connected since.");
  assert.equal(desk.startAsks({ ...t, entrants: t.entrants.slice(0, 1) }), "Start Cup now?");
  assert.equal(desk.startAsks({ ...t, check_in: false, test_players: true }), "Start Cup now?", "test players play");
});

test("a set a player reported says so in their words, comes first and can be marked handled", () => {
  const problems = [{ id: "problem-b-1", set: "b", from: "<Ann>", text: "wrong <score>" }];
  const shown = rows("live", [set("a"), set("b", { position: 1, problems }), set("c", { position: 2, status: "decided", scores: [2, 0], problems })]);
  assert.deepEqual([...shown.keys()], ["b", "a", "c"]);
  assert.match(shown.get("b")!.row, />Problem reported<\/span> <span class="note">&#60;Ann&#62;: wrong &#60;score&#62;</);
  assert.deepEqual(shown.get("b")!.main, ["Enter result"]);
  assert.ok(shown.get("b")!.more.includes("Problem handled"));
  assert.doesNotMatch(shown.get("c")!.row, /Problem/, "a set that is over is done with");
});
