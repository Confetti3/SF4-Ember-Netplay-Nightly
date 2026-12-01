// The routes of teams and team events (docs/design/LEAGUES_SEASONS_TEAMS.md
// §6, §7): rosters, a captain entering their team, blind orders and an
// organizer beginning a tie.
import type { IncomingMessage } from "node:http";
import { randomBytes } from "node:crypto";

import { Conflict, Invalid } from "./bracket.ts";
import { DISCORD_ID, fail, readJson, SLUG, text, whole, type Route } from "./http.ts";
import type { Context } from "./league-routes.ts";
import { startFromBody } from "./event-team-routes.ts";
import { addMember, MAX_SIZE, begin, enterTeam, removeMember, shownTie, submitOrder, withdrawTeam, type Member, type Team } from "./team.ts";
import type { Tournament } from "./tournament.ts";

export interface TeamContext extends Context {
  /** Runs `change` on the tournament and saves it; a refusal is answered 409 or 422. With a request, only its managers may. */
  change: (id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void) => Tournament;
}

const NAME = /^.{1,64}$/u;

export function teamRoutes(context: TeamContext): Route[] {
  const { store, now } = context;
  const teamOf = (id: string) => store.team(id) ?? fail(404, `no team ${id}`);
  const tournamentOf = (id: string) => store.get(id) ?? fail(404, `no tournament ${id}`);
  /** The captain, an admin or the operator. */
  const captains = (request: IncomingMessage, team: { captain: string }) => {
    const who = context.signedIn(request);
    if (!(who.operator || who.admin || who.discord === team.captain)) fail(403, "only the team's captain may");
    return who;
  };
  const member = (value: unknown): Member => {
    const body = value as Record<string, unknown>;
    if (typeof body !== "object" || body === null) fail(400, "a member is { discord, name, role }");
    const role = body.role ?? "starter";
    if (role !== "starter" && role !== "sub") fail(400, 'role is "starter" or "sub"');
    // A player the captain adds is invited: they join on their own, from the team's page or its link.
    return { discord: text(body.discord, DISCORD_ID, "discord is a Discord user ID"), name: text(body.name, NAME, "name is 1 to 64 characters"), role, invited: true };
  };
  const refused = (work: () => void) => {
    try {
      work();
    } catch (error) {
      if (error instanceof Conflict) fail(409, error.message);
      if (error instanceof Invalid) fail(422, error.message);
      throw error;
    }
  };

  return [
    [
      "POST",
      /^\/teams$/,
      async (request) => {
        // Anyone signed in makes a team and is its captain; the operator names one.
        const who = context.signedIn(request);
        const body = await readJson(request);
        const captain = who.discord ?? text(body.captain, DISCORD_ID, "captain is a Discord user ID");
        const team: Team = {
          id: body.id === undefined ? `team${randomBytes(5).toString("hex")}` : text(body.id, SLUG, "id is 1 to 64 letters, digits, _ or -"),
          name: text(body.name, /^.{1,40}$/u, "name is 1 to 40 characters"),
          ...(body.tag === undefined ? {} : { tag: text(body.tag, /^[A-Za-z0-9]{1,5}$/, "tag is 1 to 5 letters or digits") }),
          captain,
          members: [{ discord: captain, name: who.discord === captain ? (who.name ?? captain) : text(body.captain_name ?? captain, NAME, "captain_name is 1 to 64 characters"), role: "starter" }],
          created_at: now(),
          ...(body.size === undefined || body.size === null ? {} : { size: whole(body.size, 2, MAX_SIZE, `size is 2 to ${MAX_SIZE}`) }),
        };
        if (body.members !== undefined) {
          if (!Array.isArray(body.members)) fail(400, "members is a list");
          refused(() => (body.members as unknown[]).map(member).forEach((each) => each.discord !== captain && addMember(team, each)));
        }
        if (!store.putTeam(team, true)) fail(409, `team ${team.id} exists`);
        return [201, team];
      },
    ],
    ["GET", /^\/teams$/, () => [200, { teams: store.teams() }]],
    [
      "GET",
      /^\/teams\/([^/]+)$/,
      (_, [id]) => {
        const team = teamOf(id!);
        const entered = store
          .all()
          .filter((t) => t.teams?.some((each) => each.id === team.id))
          .map((t) => ({ id: t.id, title: t.title, state: t.state, starts_at: t.starts_at }));
        return [200, { ...team, tournaments: entered }];
      },
    ],
    [
      "PATCH",
      /^\/teams\/([^/]+)$/,
      async (request, [id]) => {
        const team = teamOf(id!);
        captains(request, team);
        const body = await readJson(request);
        if (body.name !== undefined) team.name = text(body.name, /^.{1,40}$/u, "name is 1 to 40 characters");
        if (body.tag !== undefined) {
          if (body.tag === null) delete team.tag;
          else team.tag = text(body.tag, /^[A-Za-z0-9]{1,5}$/, "tag is 1 to 5 letters or digits");
        }
        if (body.size !== undefined) {
          if (body.size === null) delete team.size;
          else team.size = whole(body.size, 2, MAX_SIZE, `size is 2 to ${MAX_SIZE}`);
        }
        if (body.captain !== undefined) {
          const captain = text(body.captain, DISCORD_ID, "captain is a Discord user ID");
          if (!team.members.some((each) => each.discord === captain)) fail(422, "the captain is one of the members");
          team.captain = captain;
        }
        store.putTeam(team, false);
        return [200, team];
      },
    ],
    [
      "POST",
      /^\/teams\/([^/]+)\/members$/,
      async (request, [id]) => {
        const team = teamOf(id!);
        captains(request, team);
        const added = member(await readJson(request));
        refused(() => addMember(team, added));
        store.putTeam(team, false);
        return [201, team];
      },
    ],
    [
      "DELETE",
      /^\/teams\/([^/]+)\/members\/(\d{17,20})$/,
      (request, [id, discord]) => {
        // The captain removes anyone; a member may leave.
        const team = teamOf(id!);
        if (context.signedIn(request).discord !== discord) captains(request, team);
        refused(() => removeMember(team, discord!));
        store.putTeam(team, false);
        return [200, team];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/teams$/,
      async (request, [id]) => {
        const body = await readJson(request);
        // With a name and no team: a signed-up player starts a team in this event (an organizer may name its captain).
        if (body.team === undefined && body.name !== undefined) {
          const who = context.signedIn(request);
          const lead = context.manages(who, tournamentOf(id!));
          let made = "";
          const tournament = context.change(id!, null, (tournament) => void (made = startFromBody(tournament, body, who.discord, lead).id));
          return [201, tournament.teams!.find((each) => each.id === made)!];
        }
        const team = teamOf(text(body.team, SLUG, "team is a team's ID"));
        const who = context.signedIn(request);
        const organizer = context.manages(who, tournamentOf(id!));
        if (!organizer) captains(request, team);
        // Refused before the bridge is asked, then entered with each member's Ember ID.
        refused(() => enterTeam(structuredClone(tournamentOf(id!)), team, organizer, now()));
        const linked = await context.lookup(team.members.map((each) => each.discord));
        const tournament = context.change(id!, null, (tournament) => {
          for (const entrant of enterTeam(tournament, team, organizer, now())) entrant.ember_id = linked.get(entrant.discord) ?? null;
        });
        return [201, tournament.teams!.find((each) => each.id === team.id)!];
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/teams\/([^/]+)$/,
      (request, [id, teamId]) => {
        const tournament = tournamentOf(id!);
        const entry = tournament.teams?.find((each) => each.id === teamId) ?? fail(404, `team ${teamId} is not entered`);
        if (!context.manages(context.signedIn(request), tournament)) captains(request, entry);
        context.change(id!, null, (tournament) => withdrawTeam(tournament, teamId!));
        return [204];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/ties$/,
      (_, [id]) => [200, { ties: (tournamentOf(id!).ties ?? []).map(shownTie) }],
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/ties\/([^/]+)\/order$/,
      async (request, [id, setId]) => {
        // A captain's order for their team, or an organizer's for the team they name.
        const body = await readJson(request);
        const tournament = tournamentOf(id!);
        if (tournament.state !== "live") fail(409, `the tournament is ${tournament.state}`);
        const who = context.signedIn(request);
        const set = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
        const inSet = (tournament.teams ?? []).filter((team) => set.entries.includes(team.id));
        const teamId = context.manages(who, tournament) && typeof body.team === "string" ? body.team : (inSet.find((team) => team.captain === who.discord)?.id ?? fail(403, "only a captain of a team in the set may"));
        if (!Array.isArray(body.order) || !body.order.every((each) => typeof each === "string")) fail(400, "order is a list of Discord user IDs");
        const changed = context.change(id!, null, (tournament) => {
          submitOrder(tournament, setId!, teamId, body.order as string[]);
        });
        return [200, shownTie(changed.ties!.find((tie) => tie.set === setId)!)];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/ties\/([^/]+)\/begin$/,
      (request, [id, setId]) => {
        // An organizer begins a tie without a missing order: the team's first players play.
        const changed = context.change(id!, request, (tournament) => {
          if (tournament.state !== "live") throw new Conflict(`the tournament is ${tournament.state}`);
          begin(tournament, setId!, now());
        });
        return [200, shownTie(changed.ties!.find((tie) => tie.set === setId)!)];
      },
    ],
  ];
}
