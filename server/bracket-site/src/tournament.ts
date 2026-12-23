// A tournament's states, entrants and the moves between them
// (docs/design/BRACKET_SITE.md, "States"). Pure functions; the store keeps
// each tournament whole.
import { Conflict, decided, generate, Invalid, status, walkover, type BracketSet } from "./bracket.ts";
import { push, setForfeited, setOnStream, stateChanged, type FeedItem } from "./live.ts";
import type { Clip } from "./replays.ts";
import type { Vote } from "./vote.ts";
import { buildReport, type Report } from "./report.ts";
import { groupOver, isDouble, isGroup, startGroup, step, type Group, type GroupRule } from "./group.ts";
import { callOrders, startNotes, type JoinRequest } from "./event-teams.ts";
import { ready, seedTeams, tidyLegs, type TeamEntry, type TeamRule, type Tie } from "./team.ts";
import { advanceStream, holdOnDeck, queueOwnSets, streamAt, type Stream } from "./stream.ts";

export type State = "draft" | "planned" | "sign_ups" | "check_in" | "live" | "finished" | "archived" | "cancelled";

export interface Entrant {
  /** A Discord user ID: who the entrant is. */
  discord: string;
  name: string;
  /** The Ember ID connected to that Discord account, once the bridge finds one. */
  ember_id: string | null;
  checked_in: boolean;
  /** In a team event: the team they play for. */
  team?: string;
  /** Out of a live tournament: every set left to them is a walkover for the other player. */
  out?: Out;
  /**
   * A test player (staging only, `BRACKET_SITE_TEST_PLAYERS`): no Ember link
   * at the start, so they play under a stand-in ID (`standIn`) and their
   * sets are reported by hand on the desk.
   */
  test?: true;
}

/** A test player's stand-in for an Ember ID: never a real one (`ember_…`, base32), and never sent to the connector or the bridge. */
export const standIn = (discord: string) => `test:${discord}`;
export const isStandIn = (id: string | null | undefined) => !!id && id.startsWith("test:");
/** A set with a test player waits for its organizers to report it by hand. */
export const byHand = (set: { entries: (string | null)[] }) => set.entries.some(isStandIn);

/** At the start, with test players on: every entrant still without an Ember link plays as a test player. */
export function makeTestPlayers(tournament: Tournament): void {
  for (const entrant of tournament.entrants) if (entrant.ember_id === null) Object.assign(entrant, { ember_id: standIn(entrant.discord), test: true });
}

export interface Out {
  why: "withdrew" | "dq";
  at: string;
  /** A Discord user ID, or `operator`. */
  by: string;
  note?: string;
}

export interface Change {
  at: string;
  /** A Discord user ID, `operator`, or `site` for a move the site made itself. */
  by: string;
  from: State;
  to: State;
  note?: string;
}

export interface Tournament {
  id: string;
  title: string;
  games_to_win: number;
  /** Single elimination when absent. */
  format?: "single" | "double" | "swiss" | "round_robin";
  /** Swiss and round robin: its rounds, pools and top cut, set before the start (`group.ts`). */
  group_rule?: GroupRule;
  /** Swiss and round robin as they run. */
  group?: Group;
  /** Whether entrants check in before the bracket is made. */
  check_in: boolean;
  /** Players press Ready in their Discord message when their set is called; the desk sees who did. */
  ready_check?: boolean;
  /** At most this many entrants, or any number. */
  cap: number | null;
  starts_at: string | null;
  /** The start time its players were last reminded of (`live.ts` remind). */
  reminded?: string;
  /** The league season it counts for. */
  season: string | null;
  /** Which of the season's points tables it gives (`Season.tiers`); the season's own when absent. */
  tier?: string;
  /** Made by a series, as its `n`th event (`series.ts`). */
  series?: { id: string; n: number };
  /** A team event: teams of `size` play ties of 1v1 legs (`team.ts`); `sets` is then the bracket of teams. */
  team?: TeamRule;
  teams?: TeamEntry[];
  ties?: Tie[];
  /** A team event before its start: captains' open requests to players to join their team (`event-teams.ts`). */
  requests?: JoinRequest[];
  /** The Discord user IDs who may manage it. */
  organizers: string[];
  state: State;
  entrants: Entrant[];
  rounds: number;
  /** Each entry is an entrant's Ember ID. */
  sets: BracketSet[];
  log: Change[];
  /** What happened, for the page and Discord; absent in a tournament saved before it. */
  feed?: FeedItem[];
  /** The after-report, made once when it is finished. */
  report?: Report;
  /** Parts of its replays its organizers marked (`replays.ts`). */
  clips?: Clip[];
  /** Its public vote, once opened (`vote.ts`). */
  vote?: Vote;
  /** Its organizers' Discord channel, which the notifier posts its feed to too. Never shown. */
  discord_webhook?: string | null;
  /** Why the bot's notifier cannot post in its Discord channel, as it last reported; for the desk only. */
  discord_problem?: string;
  /** What players read before signing up: rules, stages, timer, lag rules. Plain text. */
  description?: string | null;
  /** Set by an admin (docs/design/TOURNAMENT_CIRCUIT.md): who made it official, when and why. Absent or null: a community event. */
  official?: Official | null;
  /** Its stream set, queue and casters (`stream.ts`), for the overlays. */
  stream?: Stream;
  /** Its extra streams, each run by a streamer: stream n is `streams[n - 1]` (`stream.ts`, MAX_STREAMS). */
  streams?: Stream[];
}

export interface Official {
  by: string;
  at: string;
  note: string;
}

export type Action = "plan" | "open_sign_ups" | "close_sign_ups" | "open_check_in" | "reopen_sign_ups" | "start" | "reset" | "archive" | "cancel";

/** Where each action goes from, and to. */
const MOVES: Record<Action, [State[], State]> = {
  plan: [["draft"], "planned"],
  open_sign_ups: [["planned"], "sign_ups"],
  close_sign_ups: [["sign_ups"], "planned"],
  open_check_in: [["sign_ups"], "check_in"],
  reopen_sign_ups: [["check_in"], "sign_ups"],
  start: [["sign_ups", "check_in"], "live"],
  reset: [["live"], "sign_ups"],
  archive: [["finished"], "archived"],
  cancel: [["draft", "planned", "sign_ups", "check_in", "live"], "cancelled"],
};

export const ACTIONS = Object.keys(MOVES) as Action[];

/** Orders two ISO times, the earlier first; without one last. */
export const byTime = (a: string | null | undefined, b: string | null | undefined) => (a && b ? a.localeCompare(b) : Number(!a) - Number(!b));
/** In start order; without a start last. */
export const byStart = (a: Tournament, b: Tournament) => byTime(a.starts_at, b.starts_at);

/** On now or still to come, in start order; a draft is only its organizers'. */
export const upcoming = (tournaments: Tournament[]) => tournaments.filter((each) => ["planned", "sign_ups", "check_in", "live"].includes(each.state)).sort(byStart);

/** Before the bracket is made: entrants and settings may change. */
export function beforeLive(tournament: Tournament): boolean {
  return ["draft", "planned", "sign_ups", "check_in"].includes(tournament.state);
}

/** The actions the tournament's state allows now. */
export function actions(tournament: Tournament): Action[] {
  return ACTIONS.filter((action) => allows(tournament, action));
}

function allows(tournament: Tournament, action: Action): boolean {
  if (!MOVES[action][0].includes(tournament.state)) return false;
  switch (action) {
    case "open_check_in":
      return tournament.check_in;
    // With check-in on, the bracket is made from those checked in.
    case "start":
      return (tournament.state === "check_in") === tournament.check_in;
    case "reset":
      return !tournament.sets.some((set) => set.winner) && !tournament.ties?.some((tie) => tie.legs.some((leg) => leg.winner));
    default:
      return true;
  }
}

/**
 * Moves the tournament by `action`. `start` makes the bracket of the
 * entrants who can play (§ seed), in their order: shuffle them first for a
 * random seeding.
 */
export function move(tournament: Tournament, action: Action, by: string, at: string): void {
  if (!allows(tournament, action)) throw new Conflict(`${action} is not allowed while ${tournament.state}`);
  const from = tournament.state;
  let to = MOVES[action][1];
  let note: string | undefined;
  if (action === "start" && tournament.team) {
    const { playing, dropped } = seedTeams(tournament);
    if (playing.length < 2) throw new Conflict("a bracket needs at least two teams with enough players who can play");
    startNotes(tournament, dropped, (team) => ready(tournament, team).length, at);
    Object.assign(tournament, generate(playing.map((team) => team.id), tournament.format === "double"));
    tournament.teams = playing;
    tournament.entrants = tournament.entrants.filter((entrant) => playing.some((team) => team.id === entrant.team));
    tournament.ties = [];
    if (dropped.length) note = `dropped ${dropped.map((team) => team.name).join(", ")}`;
  } else if (action === "start") {
    const { playing, dropped } = seed(tournament);
    if (playing.length < 2) throw new Conflict("a bracket needs at least two entrants who can play");
    if (isGroup(tournament)) startGroup(tournament, playing.map((entrant) => entrant.ember_id!));
    else Object.assign(tournament, generate(playing.map((entrant) => entrant.ember_id!), tournament.format === "double"));
    tournament.entrants = playing;
    if (dropped.length) {
      note = `dropped ${dropped.map((entrant) => entrant.name).join(", ")}`;
      const unlinked = dropped.filter((entrant) => !entrant.ember_id).map((entrant) => entrant.name);
      const absent = dropped.filter((entrant) => entrant.ember_id && !entrant.checked_in).map((entrant) => entrant.name);
      if (unlinked.length) push(tournament, { at, kind: "state", text: `Not in the bracket, no Ember account linked to their Discord: ${unlinked.join(", ")}.` });
      if (absent.length && tournament.check_in) push(tournament, { at, kind: "state", text: `Not in the bracket, did not check in: ${absent.join(", ")}.` });
    }
  }
  if (action === "reset") {
    if (tournament.check_in) to = "check_in";
    tournament.rounds = 0;
    tournament.sets = [];
    if (tournament.team) tournament.ties = [];
    delete tournament.group;
  }
  tournament.state = to;
  tournament.log.push({ at, by, from, to, ...(note ? { note } : {}) });
  stateChanged(tournament, at);
}

/**
 * Who plays: entrants with an Ember ID, checked in when check-in is on, one
 * entry per Ember ID. The rest are dropped from the tournament at the start.
 */
export function seed(tournament: Tournament): { playing: Entrant[]; dropped: Entrant[] } {
  const seen = new Set<string>();
  const playing: Entrant[] = [];
  const dropped: Entrant[] = [];
  for (const entrant of tournament.entrants) {
    const plays = entrant.ember_id !== null && !seen.has(entrant.ember_id) && (entrant.checked_in || !tournament.check_in);
    (plays ? playing : dropped).push(entrant);
    if (plays) seen.add(entrant.ember_id!);
  }
  return { playing, dropped };
}

/**
 * Keeps a live bracket moving after any change: each set that has both
 * players is stamped with when it opened, a set with a player who is out is
 * a walkover for the other, and the tournament finishes once its final is
 * decided. Repeats until nothing changes, as a walkover opens the next set.
 * Then the stream moves past decided sets (`stream.ts`), in any state.
 */
/** Each stream past decided sets; the set it moves on to is called out. */
function moveStream(tournament: Tournament, at: string): void {
  // A playing streamer's own sets join their table first, then the tables move on.
  const moved = queueOwnSets(tournament);
  for (const [n, set] of advanceStream(tournament)) moved.set(n, set);
  for (const [n, set] of moved) setOnStream(tournament, set, at, streamAt(tournament, n));
  holdOnDeck(tournament, moved, at);
}

export function tidy(tournament: Tournament, at: string): void {
  if (tournament.state !== "live") return moveStream(tournament, at);
  // A team event's players play legs; its bracket holds teams.
  if (tournament.team) {
    while (tidyLegs(tournament, at));
    callOrders(tournament, at);
    settle(tournament, at);
    return moveStream(tournament, at);
  }
  const out = (entry: string | null) => (entry ? tournament.entrants.find((each) => each.ember_id === entry)?.out : undefined);
  for (let moved = true; moved; ) {
    // Swiss and round robin: the next round once the last is decided, then the cut.
    moved = !!tournament.group && step(tournament);
    for (const set of tournament.sets) {
      if (status(set) !== "open") continue;
      set.open_since ??= at;
      const [a, b] = [out(set.entries[0]), out(set.entries[1])];
      if (!a && !b) continue;
      // Both out: the first slot goes on, to be walked over in turn.
      const winner = a && !b ? set.entries[1]! : set.entries[0]!;
      const loser = (winner === set.entries[0] ? b : a) ?? a!;
      walkover(tournament.sets, set.id, winner, loser.why, tournament.rounds, isDouble(tournament));
      setForfeited(tournament, set, at);
      moved = true;
    }
  }
  settle(tournament, at);
  moveStream(tournament, at);
}

/** Takes a player out of a live tournament: withdrawn on their own, or disqualified by its organizers. */
export function withdraw(tournament: Tournament, discord: string, out: Out): Entrant {
  if (tournament.state !== "live") throw new Conflict(`only a live tournament's players withdraw; it is ${tournament.state}`);
  const entrant = tournament.entrants.find((each) => each.discord === discord) ?? fail(`${discord} is not in it`);
  if (entrant.out) throw new Conflict(`${entrant.name} is already out`);
  entrant.out = out;
  push(tournament, { at: out.at, kind: "state", text: `${entrant.name} ${out.why === "dq" ? "is disqualified" : "withdrew"}${out.note ? `: ${out.note}` : ""}.` });
  tidy(tournament, out.at);
  return entrant;
}

/** Marks the tournament finished once its final is decided. */
export function settle(tournament: Tournament, at: string): void {
  const over = tournament.group ? groupOver(tournament) : decided(tournament.sets, tournament.rounds);
  if (tournament.state === "live" && over) {
    tournament.state = "finished";
    tournament.log.push({ at, by: "site", from: "live", to: "finished" });
    stateChanged(tournament, at);
    // A team event's places and awards are its teams' (`team.ts`); the report is a singles event's.
    if (!tournament.team) tournament.report = buildReport(tournament, at);
  }
}

/** Adds an entrant, or says why not. `organizer`: added by an organizer, who may also before sign-ups open. */
export function enter(tournament: Tournament, entrant: Entrant, organizer: boolean): void {
  const open = organizer ? beforeLive(tournament) : tournament.state === "sign_ups";
  if (!open) throw new Conflict(`sign-ups are not open while ${tournament.state}`);
  if (tournament.entrants.some((each) => each.discord === entrant.discord)) throw new Conflict("already entered");
  // A team event's cap counts teams: players sign up on their own, then form them.
  if (!tournament.team && tournament.cap !== null && tournament.entrants.length >= tournament.cap) throw new Conflict("the tournament is full");
  tournament.entrants.push(entrant);
}

/** Checks a player in, or out again (`checked` false: an organizer's undo). */
export function checkIn(tournament: Tournament, discord: string, checked = true): Entrant {
  if (tournament.state !== "check_in") throw new Conflict(`check-in is not open while ${tournament.state}`);
  const entrant = tournament.entrants.find((each) => each.discord === discord) ?? fail(`${discord} has not signed up`);
  entrant.checked_in = checked;
  return entrant;
}

/** Puts the entrants in the organizers' order, which is the seeding when the bracket is made in that order. */
export function reorder(tournament: Tournament, order: string[]): void {
  if (!beforeLive(tournament)) throw new Conflict(`the seeding is fixed while ${tournament.state}`);
  const byDiscord = new Map(tournament.entrants.map((each) => [each.discord, each]));
  if (order.length !== byDiscord.size || new Set(order).size !== order.length || !order.every((each) => byDiscord.has(each))) {
    fail("order lists every entrant's Discord user ID once");
  }
  tournament.entrants = order.map((each) => byDiscord.get(each)!);
}

function fail(message: string): never {
  throw new Invalid(message);
}
