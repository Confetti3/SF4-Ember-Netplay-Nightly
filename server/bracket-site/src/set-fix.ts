// The organizer's fix of one set by hand, from the in-game desk or the site:
// its score, its winner swapped, a player disqualified, or the set reset to
// be played again. Each change is a feed item, so Discord's news, the bracket
// and the stream overlays follow it like a played result.
import type { IncomingMessage } from "node:http";

import { Conflict, correct, reopen, setLabel, status, type Result } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { fail, readJson, text, type Route } from "./http.ts";
import { push } from "./live.ts";
import type { PlayContext } from "./play.ts";
import { settle, withdraw, type Tournament } from "./tournament.ts";

export interface FixContext extends PlayContext {
  /** Records an open set's result as a played one would be (`contract.ts` record). */
  record: (tournament: Tournament, setId: string, result: Result) => void;
  /** Ends a set's Ember match on the bridge, unless it already ended. */
  endMatch: (match: string, reason: string) => Promise<void>;
}

const FIXES = ["score", "swap", "dq", "reset"] as const;

/** Games won by each of the set's two players, from `{ <ember id>: <games> }`. */
function scoresOf(value: unknown, entries: (string | null)[]): Record<string, number> {
  if (typeof value !== "object" || value === null) fail(400, "scores is { <ember id>: <games> } for both players");
  const scores = value as Record<string, unknown>;
  const games = entries.map((entry) => (entry ? scores[entry] : undefined));
  if (!games.every((each) => Number.isInteger(each) && (each as number) >= 0 && (each as number) <= 99)) fail(422, "scores need a whole number of games for each player");
  if (games[0] === games[1]) fail(422, "a set has a winner: the scores cannot be level");
  return { [entries[0]!]: games[0] as number, [entries[1]!]: games[1] as number };
}

export function setFixRoutes(ctx: FixContext): Route[] {
  const { change, now } = ctx;
  const nameOf = (tournament: Tournament, entry: string | null) => tournament.entrants.find((each) => entry !== null && each.ember_id === entry)?.name ?? "?";
  const label = (tournament: Tournament, set: { round: number; label?: string }) => setLabel(set, tournament.rounds, isDouble(tournament));
  return [
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/fix$/,
      async (request: IncomingMessage, [id, setId]) => {
        const body = await readJson(request);
        const action = FIXES.find((each) => each === body.action) ?? fail(400, `action is one of ${FIXES.join(", ")}`);
        const why = body.reason === undefined || body.reason === "" ? "" : ` ${text(body.reason, /^[^\n]{1,300}$/u, "reason is 1 to 300 characters on one line")}`;
        const tournament = ctx.manager(request, ctx.found(id!));
        if (tournament.team) fail(409, "a team event's legs are fixed on its tie");
        const before = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
        // An open set's score is its result, recorded as if played.
        if (action === "score" && !before.winner) {
          if (status(before) !== "open") fail(409, "the set does not have both players yet");
          const scores = scoresOf(body.scores, before.entries);
          const winner = before.entries.reduce((best, entry) => (scores[entry!]! > scores[best!]! ? entry : best))!;
          ctx.record(tournament, setId!, { winner, scores, key: null });
          return [200, ctx.view(ctx.found(id!))];
        }
        // A reset set's match being played ends first: nothing changes if the bridge refuses.
        if (action === "reset" && before.underway && before.ember_match && !before.winner) await ctx.endMatch(before.ember_match, "The organizer reset this set.");
        const changed = change(id!, request, (tournament) => {
          if (tournament.state !== "live" && tournament.state !== "finished") throw new Conflict(`the tournament is ${tournament.state}`);
          const set = tournament.sets.find((each) => each.id === setId)!;
          const at = now();
          if (action === "dq") {
            const player = typeof body.player === "string" && set.entries.includes(body.player) ? body.player : fail(422, "player is one of the set's two Ember IDs");
            const entrant = tournament.entrants.find((each) => each.ember_id === player) ?? fail(404, "no such player");
            // Their open sets go to the other player as the tournament tidies.
            withdraw(tournament, entrant.discord, { why: "dq", at, by: ctx.by(request), ...(why ? { note: why.trim() } : {}) });
            return;
          }
          if (action === "reset") {
            if (tournament.state !== "live") throw new Conflict("a finished tournament's sets are corrected, not played again");
            const was = set.winner ? ` (was ${nameOf(tournament, set.winner)}${set.scores ? ` ${set.scores.join("-")}` : ""})` : "";
            reopen(tournament.sets, set.id, tournament.rounds, isDouble(tournament));
            const players = set.entries.map((entry) => tournament.entrants.find((each) => each.ember_id === entry)?.discord).filter((each): each is string => !!each);
            push(tournament, { at, kind: "state", set: set.id, text: `${label(tournament, set)}: reset by the organizer, ${nameOf(tournament, set.entries[0])} and ${nameOf(tournament, set.entries[1])} play it again${was}.${why}`, mentions: players });
            return;
          }
          if (!set.winner || !set.scores) throw new Conflict("only a decided set's score is corrected; a forfeit is reset instead");
          const old = `${nameOf(tournament, set.winner)} ${set.scores.join("-")}`;
          let result: Result;
          if (action === "swap") {
            const winner = set.entries.find((entry) => entry !== set.winner)!;
            // The winner's games go to the new winner.
            const [a, b] = set.entries as [string, string];
            result = { winner, scores: { [a]: set.scores[1], [b]: set.scores[0] }, key: null };
          } else {
            const scores = scoresOf(body.scores, set.entries);
            const [a, b] = set.entries as [string, string];
            result = { winner: scores[a]! > scores[b]! ? a : b, scores, key: null };
          }
          if (tournament.state === "finished" && result.winner !== set.winner) throw new Conflict("it is finished: another winner would change its places and awards");
          correct(tournament.sets, set.id, result, tournament.rounds, isDouble(tournament));
          push(tournament, { at, kind: "set_done", set: set.id, text: `Corrected: ${nameOf(tournament, set.winner)} wins ${set.scores!.join("-")} (was ${old}).${why}` });
          settle(tournament, at);
        });
        return [200, ctx.view(changed)];
      },
    ],
  ];
}
