// Pairing an OBS on another PC with no link to copy, device-code style. The
// dock page without a key (`/overlay/dock`) asks for a code (POST
// /overlay/pair), shows it and polls with its token. An organizer types the
// code on the desk's Stream tab, picks a stream table and presses Pair (POST
// /tournaments/{id}/stream/pair). The next poll hands the OBS its own overlay
// key, bound to that organizer and table, until the code lapses; like the organizer's own key it
// follows their pinned or live event (`overlay-follow.ts`). A code lasts 10
// minutes and pairs once; removing the OBS on the desk stops its links.
import { randomBytes, randomInt } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

import { fail, readJson, type Route } from "./http.ts";
import { newKey } from "./overlay-follow.ts";
import type { OverlayContext } from "./overlay-routes.ts";

export const PAIR_MS = 10 * 60_000;
/** Codes one address may ask for per PAIR_MS: a dock asks again only when its code lapses or it reloads. */
export const ASKS_PER_ADDRESS = 10;
/** At most this many codes wait at once, a backstop behind the limit per address. */
export const MAX_WAITING = 500;
/** Wrong codes an organizer may type per minute, so codes are not guessed. */
export const MISSES_PER_MINUTE = 10;
/** No 0/O or 1/I: the code is read off a screen and typed. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TOKEN = /^[A-Za-z0-9_-]{32}$/;
const DEVICE = /^[A-Za-z0-9_-]{12}$/;

/** Six letters and digits, shown as K7Q-4MD. */
export const newCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
/** The code as typed, without the dash, spaces or case; null when it cannot be one. */
export function codeOf(typed: unknown): string | null {
  const code = typeof typed === "string" ? typed.toUpperCase().replace(/[\s-]/g, "") : "";
  return code.length === 6 && [...code].every((each) => ALPHABET.includes(each)) ? code : null;
}
export const shownCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;
/** The stream table asked for, 1 to 4 (1 when left out); null when it is none. */
export function tableOf(asked: unknown): number | null {
  const table = asked ?? 1;
  return typeof table === "number" && Number.isInteger(table) && table >= 1 && table <= 4 ? table : null;
}

/**
 * Who asks: the one X-Real-IP the proxy sets (nginx overwrites the client's),
 * else the connection's address. Without a proxy in front the header could be
 * made up, and then only MAX_WAITING holds.
 */
export function askerOf(request: IncomingMessage): string {
  const real = request.headers["x-real-ip"];
  return typeof real === "string" && isIP(real.trim()) ? real.trim() : (request.socket.remoteAddress ?? "");
}

/** Times per key within `span` ms, at most `most` each, in memory (a restart forgets them), for at most KEYS keys. */
const KEYS = 4096;
export function windowed(span: number, most: number) {
  const seen = new Map<string, number[]>();
  const recent = (key: string, at: number) => (seen.get(key) ?? []).filter((each) => at - each < span);
  return {
    /** Whether key has used up its window at `at`. */
    full: (key: string, at: number) => recent(key, at).length >= most,
    /** Counts one for key at `at`; false when the table holds KEYS other keys still in their window. */
    note(key: string, at: number): boolean {
      if (!seen.has(key) && seen.size >= KEYS) for (const [other] of seen) if (!recent(other, at).length) seen.delete(other);
      if (!seen.has(key) && seen.size >= KEYS) return false;
      seen.set(key, [...recent(key, at), at]);
      return true;
    },
  };
}

export function pairRoutes(context: OverlayContext): Route[] {
  const { store } = context;
  const now = () => new Date(context.now());
  const asks = windowed(PAIR_MS, ASKS_PER_ADDRESS);
  const misses = windowed(60_000, MISSES_PER_MINUTE);
  return [
    [
      "POST",
      /^\/overlay\/pair$/,
      (request) => {
        // Public: the OBS asking is signed in nowhere, so it is limited by its address.
        const at = now();
        const asker = askerOf(request);
        if (asks.full(asker, at.getTime()) || !asks.note(asker, at.getTime())) fail(429, "this network asked for many codes; try again in a few minutes");
        if (store.pairsWaiting(at.toISOString()) >= MAX_WAITING) fail(429, "too many OBS wait to pair; try again in a few minutes");
        const expires = new Date(at.getTime() + PAIR_MS).toISOString();
        for (let tries = 0; tries < 5; tries++) {
          const token = randomBytes(24).toString("base64url");
          const code = newCode();
          if (store.pairAdd(token, code, expires, at.toISOString())) return [201, { code: shownCode(code), token, expires_at: expires }];
        }
        return fail(503, "no free code; try again");
      },
    ],
    [
      "GET",
      /^\/overlay\/pair\/([^/]+)$/,
      (_request, [token]) => {
        // The waiting OBS's poll: its key once an organizer paired it, again on each poll until the pairing lapses,
        // so a lost answer leaves no paired OBS that no OBS holds. The token is the secret.
        const pair = (TOKEN.test(token!) && store.pairOf("token", token!)) || fail(404, "no such pairing");
        if (pair.expires < now().toISOString()) fail(410, "the code lapsed; ask for a new one");
        if (pair.key) return [200, { state: "paired", key: pair.key, stream: pair.stream }];
        return [200, { state: "waiting", code: shownCode(pair.code), expires_at: pair.expires }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/stream\/pair$/,
      async (request, [id]) => {
        // One of the event's organizers pairs the OBS to themselves and one table. Not the site's `manages`
        // rule: the OBS gets the asker's own key, which shows only events the asker organizes (`followed`),
        // so an admin who does not organize this event would get an OBS that never shows it.
        const discord = context.organizer(request) ?? fail(403, "only an organizer pairs an OBS");
        if (!context.found(id!).organizers.includes(discord)) fail(403, "only its organizers may");
        const body = await readJson(request);
        const code = codeOf(body.code) ?? fail(400, "code is the 6 letters and digits the OBS shows, such as K7Q-4MD");
        const stream = tableOf(body.stream) ?? fail(400, "stream is the stream table, 1 to 4");
        const at = now().getTime();
        if (misses.full(discord, at)) fail(429, "too many wrong codes; wait a minute, then check the code in the OBS dock");
        const pair = store.pairOf("code", code);
        if (!pair) {
          misses.note(discord, at);
          fail(404, "no OBS waits with that code; check it in the OBS dock");
        }
        if (pair.key) fail(409, "that code already paired an OBS");
        if (pair.expires < now().toISOString()) fail(410, "that code lapsed; the OBS shows a new one");
        const device = { id: randomBytes(9).toString("base64url"), key: newKey(), discord, stream, at: now().toISOString() };
        if (!store.pairClaim(code, device)) fail(409, "that code already paired an OBS");
        return [200, { id: device.id, stream: device.stream, at: device.at }];
      },
    ],
    [
      "DELETE",
      /^\/me\/overlay\/devices\/([^/]+)$/,
      (request, [device]) => {
        const discord = context.organizer(request) ?? fail(403, "only an organizer has paired OBS");
        if (!DEVICE.test(device!) || !store.overlayDeviceRemove(discord, device!)) fail(404, "no such paired OBS");
        return [200, { devices: store.overlayDevices(discord) }];
      },
    ],
  ];
}
