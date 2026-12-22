// The stream's routes: the overlay data OBS browser sources poll (public,
// no sign-in) and the organizers' stream set, queue and casters.
//
// The live score comes from the bridge the site already asks: while a set
// shown on the overlay is being played, its Ember match (`GET
// /v1/matches/{id}`, the site's bridge credential) is read at most once
// every REFRESH_MS and each game kept on the set (`live_games`).
import type { IncomingMessage } from "node:http";

import type { BridgeClient } from "../../../sdk/typescript/src/index.ts";
import type { BracketSet } from "./bracket.ts";
import { fail, readJson, type Route } from "./http.ts";
import { collectionRoutes } from "./obs-collection.ts";
import { chosenSet, gamesFromMatch, overlay, playingNow, streamNumber } from "./overlay.ts";
import { followRoutes } from "./overlay-follow.ts";
import { pairRoutes } from "./overlay-pair.ts";
import type { Store } from "./store.ts";
import { isReplay, streamable, streamAt, streamOf } from "./stream.ts";
import { applyStreamBody } from "./stream-routes.ts";
import type { Tournament } from "./tournament.ts";

export interface OverlayContext {
  store: Store;
  found: (id: string) => Tournament;
  /** Runs `change` on the tournament and saves it; with a request, only its managers may. */
  change: (id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void) => Tournament;
  bridge: Pick<BridgeClient, "getMatch">;
  now: () => string;
  /** The signed-in organizer asking, if any (their Discord user ID), for their own overlay key. */
  organizer: (request: IncomingMessage) => string | null;
  /** The site's public origin, for the links written into OBS; the request's host when unset. */
  origin?: string;
}

/** How often one set's match is read from the bridge, however many overlays ask. */
export const REFRESH_MS = 2000;
/** How long an overlay waits for the bridge before answering with what the site has. */
const WAIT_MS = 1500;

export function overlayRoutes(context: OverlayContext): Route[] {
  const { store, found, change, bridge } = context;
  /** When each set's match was last asked for, and the asks still out. */
  const asked = new Map<string, number>();
  const asking = new Map<string, Promise<void>>();

  /** Reads each set's games from the bridge and keeps them when they changed. */
  function ask(id: string, set: BracketSet): Promise<void> {
    const key = `${id} ${set.id}`;
    const running = asking.get(key);
    if (running) return running;
    asked.set(key, Date.parse(context.now()));
    const done = bridge
      .getMatch(set.ember_match!)
      .then((match) => {
        // The tournament as it is now: another write may have come meanwhile.
        const tournament = store.get(id);
        const now = tournament && streamable(tournament).find((each) => each.id === set.id);
        if (!now || now.winner || now.ember_match !== set.ember_match) return;
        const games = gamesFromMatch(match as Record<string, unknown>, now);
        const playing = playingNow(match as Record<string, unknown>);
        if (JSON.stringify(games) === JSON.stringify(now.live_games ?? []) && playing === !!now.live_playing) return;
        now.live_games = games;
        now.live_playing = playing;
        store.save(tournament!);
      })
      .catch((error: unknown) => console.error(`the bridge's match ${set.ember_match} for ${key}: ${error instanceof Error ? error.message : error}`))
      .finally(() => asking.delete(key));
    asking.set(key, done);
    return done;
  }

  /** The overlay data of tournament `id` for the set `which` ("stream" to "stream4", a table, or a set ID), its live score read first. */
  async function overlayOf(id: string, which: string) {
    const before = found(id);
    const set = chosenSet(before, which);
    if (set === undefined) fail(404, `no set ${which}`);
    const n = streamNumber(which) ?? 0;
    const queued = (streamAt(before, n)?.queue ?? []).filter((each) => !isReplay(each));
    const stream = queued.map((each) => streamable(before).find((one) => one.id === each)).filter((each) => !!each);
    await refresh(before, [...(set ? [set] : []), ...stream]);
    const tournament = found(id);
    return overlay(tournament, chosenSet(tournament, which) ?? null, n);
  }

  async function refresh(tournament: Tournament, sets: BracketSet[]): Promise<void> {
    const at = Date.parse(context.now());
    const due = sets.filter((set) => set.underway && !set.winner && set.ember_match && at - (asked.get(`${tournament.id} ${set.id}`) ?? -Infinity) >= REFRESH_MS);
    if (!due.length) return;
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, WAIT_MS)));
    await Promise.race([Promise.all(due.map((set) => ask(tournament.id, set))), late]);
    clearTimeout(timer);
  }

  return [
    ...followRoutes(context, overlayOf),
    ...pairRoutes(context),
    ...collectionRoutes(context),
    [
      "GET",
      /^\/tournaments\/([^/]+)\/overlay$/,
      async (request, [id], url) => {
        const shown = await overlayOf(id!, url.searchParams.get("set") || "stream");
        const etag = `"${shown.version}"`;
        const headers = { etag, "cache-control": "no-cache" };
        if (fresh(request.headers["if-none-match"], etag)) return [304, undefined, headers];
        return [200, shown, headers];
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/stream$/,
      async (request, [id]) => {
        const body = await readJson(request);
        const tournament = change(id!, request, (tournament) => void applyStreamBody(tournament, 0, body, false));
        return [200, streamOf(tournament)];
      },
    ],
  ];
}

/** Whether `If-None-Match` names the overlay's version. */
function fresh(header: string | undefined, etag: string): boolean {
  return !!header && header.split(",").some((each) => each.trim().replace(/^W\//, "") === etag || each.trim() === "*");
}
