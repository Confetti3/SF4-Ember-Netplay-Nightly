// What a player does from their Discord message about a called set (the bot's
// notifier presses for them, saying who in X-Discord-User): Ready, when the
// tournament asks for it, and Problem, which becomes an alert its organizers
// get privately.
import type { IncomingMessage } from "node:http";

import { setLabel, status, type BracketSet } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { fail, readJson, text, type Route } from "./http.ts";
import { playedSets } from "./league.ts";
import { push } from "./live.ts";
import type { PlayContext } from "./play.ts";
import type { Entrant, Tournament } from "./tournament.ts";

/** What a player may write to the organizers: up to 300 characters. */
const PROBLEM = /^[\s\S]{1,300}$/u;

/** The set `setId` and the asking player in it, or a refusal. */
function playerOf(ctx: PlayContext, request: IncomingMessage, tournament: Tournament, setId: string): { set: BracketSet; entrant: Entrant } {
  const discord = ctx.signedIn(request).discord ?? fail(400, "who? (X-Discord-User)");
  if (tournament.state !== "live") fail(409, `the tournament is ${tournament.state}`);
  const set = playedSets(tournament).find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
  const entrant = tournament.entrants.find((each) => each.discord === discord && !each.out && each.ember_id !== null && set.entries.includes(each.ember_id)) ?? fail(403, "only a player of this set");
  if (status(set) !== "open") fail(409, "the set is over");
  return { set, entrant };
}

const nameOf = (tournament: Tournament, entry: string | null) => tournament.entrants.find((each) => entry !== null && each.ember_id === entry)?.name ?? "?";

export function setDiscordRoutes(ctx: PlayContext): Route[] {
  return [
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/ready$/,
      async (request, [id, setId]) => {
        let ready: string[] = [];
        ctx.change(id!, null, (tournament) => {
          if (!tournament.ready_check) fail(409, "this tournament does not ask for Ready");
          const { set, entrant } = playerOf(ctx, request, tournament, setId!);
          const match = set.ember_match ?? fail(409, "the set has no Ember match yet");
          const kept = set.ready?.ember_match === match ? set.ready.players : [];
          set.ready = { ember_match: match, players: kept.includes(entrant.discord) ? kept : [...kept, entrant.discord] };
          ready = set.ready.players;
        });
        return [200, { ready }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/problem$/,
      async (request, [id, setId]) => {
        const said = text((await readJson(request)).text, PROBLEM, "text is 1 to 300 characters").trim() || fail(400, "text is 1 to 300 characters");
        ctx.change(id!, null, (tournament) => {
          const { set, entrant } = playerOf(ctx, request, tournament, setId!);
          const at = ctx.now();
          push(tournament, {
            at,
            kind: "alert",
            set: set.id,
            text: `${entrant.name} reports a problem in ${setLabel(set, tournament.rounds, isDouble(tournament))}.`,
            alert: {
              id: `problem-${set.id}-${Date.parse(at)}`,
              kind: "problem",
              set: set.id,
              round_label: setLabel(set, tournament.rounds, isDouble(tournament)),
              players: [nameOf(tournament, set.entries[0]), nameOf(tournament, set.entries[1])],
              from: entrant.name,
              text: said,
              organizers: tournament.organizers,
            },
          });
        });
        return [204];
      },
    ],
  ];
}
