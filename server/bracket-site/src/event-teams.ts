// Teams formed inside one team event: players sign up on their own, one of
// them starts a team and becomes its captain, the captain asks other players
// without a team to join, and each says yes or no. The captain sets who plays
// and who is a substitute, and the order the team plays in when it sends none
// for a tie. Organizers place players and make teams themselves. Pure
// functions; the routes are in event-team-routes.ts.
import { Conflict, Invalid, status } from "./bracket.ts";
import { push } from "./live.ts";
import { tieOf, type Member, type Team, type TeamEntry } from "./team.ts";
import type { Entrant, Tournament } from "./tournament.ts";

/** A captain's request to a player to join their team. */
export interface JoinRequest {
  team: string;
  /** The player asked, a Discord user ID. */
  discord: string;
  at: string;
  /** A standing team's member, asked when it entered: their name, as they may not have signed up yet. */
  name?: string;
  /** They are a substitute in the standing team, and join as one. */
  sub?: true;
}

const BEFORE = ["draft", "planned", "sign_ups", "check_in"];

/** The most players a team in this event holds: its size and 5 substitutes. */
export const rosterOf = (tournament: Tournament) => tournament.team!.size + 5;

/** Whether teams can still change: before the start, and for a player only while sign-ups or check-in are open. */
function changing(tournament: Tournament, organizer: boolean): void {
  if (!tournament.team) throw new Conflict("not a team event");
  const open = organizer ? BEFORE : ["sign_ups", "check_in"];
  if (!open.includes(tournament.state)) throw new Conflict(`teams are fixed while ${tournament.state}`);
}

const entrantOf = (tournament: Tournament, discord: string): Entrant =>
  tournament.entrants.find((each) => each.discord === discord) ?? fail(new Invalid(`${discord} has not signed up`));

export const teamIn = (tournament: Tournament, id: string): TeamEntry =>
  tournament.teams?.find((each) => each.id === id) ?? fail(new Invalid(`no team ${id} in ${tournament.title}`));

/** Signed-up players who are in no team yet. */
export const withoutTeam = (tournament: Tournament) => (tournament.team ? tournament.entrants.filter((each) => !each.team && !each.out) : []);

/** Puts a player in a team: their open requests from other teams lapse. */
function join(tournament: Tournament, team: TeamEntry, entrant: Entrant): void {
  if (entrant.team) throw new Conflict(`${entrant.name} is already in a team`);
  if (team.players.length >= rosterOf(tournament)) throw new Conflict(`${team.name} is full: ${rosterOf(tournament)} players at most`);
  entrant.team = team.id;
  team.players.push(entrant.discord);
  tournament.requests = (tournament.requests ?? []).filter((each) => each.discord !== entrant.discord);
}

/** A team ID from its name, not used in this event yet. */
function newId(tournament: Tournament, name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "team";
  const taken = new Set((tournament.teams ?? []).map((each) => each.id));
  for (let n = 1; ; n++) if (!taken.has(n === 1 ? base : `${base}-${n}`)) return n === 1 ? base : `${base}-${n}`;
}

/** A signed-up player without a team starts one and is its captain. */
export function startTeam(tournament: Tournament, captain: string, name: string, tag: string | undefined, organizer: boolean): TeamEntry {
  changing(tournament, organizer);
  const entrant = entrantOf(tournament, captain);
  if (entrant.team) throw new Conflict(`${entrant.name} is already in a team`);
  const teams = (tournament.teams ??= []);
  if (tournament.cap !== null && teams.length >= tournament.cap) throw new Conflict(`the tournament is full: ${tournament.cap} teams`);
  if (teams.some((each) => each.name.toLowerCase() === name.toLowerCase())) throw new Conflict(`a team is already called ${name}`);
  const team: TeamEntry = { id: newId(tournament, name), name, ...(tag ? { tag } : {}), captain, players: [] };
  teams.push(team);
  join(tournament, team, entrant);
  return team;
}

/** The captain asks a player without a team to join; Discord pings them. */
export function requestJoin(tournament: Tournament, teamId: string, discord: string, at: string): JoinRequest {
  changing(tournament, true);
  const team = teamIn(tournament, teamId);
  const entrant = entrantOf(tournament, discord);
  if (entrant.team) throw new Conflict(`${entrant.name} is already in a team`);
  if (team.players.length >= rosterOf(tournament)) throw new Conflict(`${team.name} is full`);
  const requests = (tournament.requests ??= []);
  if (requests.some((each) => each.team === teamId && each.discord === discord)) throw new Conflict(`${entrant.name} was asked already`);
  const request = { team: teamId, discord, at };
  requests.push(request);
  push(tournament, { at, kind: "call", text: `${teamLabel(team)} asks ${entrant.name} to join their team. Accept or decline on the tournament's page.`, mentions: [discord], link: true });
  return request;
}

/** The captain takes a request back. */
export function cancelRequest(tournament: Tournament, teamId: string, discord: string): void {
  const before = tournament.requests?.length ?? 0;
  tournament.requests = (tournament.requests ?? []).filter((each) => !(each.team === teamId && each.discord === discord));
  if (tournament.requests.length === before) throw new Invalid("no such request");
}

/**
 * The player asked says yes, and is in the team, or no. A standing team's
 * member who has not signed up is signed up by saying yes (`ember_id`: what
 * the bridge found for them).
 */
export function answer(tournament: Tournament, teamId: string, discord: string, accept: boolean, ember_id: string | null = null): void {
  changing(tournament, true);
  const request = (tournament.requests ?? []).find((each) => each.team === teamId && each.discord === discord) ?? fail(new Conflict("that request is no longer open"));
  if (!accept) return cancelRequest(tournament, teamId, discord);
  if (!tournament.entrants.some((each) => each.discord === discord)) {
    if (!request.name) throw new Invalid(`${discord} has not signed up`);
    tournament.entrants.push({ discord, name: request.name, ember_id, checked_in: false });
  }
  const team = teamIn(tournament, teamId);
  join(tournament, team, entrantOf(tournament, discord));
  if (request.sub) team.subs = team.players.filter((each) => each === discord || team.subs?.includes(each));
}

/**
 * After the event, its captain keeps a team as a standing team: its name,
 * tag and roster, players and substitutes, all joined, as they played
 * together. `id` is the new team's ID; the entry remembers it.
 */
export function keepTeam(tournament: Tournament, teamId: string, id: string, at: string): Team {
  if (tournament.state !== "finished" && tournament.state !== "archived") throw new Conflict("a team is kept once the event is over");
  const entry = teamIn(tournament, teamId);
  if (entry.standing || entry.kept) throw new Conflict(`${entry.name} is a standing team already`);
  const members = entry.players.map((discord): Member => ({ discord, name: tournament.entrants.find((each) => each.discord === discord)?.name ?? discord, role: entry.subs?.includes(discord) ? "sub" : "starter" }));
  entry.kept = id;
  return { id, name: entry.name, ...(entry.tag ? { tag: entry.tag } : {}), captain: entry.captain, members, created_at: at, size: tournament.team!.size };
}

/** An organizer puts a player in a team, out of their own team first. */
export function place(tournament: Tournament, teamId: string, discord: string): void {
  changing(tournament, true);
  const team = teamIn(tournament, teamId);
  const entrant = entrantOf(tournament, discord);
  if (entrant.team === teamId) return;
  if (entrant.team) leave(tournament, discord, true);
  join(tournament, team, entrant);
}

/**
 * A player leaves their team, or is removed by its captain or an organizer.
 * A captain who leaves hands the team to its next player; a team left with
 * nobody is gone, with the requests it sent.
 */
export function leave(tournament: Tournament, discord: string, organizer: boolean): void {
  changing(tournament, organizer);
  const entrant = entrantOf(tournament, discord);
  const team = entrant.team ? teamIn(tournament, entrant.team) : fail(new Conflict(`${entrant.name} is in no team`));
  delete entrant.team;
  team.players = team.players.filter((each) => each !== discord);
  team.subs = team.subs?.filter((each) => each !== discord);
  if (!team.players.length) {
    tournament.teams = tournament.teams!.filter((each) => each !== team);
    tournament.requests = (tournament.requests ?? []).filter((each) => each.team !== team.id);
  } else if (team.captain === discord) team.captain = team.players[0]!;
}

/** A member plays (`player`) or sits as a substitute (`sub`) unless the captain swaps them in for a tie. */
export function setRole(tournament: Tournament, teamId: string, discord: string, role: "player" | "sub"): void {
  if (!BEFORE.includes(tournament.state) && tournament.state !== "live") throw new Conflict(`teams are fixed while ${tournament.state}`);
  const team = teamIn(tournament, teamId);
  if (!team.players.includes(discord)) throw new Invalid(`${discord} is not in ${team.name}`);
  const subs = new Set(team.subs ?? []);
  if (role === "sub") subs.add(discord);
  else subs.delete(discord);
  team.subs = team.players.filter((each) => subs.has(each));
}

/**
 * The captain's default order for the whole event: every member once, in the
 * order they play. A tie without an order of its own takes the first players
 * who can play from it, substitutes last.
 */
export function setDefaultOrder(tournament: Tournament, teamId: string, order: string[]): void {
  if (!BEFORE.includes(tournament.state) && tournament.state !== "live") throw new Conflict(`the order is fixed while ${tournament.state}`);
  const team = teamIn(tournament, teamId);
  if (order.length !== team.players.length || new Set(order).size !== order.length || !order.every((each) => team.players.includes(each))) {
    throw new Invalid(`an order lists every member of ${team.name} once`);
  }
  team.players = [...order];
}

/**
 * Each team set that has both teams gets its tie, and both captains are
 * pinged once to send their order. Whether any was added.
 */
export function callOrders(tournament: Tournament, at: string): boolean {
  let added = false;
  for (const set of tournament.sets) {
    if (status(set) !== "open" || tournament.ties?.some((tie) => tie.set === set.id)) continue;
    tieOf(tournament, set.id);
    const [a, b] = set.entries.map((id) => tournament.teams!.find((each) => each.id === id)!);
    push(tournament, { at, kind: "call", set: set.id, text: `${teamLabel(a!)} vs ${teamLabel(b!)} is next. Captains, send your play order on the tournament's page.`, mentions: [a!.captain, b!.captain], link: true });
    added = true;
  }
  return added;
}

/** What the start says in the feed: teams short of players, and players in no team. */
export function startNotes(tournament: Tournament, dropped: TeamEntry[], ready: (team: TeamEntry) => number, at: string): void {
  const size = tournament.team!.size;
  for (const team of dropped) push(tournament, { at, kind: "state", text: `Not in the bracket: ${teamLabel(team)}, ${ready(team)} of ${size} players can play (linked to Ember${tournament.check_in ? " and checked in" : ""}).` });
  const alone = withoutTeam(tournament).map((each) => each.name);
  if (alone.length) push(tournament, { at, kind: "state", text: `Not in the bracket, in no team: ${alone.join(", ")}.` });
  delete tournament.requests;
}

export const teamLabel = (team: Pick<TeamEntry, "name" | "tag">) => (team.tag ? `[${team.tag}] ${team.name}` : team.name);

function fail(error: Error): never {
  throw error;
}
