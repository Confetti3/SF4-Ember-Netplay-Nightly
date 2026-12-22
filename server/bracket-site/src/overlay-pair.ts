// Pairing an OBS on another PC with no link to copy, device-code style. The
// dock page without a key (`/overlay/dock`) asks for a code (POST
// /overlay/pair), shows it and polls with its token. An organizer types the
// code on the desk's Stream tab, picks a stream table and presses Pair (POST
// /tournaments/{id}/stream/pair). The next poll hands the OBS its own overlay
// key, bound to that organizer and table; like the organizer's own key it
// follows their pinned or live event (`overlay-follow.ts`). A code lasts 10
// minutes and pairs once; removing the OBS on the desk stops its links.
import { randomBytes, randomInt } from "node:crypto";

import { fail, readJson, type Route } from "./http.ts";
import { newKey } from "./overlay-follow.ts";
import type { OverlayContext } from "./overlay-routes.ts";

export const PAIR_MS = 10 * 60_000;
/** At most this many codes wait at once, so nobody fills the table. */
export const MAX_WAITING = 500;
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

export function pairRoutes(context: OverlayContext): Route[] {
  const { store } = context;
  const now = () => new Date(context.now());
  return [
    [
      "POST",
      /^\/overlay\/pair$/,
      () => {
        // Public: the OBS asking is signed in nowhere.
        const at = now();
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
        // The waiting OBS's poll: its key once, after an organizer paired it.
        const pair = (TOKEN.test(token!) && store.pairOf("token", token!)) || fail(404, "no such pairing");
        if (pair.delivered) fail(410, "this code already paired an OBS; ask for a new one");
        if (pair.key) {
          store.pairDelivered(pair.token);
          return [200, { state: "paired", key: pair.key, stream: pair.stream }];
        }
        if (pair.expires < now().toISOString()) fail(410, "the code lapsed; ask for a new one");
        return [200, { state: "waiting", code: shownCode(pair.code), expires_at: pair.expires }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/stream\/pair$/,
      async (request, [id]) => {
        // One of the event's organizers pairs the OBS to themselves and one table.
        const discord = context.organizer(request) ?? fail(403, "only an organizer pairs an OBS");
        if (!context.found(id!).organizers.includes(discord)) fail(403, "only its organizers may");
        const body = await readJson(request);
        const code = codeOf(body.code) ?? fail(400, "code is the 6 letters and digits the OBS shows, such as K7Q-4MD");
        const stream = body.stream ?? 1;
        if (!Number.isInteger(stream) || (stream as number) < 1 || (stream as number) > 4) fail(400, "stream is the stream table, 1 to 4");
        const pair = store.pairOf("code", code) ?? fail(404, "no OBS waits with that code; check it in the OBS dock");
        if (pair.key) fail(409, "that code already paired an OBS");
        if (pair.expires < now().toISOString()) fail(410, "that code lapsed; the OBS shows a new one");
        const device = { id: randomBytes(9).toString("base64url"), key: newKey(), discord, stream: stream as number, at: now().toISOString() };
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
