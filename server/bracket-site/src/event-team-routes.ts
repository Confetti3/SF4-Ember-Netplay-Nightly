// The routes of teams formed in a team event (`event-teams.ts`): what the
// signed-in player sees of their team, starting one, asking players to join
// and answering, roles, leaving, the default order, and an organizer placing
// players. A tie's own order stays `PUT /tournaments/{id}/ties/{set}/order`.
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";

import { setLabel, status } from "./bracket.ts";
import { answer, cancelRequest, keepTeam, leave, place, requestJoin, setDefaultOrder, setRole, startTeam, teamIn, withoutTeam } from "./event-teams.ts";
import { isDouble } from "./group.ts";
import { DISCORD_ID, fail, readJson, text, type Json, type Route } from "./http.ts";
import type { Team } from "./team.ts";
import type { TeamContext } from "./team-routes.ts";
import type { Tournament } from "./tournament.ts";

const TEAM_NAME = /^.{1,40}$/u;
const TAG = /^[A-Za-z0-9]{1,5}$/;

export function eventTeamRoutes(context: TeamContext): Route[] {
  const { store, now } = context;
  const tournamentOf = (id: string) => store.get(id) ?? fail(404, `no tournament ${id}`);
  const organizer = (request: IncomingMessage, tournament: Tournament) => context.manages(context.signedIn(request), tournament);
  /** The team's captain or the event's organizers. */
  const leads = (request: IncomingMessage, id: string, teamId: string) => {
    const tournament = tournamentOf(id);
    const team = tournament.teams?.find((each) => each.id === teamId) ?? fail(404, `no team ${teamId} in ${tournament.title}`);
    const lead = organizer(request, tournament);
    if (!lead && context.signedIn(request).discord !== team.captain) fail(403, "only the team's captain may");
    return lead;
  };
  const me = (request: IncomingMessage) => context.signedIn(request).discord ?? fail(401, "sign in first");
  /** The viewer's side after a change. */
  const done = (request: IncomingMessage, id: string): [number, Json] => {
    const tournament = tournamentOf(id);
    return [200, mine(tournament, context.signedIn(request).discord, organizer(request, tournament))];
  };

  return [
    [
      "GET",
      /^\/tournaments\/([^/]+)\/my-team$/,
      (request, [id]) => {
        const tournament = tournamentOf(id!);
        const who = context.signedIn(request);
        return [200, mine(tournament, who.discord, organizer(request, tournament))];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/requests$/,
      async (request, [id, teamId]) => {
        leads(request, id!, teamId!);
        const body = await readJson(request);
        const discord = text(body.discord, DISCORD_ID, "discord is a Discord user ID");
        context.change(id!, null, (tournament) => void requestJoin(tournament, teamId!, discord, now()));
        return done(request, id!);
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/requests\/(\d{17,20})$/,
      (request, [id, teamId, discord]) => {
        // The captain takes it back, or the player asked says no.
        if (context.signedIn(request).discord !== discord) leads(request, id!, teamId!);
        context.change(id!, null, (tournament) => cancelRequest(tournament, teamId!, discord!));
        return done(request, id!);
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/accept$/,
      async (request, [id, teamId]) => {
        // A standing team's member who has not signed up is signed up by accepting, with their Ember ID.
        const discord = me(request);
        const signed = tournamentOf(id!).entrants.some((each) => each.discord === discord);
        const ember = signed ? null : ((await context.lookup([discord])).get(discord) ?? null);
        context.change(id!, null, (tournament) => answer(tournament, teamId!, discord, true, ember));
        return done(request, id!);
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/keep$/,
      (request, [id, teamId]) => {
        // After the event, the captain keeps the team as a standing team, to enter it again later.
        leads(request, id!, teamId!);
        const base = teamId!;
        let made: Team | undefined;
        context.change(id!, null, (tournament) => {
          const newId = store.team(base) ? `${base}-${randomBytes(3).toString("hex")}` : base;
          made = keepTeam(tournament, teamId!, newId, now());
        });
        if (!store.putTeam(made!, true)) fail(409, `team ${made!.id} exists`);
        return [201, made!];
      },
    ],
    [
      "PATCH",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)$/,
      async (request, [id, teamId]) => {
        const lead = leads(request, id!, teamId!);
        const body = await readJson(request);
        context.change(id!, null, (tournament) => {
          if (!(lead ? ["draft", "planned", "sign_ups", "check_in"] : ["sign_ups", "check_in"]).includes(tournament.state)) fail(409, `teams are fixed while ${tournament.state}`);
          const team = teamIn(tournament, teamId!);
          if (body.name !== undefined) team.name = text(body.name, TEAM_NAME, "name is 1 to 40 characters");
          if (body.tag !== undefined) {
            if (body.tag === null || body.tag === "") delete team.tag;
            else team.tag = text(body.tag, TAG, "tag is 1 to 5 letters or digits");
          }
        });
        return done(request, id!);
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/members\/(\d{17,20})$/,
      async (request, [id, teamId, discord]) => {
        // An organizer puts a player in the team; the captain or an organizer sets a member's role.
        leads(request, id!, teamId!);
        const body = await readJson(request);
        if (body.role !== undefined && body.role !== "player" && body.role !== "sub") fail(400, 'role is "player" or "sub"');
        context.change(id!, null, (tournament) => {
          if (!teamIn(tournament, teamId!).players.includes(discord!)) {
            if (!organizer(request, tournament)) fail(403, "only its organizers place a player; a captain asks them to join");
            place(tournament, teamId!, discord!);
          }
          if (body.role) setRole(tournament, teamId!, discord!, body.role as "player" | "sub");
        });
        return done(request, id!);
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/members\/(\d{17,20})$/,
      (request, [id, teamId, discord]) => {
        // A player leaves on their own; the captain or an organizer removes them.
        const self = context.signedIn(request).discord === discord;
        const lead = self ? organizer(request, tournamentOf(id!)) : leads(request, id!, teamId!);
        context.change(id!, null, (tournament) => {
          if (tournament.entrants.find((each) => each.discord === discord)?.team !== teamId) fail(422, `${discord} is not in ${teamId}`);
          leave(tournament, discord!, lead);
        });
        return done(request, id!);
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)\/order$/,
      async (request, [id, teamId]) => {
        // The default order for the whole event: every member once.
        leads(request, id!, teamId!);
        const body = await readJson(request);
        if (!Array.isArray(body.order) || !body.order.every((each) => typeof each === "string")) fail(400, "order is a list of Discord user IDs");
        context.change(id!, null, (tournament) => setDefaultOrder(tournament, teamId!, body.order as string[]));
        return done(request, id!);
      },
    ],
  ];

  /**
   * What one viewer sees of the event's teams: their team with its members,
   * the requests to them, the players without a team (to their captain and
   * organizers), and their team's ties waiting for an order.
   */
  function mine(tournament: Tournament, viewer: string | null, lead: boolean) {
    const entrant = viewer ? tournament.entrants.find((each) => each.discord === viewer) : undefined;
    const team = entrant?.team ? tournament.teams?.find((each) => each.id === entrant.team) : undefined;
    const captain = !!team && team.captain === viewer;
    const person = (discord: string) => {
      const each = tournament.entrants.find((one) => one.discord === discord);
      return { discord, name: each?.name ?? discord, linked: !!each?.ember_id, checked_in: !!each?.checked_in };
    };
    const ties = (tournament.ties ?? []).flatMap((tie) => {
      const set = tournament.sets.find((each) => each.id === tie.set)!;
      const slot = team ? set.entries.indexOf(team.id) : -1;
      if (slot < 0 || set.winner || status(set) !== "open") return [];
      const other = tournament.teams?.find((each) => each.id === set.entries[1 - slot]);
      return [{ set: set.id, round_label: setLabel(set, tournament.rounds, isDouble(tournament)), opponent: other?.name ?? "?", begun: tie.legs.length > 0, order: captain ? tie.orders[slot] : null, sent: !!tie.orders[slot], theirs_sent: !!tie.orders[1 - slot] }];
    });
    return {
      me: viewer,
      size: tournament.team?.size ?? null,
      mode: tournament.team?.mode ?? null,
      state: tournament.state,
      signed_up: !!entrant,
      captain,
      team: team ? { ...team, members: team.players.map((discord) => ({ ...person(discord), sub: !!team.subs?.includes(discord) })) } : null,
      asked: viewer && !team ? (tournament.requests ?? []).filter((each) => each.discord === viewer).map((each) => {
        const from = tournament.teams?.find((one) => one.id === each.team);
        return { team: each.team, name: from?.name ?? each.team, tag: from?.tag ?? null, captain: from ? person(from.captain).name : null };
      }) : [],
      sent: team ? (tournament.requests ?? []).filter((each) => each.team === team.id).map((each) => person(each.discord)) : [],
      free: captain || lead ? withoutTeam(tournament).map((each) => person(each.discord)) : [],
      ties,
    };
  }
}

/** A new team in the event, from `POST /tournaments/{id}/teams` with a name: the player starting it, or the captain an organizer names. */
export function startFromBody(tournament: Tournament, body: Record<string, unknown>, who: string | null, lead: boolean) {
  const captain = lead && body.captain !== undefined ? text(body.captain, DISCORD_ID, "captain is a Discord user ID") : (who ?? fail(401, "sign in first"));
  const tag = body.tag === undefined || body.tag === null || body.tag === "" ? undefined : text(body.tag, TAG, "tag is 1 to 5 letters or digits");
  return startTeam(tournament, captain, text(body.name, TEAM_NAME, "name is 1 to 40 characters"), tag, lead);
}
