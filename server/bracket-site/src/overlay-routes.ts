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
import { setOnStream } from "./live.ts";
import { chosenSet, gamesFromMatch, overlay, playingNow } from "./overlay.ts";
import { followRoutes } from "./overlay-follow.ts";
import type { Store } from "./store.ts";
import { MAX_BREAK_SECS, MAX_CASTERS, MAX_QUEUE, PLATES, streamable, streamOf, type Plate, type Stream } from "./stream.ts";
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
}

/** How often one set's match is read from the bridge, however many overlays ask. */
export const REFRESH_MS = 2000;
/** How long an overlay waits for the bridge before answering with what the site has. */
const WAIT_MS = 1500;
const CASTER = /^[^\p{Cc}]{1,40}$/u;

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

  /** The overlay data of tournament `id` for the set `which` ("stream" or a set ID), its live score read first. */
  async function overlayOf(id: string, which: string) {
    const before = found(id);
    const set = chosenSet(before, which);
    if (set === undefined) fail(404, `no set ${which}`);
    const stream = streamOf(before).queue.map((each) => streamable(before).find((one) => one.id === each)).filter((each) => !!each);
    await refresh(before, [...(set ? [set] : []), ...stream]);
    const tournament = found(id);
    return overlay(tournament, chosenSet(tournament, which) ?? null);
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
        const tournament = change(id!, request, (tournament) => {
          const sets = streamable(tournament);
          const known = (value: unknown, what: string): string => {
            const set = typeof value === "string" ? sets.find((each) => each.id === value) : undefined;
            if (!set) fail(400, `${what}: no set ${String(value)}`);
            if (set.winner) fail(409, `set ${set.id} is decided`);
            return set.id;
          };
          const stream: Stream = { ...streamOf(tournament) };
          if (body.set !== undefined) stream.set = body.set === null ? null : known(body.set, "set");
          if (body.queue !== undefined) {
            if (!Array.isArray(body.queue) || body.queue.length > MAX_QUEUE) fail(400, `queue is a list of up to ${MAX_QUEUE} set IDs`);
            stream.queue = [...new Set(body.queue.map((each) => known(each, "queue")))];
          }
          if (body.url !== undefined) {
            if (body.url !== null && (typeof body.url !== "string" || body.url.length > 200 || !/^https:\/\/[^\s<>]+$/.test(body.url))) fail(400, "url is an https page up to 200 characters, or null");
            stream.url = body.url as string | null;
          }
          if (body.break_secs !== undefined) {
            const secs = body.break_secs;
            if (typeof secs !== "number" || !Number.isInteger(secs) || secs < 0 || secs > MAX_BREAK_SECS) fail(400, `break_secs is whole seconds from 0 (wait for Go) to ${MAX_BREAK_SECS}`);
            stream.break_secs = secs;
          }
          if (body.casters !== undefined) {
            const casters = Array.isArray(body.casters) ? body.casters.map((each) => (typeof each === "string" ? each.trim() : "")) : null;
            if (!casters || casters.length > MAX_CASTERS || !casters.every((each) => CASTER.test(each))) fail(400, `casters is a list of up to ${MAX_CASTERS} names, each 1 to 40 characters`);
            stream.casters = casters;
          }
          stream.queue = stream.queue.filter((each) => each !== stream.set);
          const before = streamOf(tournament).set;
          tournament.stream = stream;
          if (body.overlay !== undefined) {
            const o = (body.overlay ?? {}) as Record<string, unknown>;
            const plate = (value: unknown): value is Plate => (PLATES as readonly unknown[]).includes(value);
            if (o.mode !== "auto" && o.mode !== "manual") fail(400, 'overlay.mode is "auto" or "manual"');
            if (o.pin !== null && o.pin !== undefined && !plate(o.pin)) fail(400, `overlay.pin is one of ${PLATES.join(", ")}, or null`);
            if (o.hidden !== undefined && !(Array.isArray(o.hidden) && o.hidden.every(plate))) fail(400, `overlay.hidden lists plates: ${PLATES.join(", ")}`);
            const pin = (o.pin ?? null) as Plate | null;
            // A pin holds for the set on the overlays now, and ends with it.
            stream.overlay = { mode: o.mode, pin, pin_set: pin ? (chosenSet(tournament, "stream")?.id ?? null) : null, hidden: [...new Set((o.hidden ?? []) as Plate[])] };
          }
          const now = stream.set !== before ? sets.find((each) => each.id === stream.set) : undefined;
          if (now) setOnStream(tournament, now, new Date().toISOString());
        });
        return [200, streamOf(tournament)];
      },
    ],
  ];
}

/** Whether `If-None-Match` names the overlay's version. */
function fresh(header: string | undefined, etag: string): boolean {
  return !!header && header.split(",").some((each) => each.trim().replace(/^W\//, "") === etag || each.trim() === "*");
}
