// The bracket connector's contract (server/ember/brackets/ADAPTERS.md, "The
// http adapter") under /tournaments/<id>/ember.
import type { IncomingMessage } from "node:http";

import { Conflict, Invalid, report, setLabel, status, type BracketSet, type Result } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { fail, Failure, readJson, type Json, type Route } from "./http.ts";
import type { Store } from "./store.ts";
import { tournamentAwards } from "./awards.ts";
import { push, setDone, setLive, setRematched, type GameFacts } from "./live.ts";
import { beforeLive, byHand, tidy, type Tournament } from "./tournament.ts";
import { playedSets } from "./league.ts";
import { reportLeg } from "./team.ts";
import { teamAwards } from "./awards.ts";

export const CONTRACT = "1";

/**
 * The connector's routes. `authorize` refuses a caller that may not play
 * the tournament (which may be gone).
 */
export function contractRoutes(store: Store, authorize: (request: IncomingMessage, tournament: Tournament | undefined) => void): Route[] {
  /** The tournament as the connector sees it: a cancelled or deleted one is gone, with every set. */
  const played = (request: IncomingMessage, id: string) => {
    const tournament = store.get(id);
    authorize(request, tournament);
    const version = request.headers["ember-brackets-contract"];
    if (version !== undefined && version !== CONTRACT) throw new Failure(426, "contract version", { contract: CONTRACT });
    return tournament?.state === "cancelled" ? undefined : tournament;
  };
  return [
    [
      "GET",
      /^\/ember\/tournaments$/,
      (request) => {
        // The tournaments a connector in desk mode runs: the live ones. Only its own token reads them.
        authorize(request, undefined);
        const live = store.all().filter((tournament) => tournament.state === "live");
        return [200, { tournaments: live.map(({ id, games_to_win }) => ({ id, games_to_win })) }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/ember\/sets$/,
      (request, [id], url) => {
        const tournament = played(request, id!);
        const state = url.searchParams.get("state");
        // A team event's connector plays its legs: the 1v1 sets of its ties.
        // A test player's sets are reported by hand on the desk: the connector never sees them.
        const sets = (tournament ? playedSets(tournament) : []).filter((set) => !byHand(set) && (!state || statusFor(set) === state));
        return [200, { sets: sets.map((set) => contractSet(tournament!, set)) }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/ember\/sets\/([^/]+)$/,
      (request, [id, setId]) => {
        const tournament = played(request, id!);
        const set = tournament && playedSets(tournament).find((each) => each.id === setId && !byHand(each));
        return [200, { set: set ? contractSet(tournament!, set) : null }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/ember\/standing$/,
      (request, [id]) => {
        const tournament = played(request, id!);
        const running = tournament && (tournament.state === "live" || beforeLive(tournament));
        return [200, { standing: running ? "running" : "finished" }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/ember\/sets\/([^/]+)\/underway$/,
      async (request, [id, setId]) => {
        const tournament = played(request, id!) ?? fail(404, `no tournament ${id}`);
        const { ember_match } = gamesOf(await readJson(request));
        const set = playedSets(tournament).find((each) => each.id === setId && !byHand(each)) ?? fail(404, `no set ${setId}`);
        const first = !set.underway;
        const rematched = !first && !!ember_match && ember_match !== set.ember_match;
        set.underway = true;
        delete set.replay;
        // Each attempt's match, for the organizer to void or draw its games.
        if (ember_match) set.ember_match = ember_match;
        // The feed item carries the match, for its players' private messages.
        if (first) setLive(tournament, set, new Date().toISOString());
        else if (rematched) setRematched(tournament, set, new Date().toISOString());
        store.save(tournament);
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/ember\/sets\/([^/]+)\/report$/,
      async (request, [id, setId]) => {
        const tournament = played(request, id!) ?? fail(404, `no tournament ${id}`);
        const key = request.headers["idempotency-key"];
        if (typeof key !== "string" || !key) fail(400, "Idempotency-Key is required");
        const body = await readJson(request);
        const scores = Array.isArray(body.scores) ? (body.scores as { entry?: unknown; games?: unknown }[]) : [];
        if (typeof body.winner !== "string" || scores.length !== 2) fail(400, "not a report");
        if (playedSets(tournament).some((each) => each.id === setId && byHand(each))) fail(404, `no set ${setId}`);
        const byEntry = Object.fromEntries(scores.map((score) => [String(score.entry), score.games as number]));
        record(store, tournament, setId!, { winner: body.winner, scores: byEntry, key }, gamesOf(body));
        return [200, {}];
      },
    ],
  ];
}

/** Records a set's result, from the connector or an organizer, and finishes the tournament on its final. */
export function record(store: Store, tournament: Tournament, setId: string, result: Result, games: Played = {}): void {
  if (tournament.state !== "live" && tournament.state !== "finished") fail(409, `the tournament is ${tournament.state}`);
  try {
    const recorded = tournament.team ? reportLeg(tournament, setId, result, new Date().toISOString()) : report(tournament.sets, setId, result, tournament.rounds, isDouble(tournament));
    if (recorded === "repeat") return;
  } catch (error) {
    if (error instanceof Conflict) fail(409, error.message);
    if (error instanceof Invalid) fail(422, error.message);
    throw error;
  }
  const at = new Date().toISOString();
  const set = playedSets(tournament).find((each) => each.id === setId)!;
  Object.assign(set, games);
  setDone(tournament, set, at);
  tidy(tournament, at);
  // Awards and the tournament are one write: a crash between them must not
  // leave awards given whose announcements a redelivery then never posts.
  store.transaction(() => {
    const finished = tournament.state === "finished";
    const awards = finished && tournament.team ? teamAwards(tournament, at) : finished && tournament.report ? tournamentAwards(tournament, tournament.report) : [];
    if (awards.length) {
      for (const award of store.addAwards(awards)) {
        push(tournament, { at, kind: "award", text: `${award.name}: ${award.title} of ${award.of} (${award.detail}).` });
      }
    }
    store.save(tournament);
  });
}

type Played = Pick<BracketSet, "games" | "facts" | "ember_match">;

/**
 * The games of a report, its facts and its Ember match, where they are in
 * shape: a service keeps what it can of optional fields, and a report
 * without them is recorded all the same.
 */
function gamesOf(body: Json): Played {
  const games = Array.isArray(body.games) && body.games.length <= 19 && body.games.every((each) => typeof each === "string") ? (body.games as string[]) : undefined;
  const facts =
    games && Array.isArray(body.facts) && body.facts.length === games.length && body.facts.every((each) => each === null || (typeof each === "object" && Array.isArray((each as GameFacts).fighters) && Array.isArray((each as GameFacts).rounds)))
      ? (body.facts as (GameFacts | null)[])
      : undefined;
  const ember = typeof body.ember_match === "string" && /^emt_[A-Za-z0-9-]{1,64}$/.test(body.ember_match) ? body.ember_match : undefined;
  return { ...(games ? { games } : {}), ...(facts ? { facts } : {}), ...(ember ? { ember_match: ember } : {}) };
}

/** A set as the connector reads it: each entry is found by its Discord account. */
/** A held set waits, as one still missing a player does. */
function statusFor(set: BracketSet): string {
  return set.held && status(set) === "open" ? "pending" : status(set);
}

function organizerName(tournament: Tournament): Json {
  const named = tournament.organizers.map((id) => tournament.entrants.find((each) => each.discord === id)?.name).find((name) => name);
  return named ? { organizer_name: named } : {};
}

function contractSet(tournament: Tournament, set: BracketSet): Json {
  const [one, two] = set.entries;
  // The entrant's name and the event's title are what the players' games show for the match.
  const entry = (id: string) => {
    const entrant = tournament.entrants.find((each) => each.ember_id === id)!;
    return { id, name: entrant.name, accounts: [{ discord: entrant.discord }] };
  };
  return {
    id: set.id,
    round: set.round,
    round_label: setLabel(set, tournament.rounds, isDouble(tournament)),
    event_name: tournament.title,
    // The organizer's name as the site knows it: an organizer who entered the event.
    ...organizerName(tournament),
    status: statusFor(set),
    entries: one && two ? [entry(one), entry(two)] : null,
    underway: set.underway,
    winner: set.winner,
    // Given away unplayed: why, so the connector tells the players why their match ended.
    ...(set.forfeit ? { forfeit: set.forfeit } : {}),
    // Reset by its organizers: played again, also by the same two players.
    ...(set.replay ? { replay: true } : {}),
  };
}
