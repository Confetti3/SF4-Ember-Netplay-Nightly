// Teams and team events (docs/design/LEAGUES_SEASONS_TEAMS.md §6): a
// roster with a captain, a team's entry in a team tournament with its roster
// frozen, and ties between two teams played as 1v1 legs: a crew battle
// (winner stays on) or points (order k meets order k, an ace match on a
// level score). Pure functions; the store keeps teams and tournaments whole.
import { Conflict, Invalid, report, status, walkover, type BracketSet, type Result } from "./bracket.ts";
import { push, setForfeited } from "./live.ts";
import type { Entrant, Tournament } from "./tournament.ts";

export interface Member {
  discord: string;
  name: string;
  role: "starter" | "sub";
  /** Added by the captain and not joined yet: on the roster, but entered in no event until they join. */
  invited?: boolean;
}

export interface Team {
  id: string;
  name: string;
  /** Up to 5 letters or digits, shown before its players' names. */
  tag?: string;
  /** A Discord user ID: manages the roster and enters the team. */
  captain: string;
  members: Member[];
  created_at: string;
  /** Players a side it plays as, 2 to 10; its roster holds that many plus 5 substitutes. */
  size?: number;
}

/** The most players a team fields in a tie, and the most on its roster: that many plus 5 substitutes. */
export const MAX_SIZE = 10;
export const MAX_MEMBERS = MAX_SIZE + 5;

export interface TeamRule {
  /** Players a team fields in each tie. */
  size: number;
  mode: "crew" | "points";
}

/** A team as entered in one tournament: its roster then, starters first. */
export interface TeamEntry {
  id: string;
  name: string;
  tag?: string;
  captain: string;
  /** Discord user IDs, in the order the defaults take them (the captain's default order). */
  players: string[];
  /** Members who sit out unless the captain swaps them in for a tie. */
  subs?: string[];
  /** Entered from the standing team of the same ID, whose members are asked to join it. */
  standing?: true;
  /** After the event, its captain kept it as this standing team (`keepTeam`). */
  kept?: string;
}

/** A set of the team bracket, played as legs. */
export interface Tie {
  set: string;
  /** Each team's order (Discord IDs), in the set's entry order; hidden until both are in. */
  orders: [string[] | null, string[] | null];
  /** The 1v1 sets, `{set}-g{n}`; made once the tie begins. */
  legs: BracketSet[];
}

/** The most members a roster holds: its size and 5 substitutes, or `MAX_MEMBERS`. */
export const rosterMax = (team: Pick<Team, "size">) => (team.size ? team.size + 5 : MAX_MEMBERS);

/** Members who have joined: the ones who play. */
export const joined = (team: Team) => team.members.filter((member) => !member.invited);

/** Adds a member, or says why not. */
export function addMember(team: Team, member: Member): void {
  if (team.members.some((each) => each.discord === member.discord)) throw new Conflict("already on the team");
  if (team.members.length >= rosterMax(team)) throw new Conflict(`a team has at most ${rosterMax(team)} members`);
  team.members.push(member);
}

/** Removes a member; the captain stays until another is named. */
export function removeMember(team: Team, discord: string): void {
  if (discord === team.captain) throw new Conflict("the captain stays; name another captain first");
  const at = team.members.findIndex((each) => each.discord === discord);
  if (at < 0) throw new Invalid(`${discord} is not on the team`);
  team.members.splice(at, 1);
}

/**
 * Enters a standing team: its captain is in the event at once, signed up
 * if they were not, and every other member who joined the team is asked to
 * join this entry and plays only after accepting (`event-teams.ts`); later
 * roster changes do not reach it. Returns the captain's entrant when it is
 * new, for the caller to find their Ember ID.
 */
export function enterTeam(tournament: Tournament, team: Team, organizer: boolean, at = new Date().toISOString()): Entrant[] {
  const rule = tournament.team ?? fail(new Conflict("not a team event"));
  const open = organizer ? ["draft", "planned", "sign_ups", "check_in"].includes(tournament.state) : tournament.state === "sign_ups";
  if (!open) throw new Conflict(`sign-ups are not open while ${tournament.state}`);
  const teams = (tournament.teams ??= []);
  if (teams.some((each) => each.id === team.id)) throw new Conflict("already entered");
  if (tournament.cap !== null && teams.length >= tournament.cap) throw new Conflict("the tournament is full");
  // Only members who joined play: an invited player has not said yes.
  const members = joined(team);
  if (members.length < rule.size) throw new Conflict(`a team needs at least ${rule.size} members who joined`);
  const captain = members.find((member) => member.discord === team.captain) ?? fail(new Conflict("the captain has not joined the team"));
  const inTeam = (discord: string) => tournament.entrants.find((entrant) => entrant.discord === discord && entrant.team);
  if (inTeam(captain.discord)) throw new Conflict(`${captain.name} is already entered with another team`);
  teams.push({ id: team.id, name: team.name, ...(team.tag ? { tag: team.tag } : {}), captain: captain.discord, players: [captain.discord], ...(captain.role === "sub" ? { subs: [captain.discord] } : {}), standing: true });
  const added: Entrant[] = [];
  const signed = tournament.entrants.find((entrant) => entrant.discord === captain.discord);
  if (signed) signed.team = team.id;
  else added.push({ discord: captain.discord, name: captain.name, ember_id: null, checked_in: false, team: team.id });
  tournament.entrants.push(...added);
  tournament.requests = (tournament.requests ?? []).filter((request) => request.discord !== captain.discord);
  // The others are asked, as a captain asks a player; one already in a team here is left out.
  const asked = members.filter((member) => member !== captain && !inTeam(member.discord));
  for (const member of asked) tournament.requests.push({ team: team.id, discord: member.discord, name: member.name, at, ...(member.role === "sub" ? { sub: true as const } : {}) });
  if (asked.length) push(tournament, { at, kind: "call", text: `${team.tag ? `[${team.tag}] ` : ""}${team.name} entered ${tournament.title}. ${asked.map((member) => member.name).join(", ")}: accept on the tournament's page to play with them.`, mentions: asked.map((member) => member.discord), link: true });
  return added;
}

export function withdrawTeam(tournament: Tournament, id: string): void {
  if (!["draft", "planned", "sign_ups", "check_in"].includes(tournament.state)) throw new Conflict(`the bracket is ${tournament.state}`);
  const at = (tournament.teams ?? []).findIndex((each) => each.id === id);
  if (at < 0) throw new Invalid(`team ${id} is not entered`);
  tournament.teams!.splice(at, 1);
  tournament.requests = tournament.requests?.filter((request) => request.team !== id);
  // The team breaks up; its players stay signed up, in no team, and may leave on their own.
  for (const entrant of tournament.entrants) if (entrant.team === id) delete entrant.team;
}

/** A team's players in its default order, those who play before the substitutes. */
export const defaultOrder = (team: TeamEntry) => [...team.players].sort((a, b) => Number(!!team.subs?.includes(a)) - Number(!!team.subs?.includes(b)));

/** A team's players who can play: linked to an Ember ID, checked in when check-in is on, and not out. */
export function ready(tournament: Tournament, team: TeamEntry): string[] {
  return team.players.filter((discord) => {
    const entrant = tournament.entrants.find((each) => each.discord === discord);
    return !!entrant?.ember_id && (entrant.checked_in || !tournament.check_in) && !entrant.out;
  });
}

/** Which teams play: those with at least `size` players who can. The rest are dropped at the start. */
export function seedTeams(tournament: Tournament): { playing: TeamEntry[]; dropped: TeamEntry[] } {
  const size = tournament.team!.size;
  const playing: TeamEntry[] = [];
  const dropped: TeamEntry[] = [];
  for (const team of tournament.teams ?? []) (ready(tournament, team).length >= size ? playing : dropped).push(team);
  return { playing, dropped };
}

/** The tie of a team set, made when the set has both teams. */
export function tieOf(tournament: Tournament, setId: string): Tie {
  const set = tournament.sets.find((each) => each.id === setId) ?? fail(new Invalid(`no set ${setId}`));
  const ties = (tournament.ties ??= []);
  const found = ties.find((tie) => tie.set === setId);
  if (found) return found;
  if (status(set) !== "open") throw new Conflict(`set ${setId} does not have both teams yet`);
  const tie: Tie = { set: setId, orders: [null, null], legs: [] };
  ties.push(tie);
  return tie;
}

/**
 * A team's order for a tie, from its captain or an organizer: `size`
 * different players of the team who can play. Once both are in, the tie
 * begins.
 */
export function submitOrder(tournament: Tournament, setId: string, teamId: string, order: string[]): Tie {
  const tie = tieOf(tournament, setId);
  const set = tournament.sets.find((each) => each.id === setId)!;
  const slot = set.entries.indexOf(teamId);
  if (slot < 0) throw new Invalid(`team ${teamId} is not in set ${setId}`);
  if (tie.legs.length) throw new Conflict("the tie has begun");
  const team = tournament.teams!.find((each) => each.id === teamId)!;
  const can = ready(tournament, team);
  if (order.length !== tournament.team!.size || new Set(order).size !== order.length || !order.every((discord) => can.includes(discord))) {
    throw new Invalid(`an order is ${tournament.team!.size} different players of the team who can play`);
  }
  tie.orders[slot] = [...order];
  if (tie.orders[0] && tie.orders[1]) begin(tournament, setId);
  return tie;
}

/**
 * Begins a tie: a missing order is the team's first players who can play;
 * then its first legs. A team that can no longer field `size` players (some
 * withdrew or were disqualified) loses the tie unplayed.
 */
export function begin(tournament: Tournament, setId: string, at = new Date().toISOString()): Tie {
  const tie = tieOf(tournament, setId);
  if (tie.legs.length) throw new Conflict("the tie has begun");
  const set = tournament.sets.find((each) => each.id === setId)!;
  const size = tournament.team!.size;
  const short = set.entries.map((teamId) => ready(tournament, tournament.teams!.find((each) => each.id === teamId)!).length < size);
  if (short[0] || short[1]) {
    walkover(tournament.sets, set.id, set.entries[short[0] ? 1 : 0]!, "withdrew", tournament.rounds, tournament.format === "double");
    push(tournament, { at, kind: "set_done", set: set.id, text: `${teamName(tournament, set.winner)} goes on: ${teamName(tournament, set.entries.find((entry) => entry !== set.winner) ?? null)} cannot field ${size} players.` });
    return tie;
  }
  // A team without an order for this tie plays its default order: the first who can play, substitutes last.
  set.entries.forEach((teamId, slot) => {
    const team = tournament.teams!.find((each) => each.id === teamId)!;
    const can = ready(tournament, team);
    tie.orders[slot] ??= defaultOrder(team).filter((discord) => can.includes(discord)).slice(0, size);
  });
  if (tournament.team!.mode === "points") for (let k = 0; k < size; k++) leg(tournament, tie, tie.orders[0]![k]!, tie.orders[1]![k]!);
  else leg(tournament, tie, tie.orders[0]![0]!, tie.orders[1]![0]!);
  return tie;
}

/** Adds a leg between two players, by their Discord IDs. */
function leg(tournament: Tournament, tie: Tie, one: string, two: string): void {
  const set = tournament.sets.find((each) => each.id === tie.set)!;
  const ember = (discord: string) => tournament.entrants.find((entrant) => entrant.discord === discord)!.ember_id!;
  tie.legs.push({ id: `${tie.set}-g${tie.legs.length + 1}`, round: set.round, position: tie.legs.length, entries: [ember(one), ember(two)], winner: null, scores: null, underway: false, key: null });
}

/** The tie a leg belongs to, and the leg. */
export function legOf(tournament: Tournament, legId: string): { tie: Tie; leg: BracketSet } | undefined {
  for (const tie of tournament.ties ?? []) {
    const leg = tie.legs.find((each) => each.id === legId);
    if (leg) return { tie, leg };
  }
  return undefined;
}

/** Records a leg's result, then moves the tie on (`settleTie`). */
export function reportLeg(tournament: Tournament, legId: string, result: Result, at: string): "recorded" | "repeat" {
  const { tie } = legOf(tournament, legId) ?? fail(new Invalid(`no set ${legId}`));
  if (report(tie.legs, legId, result) === "repeat") return "repeat";
  settleTie(tournament, tie, at);
  return "recorded";
}

/**
 * Makes the next leg the tie needs, or once it is decided reports it to the
 * team bracket: the winner moves on as in any bracket. The tie's score is
 * players left standing (crew) or legs won (points).
 */
export function settleTie(tournament: Tournament, tie: Tie, at: string): void {
  const set = tournament.sets.find((each) => each.id === tie.set)!;
  if (set.winner) return;
  const outcome = tournament.team!.mode === "crew" ? crew(tournament, tie) : points(tournament, tie);
  if (!outcome) return;
  const won = outcome[0] > outcome[1] ? 0 : 1;
  const scores = { [set.entries[0]!]: outcome[0], [set.entries[1]!]: outcome[1] };
  report(tournament.sets, set.id, { winner: set.entries[won]!, scores, key: null }, tournament.rounds, tournament.format === "double");
  push(tournament, { at, kind: "set_done", set: set.id, text: `${teamName(tournament, set.entries[won]!)} beats ${teamName(tournament, set.entries[1 - won]!)} ${outcome[won]}-${outcome[1 - won]}.` });
}

/**
 * Gives each open leg of a player who is out (withdrew or disqualified) to
 * the other player unplayed, and moves its tie on. Whether any moved: the
 * next leg may meet another player who is out.
 */
export function tidyLegs(tournament: Tournament, at: string): boolean {
  const out = (ember: string | null) => tournament.entrants.find((each) => each.ember_id === ember)?.out;
  let moved = false;
  for (const tie of tournament.ties ?? []) {
    for (const leg of tie.legs) {
      if (leg.winner || status(leg) !== "open") continue;
      const [a, b] = [out(leg.entries[0]), out(leg.entries[1])];
      if (!a && !b) continue;
      walkover(tie.legs, leg.id, leg.entries[a && !b ? 1 : 0]!, (a && !b ? a : (b ?? a))!.why);
      setForfeited(tournament, leg, at);
      settleTie(tournament, tie, at);
      moved = true;
    }
  }
  return moved;
}

function teamName(tournament: Tournament, id: string | null): string {
  return tournament.teams?.find((team) => team.id === id)?.name ?? "?";
}

/** Which slot of the tie a player's Ember ID plays in. */
const sideOf = (tournament: Tournament, tie: Tie, ember: string) => {
  const discord = tournament.entrants.find((entrant) => entrant.ember_id === ember)?.discord;
  return tie.orders[0]!.includes(discord!) ? 0 : 1;
};

/** Crew battle: each lost leg sends that team's next player; a team out of players loses. The score once decided. */
function crew(tournament: Tournament, tie: Tie): [number, number] | null {
  const size = tournament.team!.size;
  const out = [0, 0];
  for (const each of tie.legs) {
    if (!each.winner) return null;
    out[1 - sideOf(tournament, tie, each.winner)]! += 1;
  }
  if (out[0] === size || out[1] === size) return [size - out[0]!, size - out[1]!];
  leg(tournament, tie, tie.orders[0]![out[0]!]!, tie.orders[1]![out[1]!]!);
  return null;
}

/** Points: the most legs won, after every leg; level goes to an ace match between each team's first. */
function points(tournament: Tournament, tie: Tie): [number, number] | null {
  if (tie.legs.some((each) => !each.winner)) return null;
  const won = [0, 0];
  for (const each of tie.legs) won[sideOf(tournament, tie, each.winner!)]! += 1;
  if (won[0] !== won[1]) return [won[0]!, won[1]!];
  leg(tournament, tie, tie.orders[0]![0]!, tie.orders[1]![0]!);
  return null;
}

/** A tie as anyone sees it: an order is shown once both are in. */
export function shownTie(tie: Tie): Tie & { orders_in: [boolean, boolean] } {
  const both = !!(tie.orders[0] && tie.orders[1]);
  return { ...tie, orders: both ? tie.orders : [null, null], orders_in: [!!tie.orders[0], !!tie.orders[1]] };
}

function fail(error: Error): never {
  throw error;
}
