// Both players of a set pressed Ready at their table in the match room. The
// bridge names the ready fighters on the set's Ember match (`ready`, from
// each player's own signed claims). The site keeps on the set
// (`BracketSet.both_ready`) the first moment both were, once per match, for
// the notice its organizers get, and whether both are ready right now, for
// the mark on their desks on the web and in the game.
import type { BridgeClient } from "../../../sdk/typescript/src/index.ts";
import type { BracketSet } from "./bracket.ts";
import { playedSets } from "./league.ts";
import type { Viewer } from "./page-matches.ts";
import type { Store } from "./store.ts";
import { allStreams } from "./stream.ts";
import { byHand, type Tournament } from "./tournament.ts";

/** How often the open sets' matches are read from the bridge. */
export const READY_CHECK_MS = 5000;

/** What a bridge match says of its fighters' Ready. */
export interface MatchReady {
  /** It names both fighters as ready now. */
  both: boolean;
  /** Their games agreed to start one, which took both ready: nobody waits at the table any more. */
  started: boolean;
}

export function matchReady(match: Record<string, unknown>): MatchReady {
  const ready = Array.isArray(match.ready) ? match.ready : [];
  const attempts = Array.isArray(match.attempts) ? (match.attempts as Record<string, unknown>[]) : [];
  return { both: new Set(ready).size >= 2, started: attempts.some((attempt) => attempt?.source === "player_agreement") };
}

/** What the set keeps of its current match's Ready, if anything. */
const kept = (set: BracketSet) => (set.ember_match && set.both_ready?.ember_match === set.ember_match ? set.both_ready : undefined);
/** Whether both players are ready at their table right now, with no game of the match started. */
export const readyNow = (set: BracketSet) => !!kept(set)?.now && !set.winner;

/** Takes what the bridge said into the set; true when the set changed. */
export function keepReady(set: BracketSet, said: MatchReady, at: string): boolean {
  const before = JSON.stringify(set.both_ready);
  const was = kept(set);
  if (said.both || said.started || was) {
    set.both_ready = {
      ember_match: set.ember_match!,
      at: was?.at ?? at,
      ...(said.both && !said.started ? { now: true as const } : {}),
      ...(said.started || was?.started ? { started: true as const } : {}),
    };
  }
  return JSON.stringify(set.both_ready) !== before;
}

/**
 * The set as `viewer` may read it. Its Ready is for the tournament's staff:
 * organizers and admins read every set's, a table's streamer only that of
 * the sets on their table (on it or in its queue). Anyone else gets the set
 * without it.
 */
export function readyFor<S extends BracketSet>(tournament: Tournament, set: S, viewer?: Viewer): S {
  if (!set.both_ready) return set;
  const mine = viewer?.table === undefined ? undefined : allStreams(tournament).find(({ n }) => n === viewer.table)?.stream;
  if (viewer?.staff && (viewer.table === undefined || mine?.set === set.id || mine?.queue.includes(set.id))) return set;
  const { both_ready: _, ...rest } = set;
  return rest as S;
}

/**
 * The check the site runs every READY_CHECK_MS: each live tournament's open
 * sets with a match no game of which has started are read from the bridge.
 * The first time both players are ready the set keeps when, once per match
 * (a new match for the set, a new attempt, is told again), and `now` follows
 * what the bridge says until a game starts. One run at a time.
 */
export function readyWatch(store: Store, bridge: Pick<BridgeClient, "getMatch">, now: () => string): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      for (const tournament of store.all()) {
        if (tournament.state !== "live") continue;
        const due = playedSets(tournament).filter((set) => !set.winner && set.ember_match && !byHand(set) && !kept(set)?.started);
        const read = await Promise.all(due.map((set) => bridge.getMatch(set.ember_match!).then(matchReady).catch(() => null)));
        const said = new Map(due.flatMap((set, index) => (read[index] ? [[`${set.id} ${set.ember_match}`, read[index]] as const] : [])));
        if (!said.size) continue;
        // The tournament as it is now: another write may have come meanwhile.
        const fresh = store.get(tournament.id);
        if (!fresh) continue;
        let changed = false;
        for (const set of playedSets(fresh)) {
          const one = set.winner ? undefined : said.get(`${set.id} ${set.ember_match}`);
          if (one && keepReady(set, one, now())) changed = true;
        }
        if (changed) store.save(fresh);
      }
    } finally {
      running = false;
    }
  };
}
