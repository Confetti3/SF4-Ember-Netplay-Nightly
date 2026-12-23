// A captain's standing team on the desk (`#team/{id}`): the roster with who
// has joined and who has Ember linked, and the team events open to enter. An
// invited player joins from the team's page. Teams formed inside one event
// are in event-teams.ts.
import type { IncomingMessage } from "node:http";

import { fail, readJson, type Route } from "./http.ts";
import type { Context } from "./league-routes.ts";
import type { Team } from "./team.ts";

export function teamManageRoutes(context: Context): Route[] {
  const { store } = context;
  const teamOf = (id: string) => store.team(id) ?? fail(404, `no team ${id}`);
  const captains = (request: IncomingMessage, team: Team) => {
    const who = context.signedIn(request);
    if (!(who.operator || who.admin || who.discord === team.captain)) fail(403, "only the team's captain may");
    return who;
  };

  return [
    [
      "GET",
      /^\/teams\/([^/]+)\/manage$/,
      async (request, [id]) => {
        // Everything the builder shows: Ember links, the events this team may enter, and who its captain may invite by name.
        const team = teamOf(id!);
        captains(request, team);
        const linked = await context.lookup(team.members.map((member) => member.discord));
        const events = store
          .all()
          .filter((t) => t.team && t.state === "sign_ups" && (!team.size || t.team.size === team.size) && !t.teams?.some((each) => each.id === team.id))
          .map((t) => ({ id: t.id, title: t.title, starts_at: t.starts_at, size: t.team!.size, mode: t.team!.mode, teams: t.teams?.length ?? 0, cap: t.cap }));
        const entered = store
          .all()
          .filter((t) => t.teams?.some((each) => each.id === team.id))
          .map((t) => ({ id: t.id, title: t.title, state: t.state, starts_at: t.starts_at }));
        // Those who were in an event's team with the captain, the latest name last; the event's page shows both already.
        const played = new Map<string, string>();
        for (const t of store.all().filter((each) => ["live", "finished", "archived"].includes(each.state))) {
          const mates = new Set((t.teams ?? []).filter((each) => each.players.includes(team.captain)).flatMap((each) => each.players));
          for (const each of t.entrants) if (mates.has(each.discord) && each.discord !== team.captain) played.set(each.discord, each.name);
        }
        return [200, { team, linked: Object.fromEntries(team.members.map((member) => [member.discord, linked.has(member.discord)])), events, entered, played: [...played].map(([discord, name]) => ({ discord, name })) }];
      },
    ],
    [
      "POST",
      /^\/teams\/([^/]+)\/join$/,
      (request, [id]) => {
        // An invited player says yes from the team's page.
        const who = context.signedIn(request);
        const team = teamOf(id!);
        const there = team.members.find((member) => member.discord === who.discord) ?? fail(403, "you are not invited to this team");
        delete there.invited;
        store.putTeam(team, false);
        return [200, team];
      },
    ],
    [
      "PATCH",
      /^\/teams\/([^/]+)\/members\/(\d{17,20})$/,
      async (request, [id, discord]) => {
        const team = teamOf(id!);
        captains(request, team);
        const body = await readJson(request);
        const member = team.members.find((each) => each.discord === discord) ?? fail(404, `${discord} is not on the team`);
        if (body.role !== "starter" && body.role !== "sub") fail(400, 'role is "starter" or "sub"');
        member.role = body.role;
        store.putTeam(team, false);
        return [200, team];
      },
    ],
  ];
}
