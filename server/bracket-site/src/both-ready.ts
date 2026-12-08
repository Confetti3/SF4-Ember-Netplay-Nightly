// Both players of a set pressed Ready at their table in the match room. The
// bridge names the ready fighters on the set's Ember match (`ready`, from
// each player's own signed claims), and the site keeps the moment on the set
// (`BracketSet.both_ready`), once per match, so the organizers' desks on the
// web and in the game can tell them.
import type { BridgeClient } from "../../../sdk/typescript/src/index.ts";
import type { BracketSet } from "./bracket.ts";
import { playedSets } from "./league.ts";
import type { Store } from "./store.ts";
import { byHand } from "./tournament.ts";

/** How often the open sets' matches are read from the bridge. */
export const READY_CHECK_MS = 5000;

/**
 * Whether a bridge match says both fighters are ready: it names both, or
 * their games already agreed to start one, which takes both.
 */
export function bothReady(match: Record<string, unknown>): boolean {
  const ready = Array.isArray(match.ready) ? match.ready : [];
  const attempts = Array.isArray(match.attempts) ? (match.attempts as Record<string, unknown>[]) : [];
  return new Set(ready).size >= 2 || attempts.some((attempt) => attempt?.source === "player_agreement");
}

/** Whether both players were ready for the match the set has now. */
export const readyNow = (set: BracketSet) => !!set.ember_match && set.both_ready?.ember_match === set.ember_match;

/**
 * The check the site runs every READY_CHECK_MS: each live tournament's open
 * sets whose match has not had both players ready yet are read from the
 * bridge, and the first time one has, the set keeps when. A new match for the
 * set (a new attempt) is told again. One run at a time.
 */
export function readyWatch(store: Store, bridge: Pick<BridgeClient, "getMatch">, now: () => string): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      for (const tournament of store.all()) {
        if (tournament.state !== "live") continue;
        const due = playedSets(tournament).filter((set) => !set.winner && set.ember_match && !byHand(set) && !readyNow(set));
        const read = await Promise.all(due.map((set) => bridge.getMatch(set.ember_match!).then(bothReady, () => false)));
        const ready = new Map(due.filter((_, index) => read[index]).map((set) => [set.id, set.ember_match!]));
        // The tournament as it is now: another write may have come meanwhile.
        const fresh = ready.size ? store.get(tournament.id) : undefined;
        const sets = fresh ? playedSets(fresh).filter((set) => !set.winner && ready.get(set.id) === set.ember_match && !readyNow(set)) : [];
        for (const set of sets) set.both_ready = { ember_match: set.ember_match!, at: now() };
        if (sets.length) store.save(fresh!);
      }
    } finally {
      running = false;
    }
  };
}
