// A captain's team builder (the desk's `#team/{id}`): the roster with who
// has joined and who has Ember linked, finding players to invite, the
// invite link and the team events open to enter. A player joins from the
// link or, when invited, from the team's page.
import type { IncomingMessage } from "node:http";
import { randomBytes } from "node:crypto";

import { Conflict } from "./bracket.ts";
import { DISCORD_ID, fail, readJson, text, type Route } from "./http.ts";
import type { Context } from "./league-routes.ts";
import { addMember, joined, rosterMax, type Team } from "./team.ts";

/** At most this many players a search returns. */
export const SEARCH_LIMIT = 10;

export interface Found {
  discord: string;
  name: string;
  /** "events": played or ran an event with the captain (`events` of them); "site": signed in to the site before. */
  source: "events" | "site";
  events: number;
}

export function teamManageRoutes(context: Context): Route[] {
  const { store } = context;
  const teamOf = (id: string) => store.team(id) ?? fail(404, `no team ${id}`);
  const captains = (request: IncomingMessage, team: Team) => {
    const who = context.signedIn(request);
    if (!(who.operator || who.admin || who.discord === team.captain)) fail(403, "only the team's captain may");
    return who;
  };
  const byToken = (token: string) => store.teams().find((team) => team.invite?.token === token) ?? fail(404, "no such invite link");
  /** Whether the link takes players now: on, and the roster not full. */
  const open = (team: Team) => !!team.invite?.on && team.members.length < rosterMax(team);
  /** A new member's role: a starter while the team has fewer than its size, then a substitute. */
  const roleFor = (team: Team) => (joined(team).filter((member) => member.role === "starter").length < (team.size ?? Infinity) ? "starter" : "sub");

  return [
    [
      "GET",
      /^\/teams\/([^/]+)\/manage$/,
      async (request, [id]) => {
        // Everything the builder shows: Ember links, the invite and the events this team may enter.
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
        return [200, { team, linked: Object.fromEntries(team.members.map((member) => [member.discord, linked.has(member.discord)])), invite: team.invite ? { ...team.invite, open: open(team) } : null, events, entered }];
      },
    ],
    [
      "GET",
      /^\/teams\/([^/]+)\/players$/,
      (request, [id], url) => {
        // Players to invite, for the captain only: names and Discord IDs are not shown to anyone else.
        const team = teamOf(id!);
        const who = captains(request, team);
        const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        if ([...query].length < 2) fail(400, "search with at least 2 characters");
        return [200, { players: search(context, who.discord ?? team.captain, team, query), friends: [] }];
      },
    ],
    [
      "PUT",
      /^\/teams\/([^/]+)\/invite$/,
      async (request, [id]) => {
        // Turns the invite link on (making it the first time) or off.
        const team = teamOf(id!);
        captains(request, team);
        const body = await readJson(request);
        if (typeof body.on !== "boolean") fail(400, "on is true or false");
        team.invite = { token: team.invite?.token ?? randomBytes(12).toString("base64url"), on: body.on };
        store.putTeam(team, false);
        return [200, { ...team.invite, open: open(team) }];
      },
    ],
    [
      "GET",
      /^\/teams\/join\/([A-Za-z0-9_-]{8,64})$/,
      (_, [token]) => {
        const team = byToken(token!);
        return [200, { id: team.id, name: team.name, tag: team.tag ?? null, size: team.size ?? null, members: team.members.length, open: open(team) }];
      },
    ],
    [
      "POST",
      /^\/teams\/join\/([A-Za-z0-9_-]{8,64})$/,
      (request, [token]) => {
        // The player who opened the link joins: signed in with their own Discord.
        const who = context.signedIn(request);
        if (!who.discord) fail(403, "sign in with Discord to join");
        const team = byToken(token!);
        const there = team.members.find((member) => member.discord === who.discord);
        if (there && !there.invited) return [200, team];
        if (!open(team) && !there) fail(409, team.invite?.on ? "the team is full" : "this invite link is off");
        if (there) delete there.invited;
        else addOrFail(team, who.discord, who.name ?? who.discord, roleFor(team));
        store.putTeam(team, false);
        return [200, team];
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

function addOrFail(team: Team, discord: string, name: string, role: "starter" | "sub"): void {
  try {
    addMember(team, { discord: text(discord, DISCORD_ID, "discord is a Discord user ID"), name: name.slice(0, 64), role });
  } catch (error) {
    if (error instanceof Conflict) fail(409, error.message);
    throw error;
  }
}

/**
 * Players whose name holds `query`, not on the team yet: first those who
 * played or ran events with `captain` (most shared events first), then
 * those who signed in to the site before. Friends from Ember come later,
 * as their own list beside these.
 */
export function search(context: Context, captain: string, team: Team, query: string): Found[] {
  const found = new Map<string, Found>();
  const on = new Set(team.members.map((member) => member.discord));
  for (const tournament of context.store.all()) {
    const mine = tournament.organizers.includes(captain) || tournament.entrants.some((entrant) => entrant.discord === captain);
    if (!mine) continue;
    for (const entrant of tournament.entrants) {
      if (on.has(entrant.discord) || entrant.discord === captain || !entrant.name.toLowerCase().includes(query)) continue;
      const row = found.get(entrant.discord) ?? { discord: entrant.discord, name: entrant.name, source: "events" as const, events: 0 };
      row.events += 1;
      found.set(entrant.discord, row);
    }
  }
  for (const [discord, name] of seenNames(context)) {
    if (found.has(discord) || on.has(discord) || discord === captain || !name.toLowerCase().includes(query)) continue;
    found.set(discord, { discord, name, source: "site", events: 0 });
  }
  return [...found.values()].sort((a, b) => b.events - a.events || a.name.localeCompare(b.name)).slice(0, SEARCH_LIMIT);
}

/** The names the site saw at sign-in (the admin's `seen_names`, the sign-in's `grants`), where those tables exist. */
function seenNames(context: Context): Map<string, string> {
  const { db } = context.store;
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name));
  const names = new Map<string, string>();
  if (tables.has("grants")) for (const row of db.prepare("SELECT discord, username FROM grants").all() as { discord: string; username: string }[]) names.set(row.discord, row.username);
  if (tables.has("seen_names")) for (const row of db.prepare("SELECT discord, name FROM seen_names").all() as { discord: string; name: string }[]) names.set(row.discord, row.name);
  return names;
}
