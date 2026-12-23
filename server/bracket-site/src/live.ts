// A live tournament's feed and stats (docs/design/BRACKET_SITE.md, "Live
// stats"): what happened, in order, for the page and Discord, and the
// numbers worked out from the sets and the games' facts.
import { setLabel, status, type BracketSet, type Forfeit } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { placements, playedSets } from "./league.ts";
import { byHand, isStandIn, type State, type Tournament } from "./tournament.ts";

/** What both fighters' games said of one game (`ember_protocol::facts`). */
export interface GameFacts {
  fighters: [{ character: string; costume: number; color: number }, { character: string; costume: number; color: number }];
  rounds: { winner: 0 | 1 | null; finish: "ko" | "super" | "ultra" | "time" | "double_ko"; perfect: boolean; from_frame: string; to_frame: string }[];
}

export interface FeedItem {
  /** From 1, in order: a reader asks for those after the last it saw. */
  n: number;
  at: string;
  /** `rematch`: a set's new attempt, which its players hear of privately; the channel news leaves it out. */
  kind: "state" | "set_live" | "set_done" | "upset" | "streak" | "award" | "call" | "reminder" | "rematch" | "alert" | "stream";
  /** The set it is about, if any. */
  set?: string;
  /** In words, names and all, as Discord and the page show it. */
  text: string;
  /** The players it calls, by Discord user ID: Discord pings them and no one else. */
  mentions?: string[];
  /** When the tournament starts, which Discord shows in each reader's own time zone. */
  starts_at?: string;
  /** Discord adds the tournament's page. */
  link?: boolean;
  /** A set called with its Ember match: the bot's notifier sends each player a private message. Only the bot reads it. */
  dm?: Dm;
  /** `alert`: something for its organizers (`set-discord.ts`), which the bot's notifier sends them privately. Only the bot reads alerts. */
  alert?: Alert;
  /** `set_done`: the set's result as Discord's result post shows it. */
  result?: SetResult;
  /** `stream`: where to watch, as its organizers set it. */
  watch?: string;
}

/** A finished set, by names: no Discord or Ember IDs. */
export interface SetResult {
  round_label: string;
  /** In `entries` order. */
  players: [string, string];
  winner: 0 | 1;
  /** Games won; null when given away unplayed. */
  scores: [number, number] | null;
  forfeit?: Forfeit;
  /** Each game's winner, by slot, when the connector reported the games. */
  games?: (0 | 1)[];
  /** Each game's fighter codes by slot, when both games reported them. */
  characters?: [string, string][];
  /** The round each player plays next, by slot; null when they have none (out, or it was the last set). */
  next: [string | null, string | null];
}

/** What an organizer alert says, and to whom. */
export interface Alert {
  /** Unique in its tournament: the notifier's buttons name it. */
  id: string;
  kind: "problem";
  set: string;
  round_label: string;
  /** The set's two players by name, in `entries` order. */
  players: [string, string];
  /** Who raised it, by name, and what they wrote. */
  from?: string;
  text?: string;
  /** Its organizers, by Discord user ID. */
  organizers: string[];
  /** An organizer marked it handled on the desk. */
  handled?: true;
}

/** Items only the bot's notifier reads: organizer alerts. */
export const isPrivate = (item: FeedItem) => item.kind === "alert";

/** What a set's private match messages say, and to whom. */
export interface Dm {
  set: string;
  ember_match: string;
  title: string;
  round_label: string;
  games_to_win: number;
  /** The tournament asks its players to press Ready. */
  ready?: true;
  /** Both players, in `entries` order. A test player gets no message. */
  players: { discord: string; name: string; test?: true }[];
}

/** The most items a tournament keeps; older ones fall off. */
const MAX_FEED = 500;

/** Adds an item to a tournament's feed, or a league's. */
export function push(owner: { feed?: FeedItem[] }, item: Omit<FeedItem, "n">): void {
  const feed = (owner.feed ??= []);
  feed.push({ n: (feed.at(-1)?.n ?? 0) + 1, ...item });
  if (feed.length > MAX_FEED) feed.splice(0, feed.length - MAX_FEED);
}

const STATE_TEXT: Partial<Record<State, string>> = {
  planned: "Announced.",
  sign_ups: "Sign-ups are open.",
  check_in: "Check-in is open. Check in on its page or with /tournament check-in.",
  live: "The bracket has started.",
  finished: "The tournament is over.",
  cancelled: "The tournament was cancelled.",
};
const FORMAT_TEXT: Record<string, string> = { single: "Single elimination", double: "Double elimination", swiss: "Swiss", round_robin: "Round robin" };
const PLACES = ["1st", "2nd", "3rd"];
/** How long before the start its players are reminded. */
export const REMIND_MINUTES = 30;

/** Discord user IDs of the entrants still to act: all of them, or those not checked in yet. */
const toCall = (tournament: Tournament, uncheckedOnly: boolean) =>
  tournament.entrants.filter((each) => !each.out && !(uncheckedOnly && each.checked_in)).map((each) => each.discord);
/** Before the start, an announcement carries the time and the page. */
const ahead = (tournament: Tournament) => ({ link: true, ...(tournament.starts_at ? { starts_at: tournament.starts_at } : {}) });

export function stateChanged(tournament: Tournament, at: string): void {
  const said = STATE_TEXT[tournament.state];
  if (!said) return;
  let text = `${tournament.title}: ${said}`;
  if (tournament.state === "planned") text += ` ${FORMAT_TEXT[tournament.format ?? "single"] ?? tournament.format}, first to ${tournament.games_to_win}.`;
  if (tournament.state === "finished" && !tournament.team) {
    const top = [...placements(tournament)].sort((a, b) => a[1] - b[1]).slice(0, 3);
    if (top.length) text += ` ${top.map(([who, place]) => `${PLACES[place - 1] ?? `${place}th`} ${tournament.entrants.find((each) => each.discord === who)?.name ?? "?"}`).join(", ")}.`;
  }
  const extra =
    tournament.state === "planned" || tournament.state === "sign_ups"
      ? ahead(tournament)
      : tournament.state === "check_in"
        ? { ...ahead(tournament), mentions: toCall(tournament, true) }
        : { link: true };
  push(tournament, { at, kind: "state", text, ...extra });
}

/**
 * The reminder REMIND_MINUTES before the start, once per start time: those
 * signed up, or when checking in those not checked in yet, are pinged.
 * True when it was added, so the caller saves the tournament.
 */
export function remind(tournament: Tournament, at: string): boolean {
  if (!["planned", "sign_ups", "check_in"].includes(tournament.state) || !tournament.starts_at || tournament.reminded === tournament.starts_at) return false;
  const left = Date.parse(tournament.starts_at) - Date.parse(at);
  if (left > REMIND_MINUTES * 60_000 || left < 0) return false;
  tournament.reminded = tournament.starts_at;
  const checking = tournament.state === "check_in";
  const mentions = toCall(tournament, checking);
  push(tournament, { at, kind: "reminder", text: `${tournament.title} starts soon.${checking && mentions.length ? " Not checked in yet:" : ""}`, ...ahead(tournament), mentions });
  return true;
}

/** Both players of a set, or in a team event both teams, to ping. */
const playersOf = (tournament: Tournament, set: BracketSet) =>
  set.entries.flatMap((entry) => tournament.entrants.filter((each) => entry !== null && !each.out && (tournament.team ? each.team === entry : each.ember_id === entry)).map((each) => each.discord));

const nameOf = (tournament: Tournament, ember: string | null) => tournament.entrants.find((each) => each.ember_id === ember)?.name ?? "?";
/** Seeds follow the entrants' order at the start, from 1. */
const seedOf = (tournament: Tournament, ember: string | null) => tournament.entrants.findIndex((each) => each.ember_id === ember) + 1;

/**
 * A set's private match messages: for a set with its Ember match whose two
 * players are known. A set reported by hand (a test player's) has no match.
 */
export function dmOf(tournament: Tournament, set: BracketSet): { dm: Dm } | Record<string, never> {
  if (!set.ember_match || byHand(set)) return {};
  const players = set.entries.map((entry) => tournament.entrants.find((each) => entry !== null && each.ember_id === entry));
  if (!players.every((each) => each !== undefined)) return {};
  return {
    dm: {
      set: set.id,
      ember_match: set.ember_match,
      title: tournament.title,
      round_label: label(tournament, set),
      games_to_win: tournament.games_to_win,
      ...(tournament.ready_check ? { ready: true as const } : {}),
      players: players.map((each) => ({ discord: each!.discord, name: each!.name, ...(each!.test || isStandIn(each!.ember_id) ? { test: true as const } : {}) })),
    },
  };
}

export function setLive(tournament: Tournament, set: BracketSet, at: string): void {
  const [a, b] = set.entries;
  push(tournament, { at, kind: "set_live", set: set.id, text: `${label(tournament, set)}: ${nameOf(tournament, a)} vs ${nameOf(tournament, b)} is live.`, mentions: playersOf(tournament, set), ...dmOf(tournament, set) });
}

/** A set goes on stream: its players hear where they play, and the channel where to watch. */
export function setOnStream(tournament: Tournament, set: BracketSet, at: string, stream = tournament.stream): void {
  const [a, b] = set.entries;
  if (!a || !b || set.winner) return;
  const casters = stream?.casters.length ? ` Casters: ${stream.casters.join(", ")}.` : "";
  push(tournament, {
    at,
    kind: "stream",
    set: set.id,
    text: `On stream: ${label(tournament, set)}, ${nameOf(tournament, a)} vs ${nameOf(tournament, b)}.${casters}`,
    mentions: playersOf(tournament, set),
    ...(stream?.url ? { watch: stream.url } : {}),
  });
}

/** Its organizers call a set's players again. */
export function setCalled(tournament: Tournament, set: BracketSet, at: string): void {
  const [a, b] = set.entries;
  push(tournament, { at, kind: "call", set: set.id, text: `${label(tournament, set)}: ${nameOf(tournament, a)} and ${nameOf(tournament, b)}, you're up.`, mentions: playersOf(tournament, set), ...dmOf(tournament, set) });
}

/**
 * A set already being played got a new Ember match (a new attempt): its
 * players hear of it in a private message only, so it pings no one and the
 * channel news leaves it out.
 */
export function setRematched(tournament: Tournament, set: BracketSet, at: string): void {
  const [a, b] = set.entries;
  push(tournament, { at, kind: "rematch", set: set.id, text: `${label(tournament, set)}: ${nameOf(tournament, a)} and ${nameOf(tournament, b)}, your new match is ready.`, ...dmOf(tournament, set) });
}

const FORFEITED = { no_show: "did not show", dq: "is disqualified", withdrew: "withdrew", conceded: "forfeited the set" } as const;
/**
 * A set given away unplayed. When its player gave it up themself (left the
 * event, or forfeited the set on the site) Discord pings the winner, who
 * would otherwise wait for a match that will not come.
 */
export function setForfeited(tournament: Tournament, set: BracketSet, at: string): void {
  const loser = set.entries.find((entry) => entry !== set.winner) ?? null;
  const told = set.forfeit === "withdrew" || set.forfeit === "conceded" ? playersOf(tournament, { ...set, entries: [set.winner, null] }) : [];
  push(tournament, {
    at,
    kind: "set_done",
    set: set.id,
    text: `${label(tournament, set)}: ${nameOf(tournament, set.winner)} goes on, ${nameOf(tournament, loser)} ${FORFEITED[set.forfeit ?? "no_show"]}.`,
    ...(told.length ? { mentions: told } : {}),
    ...resultOf(tournament, set),
  });
}

/** A set's result, and the upset or streak it makes. */
export function setDone(tournament: Tournament, set: BracketSet, at: string): void {
  const loser = set.entries.find((entry) => entry !== set.winner) ?? null;
  const [won, lost] = set.entries[0] === set.winner ? set.scores! : [set.scores![1], set.scores![0]];
  push(tournament, {
    at,
    kind: "set_done",
    set: set.id,
    text: `${label(tournament, set)}: ${nameOf(tournament, set.winner)} beats ${nameOf(tournament, loser)} ${won}-${lost}.`,
    ...resultOf(tournament, set),
  });
  const gap = seedOf(tournament, set.winner) - seedOf(tournament, loser);
  if (gap > 0) {
    push(tournament, { at, kind: "upset", set: set.id, text: `Upset: seed ${seedOf(tournament, set.winner)} ${nameOf(tournament, set.winner)} knocks out seed ${seedOf(tournament, loser)}.` });
  }
  const streak = tournament.sets.filter((each) => each.winner === set.winner).length;
  if (streak >= 3) push(tournament, { at, kind: "streak", set: set.id, text: `${nameOf(tournament, set.winner)} has won ${streak} sets in a row.` });
}

/** A decided set's result for Discord, after the bracket moved its players on. */
export function resultOf(tournament: Tournament, set: BracketSet): { result: SetResult } | Record<string, never> {
  const winner = set.entries.indexOf(set.winner);
  if (!set.winner || (winner !== 0 && winner !== 1)) return {};
  const slotOf = (entry: string) => set.entries.indexOf(entry);
  const games = set.games?.map(slotOf).filter((slot): slot is 0 | 1 => slot === 0 || slot === 1);
  const characters = set.facts?.map((facts) => (facts ? ([facts.fighters[0].character, facts.fighters[1].character] as [string, string]) : null));
  const nextOf = (entry: string | null): string | null => {
    const next = entry === null ? undefined : playedSets(tournament).find((each) => each.id !== set.id && !each.winner && each.entries.includes(entry));
    return next ? label(tournament, next) : null;
  };
  return {
    result: {
      round_label: label(tournament, set),
      players: [nameOf(tournament, set.entries[0]), nameOf(tournament, set.entries[1])],
      winner,
      scores: set.scores ? [set.scores[0], set.scores[1]] : null,
      ...(set.forfeit ? { forfeit: set.forfeit } : {}),
      ...(games?.length ? { games } : {}),
      ...(characters?.length && characters.every((each) => each !== null) ? { characters: characters as [string, string][] } : {}),
      next: [nextOf(set.entries[0]), nextOf(set.entries[1])],
    },
  };
}

function label(tournament: Tournament, set: BracketSet): string {
  return setLabel(set, tournament.rounds, isDouble(tournament));
}

export interface PlayerStats {
  discord: string;
  name: string;
  seed: number;
  /** Their place once they are out (or have won); null while still in. */
  place: number | null;
  sets_won: number;
  sets_lost: number;
  games_won: number;
  games_lost: number;
  /** Games played with each character, where the games' facts say. */
  characters: Record<string, number>;
  rounds_won: number;
  perfects: number;
}

export interface Stats {
  sets: { live: number; done: number; total: number };
  players: PlayerStats[];
  upsets: { set: string; winner: string; loser: string; gap: number }[];
  /** The set with the most games so far. */
  longest_set: { set: string; games: number } | null;
  characters: Record<string, number>;
  /** Games whose facts were kept, of those played. */
  games_with_facts: number;
  games: number;
}

export function stats(tournament: Tournament): Stats {
  const places = placements(tournament);
  const players = new Map<string, PlayerStats>();
  tournament.entrants.forEach((entrant, index) => {
    if (!entrant.ember_id) return;
    players.set(entrant.ember_id, {
      discord: entrant.discord,
      name: entrant.name,
      seed: index + 1,
      place: places.get(entrant.discord) ?? null,
      sets_won: 0,
      sets_lost: 0,
      games_won: 0,
      games_lost: 0,
      characters: {},
      rounds_won: 0,
      perfects: 0,
    });
  });
  // A team event's numbers are its players' legs.
  const sets = playedSets(tournament);
  const result: Stats = { sets: { live: 0, done: 0, total: sets.length }, players: [], upsets: [], longest_set: null, characters: {}, games_with_facts: 0, games: 0 };
  for (const set of sets) {
    if (status(set) === "open" && set.underway) result.sets.live += 1;
    if (!set.winner || !set.scores) continue;
    result.sets.done += 1;
    set.entries.forEach((entry, slot) => {
      const player = entry ? players.get(entry) : undefined;
      if (!player) return;
      if (entry === set.winner) player.sets_won += 1;
      else player.sets_lost += 1;
      player.games_won += set.scores![slot]!;
      player.games_lost += set.scores![1 - slot]!;
    });
    const games = set.scores[0] + set.scores[1];
    result.games += games;
    if (!result.longest_set || games > result.longest_set.games) result.longest_set = { set: set.id, games };
    const loser = set.entries.find((entry) => entry !== set.winner) ?? null;
    const gap = seedOf(tournament, set.winner) - seedOf(tournament, loser);
    if (gap > 0) result.upsets.push({ set: set.id, winner: nameOf(tournament, set.winner), loser: nameOf(tournament, loser), gap });
    for (const facts of set.facts ?? []) {
      if (!facts) continue;
      result.games_with_facts += 1;
      facts.fighters.forEach((fighter, slot) => {
        const player = players.get(set.entries[slot]!);
        result.characters[fighter.character] = (result.characters[fighter.character] ?? 0) + 1;
        if (player) player.characters[fighter.character] = (player.characters[fighter.character] ?? 0) + 1;
      });
      for (const round of facts.rounds) {
        const player = round.winner === null ? undefined : players.get(set.entries[round.winner]!);
        if (!player) continue;
        player.rounds_won += 1;
        if (round.perfect) player.perfects += 1;
      }
    }
  }
  result.upsets.sort((a, b) => b.gap - a.gap);
  result.players = [...players.values()].sort((a, b) => (a.place ?? 0) - (b.place ?? 0) || b.sets_won - a.sets_won || a.seed - b.seed);
  return result;
}
