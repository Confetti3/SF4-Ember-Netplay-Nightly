// Overlay links that follow an organizer instead of one tournament
// (`/overlay/o/{key}/{kind}`), so OBS is set up once: they show the event the
// organizer pinned on the desk, else their live event, else nothing. The key
// is a random token per organizer, not their Discord ID, and rotating it stops
// the old links. Only events the key's organizer organizes are ever shown.
// A paired OBS (`overlay-pair.ts`) has a key of its own that does the same for
// one stream table.
import { randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";

import { fail, readJson, type Route } from "./http.ts";
import type { Overlay } from "./overlay.ts";
import type { OverlayContext } from "./overlay-routes.ts";
import type { Tournament } from "./tournament.ts";

export const KEY = /^[A-Za-z0-9_-]{24}$/;
export const newKey = () => randomBytes(18).toString("base64url");

/** What a following overlay shows when its organizer has nothing on: an empty, transparent page. */
export const IDLE = { idle: true, event: null, version: "idle" } as const;

/** The event an organizer's overlays show: the one pinned while they still organize it, else the live one that went live last. */
export function followed(tournaments: Tournament[], discord: string, pinned: string | null): Tournament | undefined {
  const mine = tournaments.filter((each) => each.organizers.includes(discord) && each.state !== "cancelled");
  const pin = pinned ? mine.find((each) => each.id === pinned) : undefined;
  if (pin) return pin;
  const wentLive = (t: Tournament) => t.log.findLast((change) => change.to === "live")?.at ?? "";
  return mine.filter((each) => each.state === "live").sort((a, b) => wentLive(b).localeCompare(wentLive(a)))[0];
}

export function followRoutes(context: OverlayContext, overlayOf: (id: string, which: string) => Promise<Overlay>): Route[] {
  const { store } = context;
  const mine = (request: IncomingMessage) => context.organizer(request) ?? fail(403, "only an organizer has overlay links");
  const answer = (discord: string) => {
    const { key, pinned } = store.overlayKey(discord, newKey);
    const event = followed(store.all(), discord, pinned);
    return { key, pinned, showing: event ? { id: event.id, title: event.title } : null, devices: store.overlayDevices(discord) };
  };
  return [
    // The signed-in organizer's key, made on first use, and what their overlays show now.
    ["GET", /^\/me\/overlay$/, (request) => [200, answer(mine(request))]],
    [
      "POST",
      /^\/me\/overlay\/rotate$/,
      (request) => {
        const discord = mine(request);
        store.rotateOverlayKey(discord, newKey());
        return [200, answer(discord)];
      },
    ],
    [
      "PUT",
      /^\/me\/overlay$/,
      async (request) => {
        // Pin an event of theirs (null: follow the live one).
        const discord = mine(request);
        const { pinned } = await readJson(request);
        if (pinned !== null && (typeof pinned !== "string" || !store.get(pinned)?.organizers.includes(discord))) fail(403, "pin an event you organize, or null");
        store.pinOverlay(discord, pinned as string | null, newKey);
        return [200, answer(discord)];
      },
    ],
    [
      "GET",
      /^\/overlays\/([^/]+)\/overlay$/,
      async (request, [key], url) => {
        // Public, as the per-event overlay data is: what the key's organizer shows now. A rotated key is gone.
        const owner = (KEY.test(key!) && store.overlayOwner(key!)) || fail(404, "no such overlay link");
        const event = followed(store.all(), owner.discord, owner.pinned);
        // A paired OBS shows the table it was paired to, whatever its links ask.
        const which = owner.stream ? (owner.stream === 1 ? "stream" : `stream${owner.stream}`) : url.searchParams.get("set") || "stream";
        const shown = event ? { ...(await overlayOf(event.id, which).catch(() => overlayOf(event.id, "stream"))), event: event.id } : IDLE;
        const etag = `"${shown.event ?? ""}.${shown.version}"`;
        const headers = { etag, "cache-control": "no-cache" };
        const asked = request.headers["if-none-match"];
        if (asked && asked.split(",").some((each) => each.trim().replace(/^W\//, "") === etag)) return [304, undefined, headers];
        return [200, shown, headers];
      },
    ],
  ];
}
