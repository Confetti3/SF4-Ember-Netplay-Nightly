// Overlays through a set (overlay-phase.ts): which plate each page shows in
// each phase, the result card when the set on stream ends, the desk's pin,
// hide and Manual, the OBS scene per phase, and the server's phase, last
// result and director in the overlay JSON.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { BracketSet } from "../src/bracket.ts";
import { FIGHTERS } from "../src/fighters.ts";
import { overlay, playingNow } from "../src/overlay.ts";
import { PHASE, RESULT_MS, TURN_MS } from "../src/overlay-phase.ts";
import { RENDER } from "../src/overlay-render.ts";
import { textFor } from "../src/overlay-text.ts";
import type { Tournament } from "../src/tournament.ts";
import { finishedFixture, singleFixture, swissFixture } from "./overlay-fixtures.ts";

type Seen = { shown: string | null; ended: { id: string } | null; at: number } | null;
type Data = Record<string, unknown>;
type Runtime = {
  follow: (seen: Seen, d: Data, now: number) => Seen;
  phaseOf: (seen: Seen, d: Data, now: number) => string;
  platesOf: (phase: string, d: Data, now: number) => string[];
  drawn: (kind: string, phase: string, seen: Seen, d: Data, labels: Record<string, string>) => string;
  directing: (phase: string, d: Data, labels: Record<string, string>) => string;
  cues: (memo: unknown, d: Data | null, options: object, phase: string) => { memo: unknown; scene: string | null; clip: boolean };
};
const run = new Function("FIGHTERS", `${RENDER}\n${PHASE}\nreturn { follow, phaseOf, platesOf, drawn, directing, cues };`)(FIGHTERS) as Runtime;
const T = textFor("en");
const withPhase = (phase: string, extra: Data = {}) => ({ ...singleFixture(), set: { ...(singleFixture().set as object), phase }, ...extra }) as Data;

test("each phase has its plates: cards and bracket taking turns before, the scoreboard alone in a game, the podium at the end", () => {
  const even = 0, odd = TURN_MS;
  assert.deepEqual(run.platesOf("before", withPhase("before"), even), ["queue", "ticker"]);
  assert.deepEqual(run.platesOf("before", withPhase("before"), odd), ["bracket", "ticker"]);
  assert.deepEqual(run.platesOf("game", withPhase("game"), even), ["scoreboard"]);
  assert.deepEqual(run.platesOf("between", withPhase("between"), even), ["scoreboard"]);
  assert.deepEqual(run.platesOf("result", withPhase("before"), even), ["scoreboard"]);
  assert.deepEqual(run.platesOf("idle", { ...singleFixture(), set: null }, even), ["bracket", "ticker"]);
  assert.deepEqual(run.platesOf("end", finishedFixture(), even), ["podium"]);
  assert.deepEqual(run.platesOf("none", { idle: true }, even), []);
  // Swiss before its cut: the standings take the bracket's turn.
  assert.deepEqual(run.platesOf("idle", { ...swissFixture(), bracket: null, set: null }, even), ["standings", "ticker"]);
});

test("the phase follows the set: before, game, between, then a result card for RESULT_MS once the stream moves on, then the next set", () => {
  const t0 = 1_000_000;
  let seen = run.follow(null, withPhase("game"), t0);
  assert.equal(run.phaseOf(seen, withPhase("game"), t0), "game");
  seen = run.follow(seen, withPhase("between"), t0 + 1000);
  assert.equal(run.phaseOf(seen, withPhase("between"), t0 + 1000), "between");
  // The set ends and the stream moves on to the next set at once: the result comes from last_done.
  const set = singleFixture().set as { id: string };
  const next = { ...singleFixture(), set: { ...(singleFixture().queue as Data[])[1], phase: "before" }, last_done: { ...set, state: "done", phase: "done" } };
  seen = run.follow(seen, next, t0 + 2000);
  assert.equal(seen!.ended!.id, set.id);
  assert.equal(run.phaseOf(seen, next, t0 + 2000), "result");
  assert.match(run.drawn("scoreboard", "result", seen, next, T), /class="panel result"/);
  assert.equal(run.phaseOf(seen, next, t0 + 2000 + RESULT_MS), "before");
  // A page loaded after the set ended shows no old result.
  const fresh = run.follow(null, next, t0 + 3000);
  assert.equal(run.phaseOf(fresh, next, t0 + 3000), "before");
  assert.equal(run.phaseOf(null, finishedFixture(), t0), "end");
});

test("the new plates: player cards on Up next before the set, the games so far on the scoreboard between games", () => {
  const before = run.drawn("queue", "before", null, withPhase("before"), T);
  assert.match(before, /class="panel vs even"/);
  assert.match(before, /Daigo Fan/);
  const between = run.drawn("scoreboard", "between", null, withPhase("between"), T);
  assert.match(between, /class="panel sb even"/);
  assert.match(between, /class="panel games"/);
  assert.match(between, /Game 1/);
  // A game in review counts for no one and is left out.
  assert.equal((between.match(/class="row"/g) ?? []).length, 2);
  // Manual draws each kind as before.
  const manual = withPhase("before", { director: { mode: "manual", pin: null, hidden: [] } });
  assert.match(run.drawn("queue", "before", null, manual, T), /class="panel queue"/);
});

test("the desk decides: Manual shows every plate, a pin shows one alone, hidden plates stay off, and the dock says which", () => {
  const manual = withPhase("game", { director: { mode: "manual", pin: null, hidden: [] } });
  assert.deepEqual(run.platesOf("game", manual, 0), ["scoreboard", "queue", "bracket", "standings", "podium", "ticker"]);
  assert.equal(run.directing("game", manual, T), "Manual");
  const pinned = withPhase("game", { director: { mode: "auto", pin: "bracket", hidden: [] } });
  assert.deepEqual(run.platesOf("game", pinned, 0), ["bracket"]);
  assert.equal(run.directing("game", pinned, T), "Pinned: Bracket");
  const hidden = withPhase("before", { director: { mode: "auto", pin: null, hidden: ["ticker"] } });
  assert.deepEqual(run.platesOf("before", hidden, 0), ["queue"]);
  assert.equal(run.directing("between", withPhase("between"), T), "Between games");
});

test("OBS scenes follow the phase: Game in a game, between games and on the result, Intermission between sets, Podium at the end", () => {
  const O = { scenes: true, clip: true, live_scene: "Game", break_scene: "Intermission", end_scene: "Podium" };
  const d = withPhase("game");
  const first = run.cues(null, d, O, "before");
  assert.deepEqual([first.scene, first.clip], [null, false], "the first phase a page sees switches nothing");
  const game = run.cues(first.memo, d, O, "game");
  assert.equal(game.scene, "Game");
  assert.equal(run.cues(game.memo, d, O, "between").scene, null, "still the game scene");
  assert.equal(run.cues(game.memo, d, O, "result").scene, null);
  const pause = run.cues(game.memo, d, O, "before");
  assert.equal(pause.scene, "Intermission");
  assert.equal(run.cues(pause.memo, d, O, "end").scene, "Podium");
  assert.equal(run.cues(pause.memo, d, { ...O, end_scene: null }, "end").scene, null, "no end scene: Intermission stays");
  assert.equal(run.cues(first.memo, d, { ...O, scenes: false }, "game").scene, null);
  const upset = { ...d, feed: [...(d.feed as Data[]), { n: 20, kind: "upset", text: "Upset", at: "" }] };
  assert.equal(run.cues(game.memo, upset, O, "game").clip, true);
  assert.equal(run.cues(game.memo, upset, { ...O, clip: false }, "game").clip, false);
});

test("the server's phase comes from the bridge: a permitted attempt is a game, accepted games without one are between games", () => {
  assert.equal(playingNow({ attempts: [{ state: "accepted" }, { state: "permitted" }] }), true);
  assert.equal(playingNow({ attempts: [{ state: "accepted" }, { state: "review" }] }), false);
  assert.equal(playingNow({}), false);
  const entrant = (n: number) => ({ discord: String(n), name: `P${n}`, ember_id: `e${n}`, checked_in: true });
  const set = (extra: Partial<BracketSet>): BracketSet => ({ id: "r1-1", round: 1, position: 0, entries: ["e1", "e2"], winner: null, scores: null, underway: true, key: null, ...extra });
  const tournament = (s: BracketSet, extra: object = {}) => ({ id: "cup", title: "Cup", state: "live", format: "single", games_to_win: 2, rounds: 1, entrants: [entrant(1), entrant(2)], sets: [s], organizers: [], log: [], feed: [], ...extra }) as unknown as Tournament;
  const game = { winner: 0 as const, characters: [null, null] as [null, null], review: false };
  assert.equal(overlay(tournament(set({ underway: false })), null).queue[0]!.phase, "before");
  assert.equal(overlay(tournament(set({ live_playing: true })), set({ live_playing: true })).set!.phase, "game");
  assert.equal(overlay(tournament(set({ live_games: [game] })), set({ live_games: [game] })).set!.phase, "between");
  assert.equal(overlay(tournament(set({})), set({})).set!.phase, "before", "in the room, no game yet");
  // The latest result for the result card; a pin only while its set is on and undecided.
  const done = set({ winner: "e1", scores: [2, 0], underway: false });
  const feed = [{ n: 1, kind: "set_done", set: "r1-1", text: "", at: "" }];
  assert.equal(overlay(tournament(done, { feed }), null).last_done!.id, "r1-1");
  const stream = { set: null, queue: [], casters: [], overlay: { mode: "auto", pin: "bracket", pin_set: "r1-1", hidden: [] } };
  assert.equal(overlay(tournament(set({}), { stream }), set({})).director.pin, "bracket");
  assert.equal(overlay(tournament(done, { stream }), null).director.pin, null, "the pin ended with its set");
});
