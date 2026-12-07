// The stream tables' routes in the hub: change a table (PUT streams/{n}),
// hand it an item (POST streams/{n}/items), move it on (POST
// streams/{n}/advance), move a queued item to another table (POST
// streams/{n}/move, organizers only), let go its held set (POST streams/{n}/go) and follow it from the game (POST watch-next).
// Organizers may act on every table; a table's streamer on their own only.
import type { IncomingMessage } from "node:http";

import { setLabel, type BracketSet } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { fail, readJson, type Route } from "./http.ts";
import type { HubContext } from "./hub-routes.ts";
import { setOnStream } from "./live.ts";
import { heldOn, holdOnDeck, isReplay, letsGo, MAX_QUEUE, MAX_STREAMS, queueOwnSets, streamable, streamAt, streamerOf, tableExists } from "./stream.ts";
import { addItem, advanceTable, moveItem, PLACES, type Place } from "./stream-items.ts";
import { applyStreamBody } from "./stream-routes.ts";
import type { Tournament } from "./tournament.ts";

/** How many replays of the event the hub lists. */
export const MAX_REPLAYS = 24;

interface TableHelpers {
  watcher: (request: IncomingMessage, t: Tournament) => { organizer: boolean; stream: number | null };
  nameOf: (t: Tournament, discord: string) => string | undefined;
}

/**
 * The event's sets with a replay: decided with an Ember match, the one
 * decided last first (by the feed's results), at most MAX_REPLAYS.
 */
export function replaysOf(t: Tournament) {
  const feed = t.feed ?? [];
  const when = (set: BracketSet) => feed.findLastIndex((item) => item.kind === "set_done" && item.set === set.id);
  const name = (entry: string | null) => {
    const team = entry ? t.teams?.find((each) => each.id === entry) : undefined;
    if (team) return team.tag ? `[${team.tag}] ${team.name}` : team.name;
    return (entry && t.entrants.find((each) => each.ember_id === entry)?.name) || "?";
  };
  return streamable(t)
    .filter((set) => set.winner && set.ember_match && !set.forfeit)
    .map((set) => ({ set, at: when(set) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_REPLAYS)
    .map(({ set }) => ({
      set: set.id,
      match_id: set.ember_match!,
      round_label: setLabel(set, t.rounds, isDouble(t)),
      players: [name(set.entries[0]), name(set.entries[1])],
      score: set.scores ?? null,
      games: set.live_games?.length || (set.scores ? set.scores[0] + set.scores[1] : 0),
    }));
}

export function tableRoutes(context: HubContext, { watcher, nameOf }: TableHelpers): Route[] {
  const { found, signedIn, manages } = context;
  const tableNumber = (which: string) => {
    const n = Number(which);
    if (n >= MAX_STREAMS) fail(404, `no table ${n + 1}; stream tables are 0 to ${MAX_STREAMS - 1}`);
    return n;
  };
  /** Lets in an organizer, or table n's streamer; whether an organizer asks. */
  function onTable(request: IncomingMessage, id: string, n: number): boolean {
    const who = signedIn(request);
    const t = found(id);
    if (manages(who, t)) return true;
    if (streamerOf(who.discord, t) !== n) fail(403, "only its organizers, or this table's streamer, may");
    return false;
  }
  /** Calls out each live set a table moved on to and holds the one now on deck. */
  const after = (t: Tournament, moved: Map<number, BracketSet>) => {
    const at = context.now();
    for (const [n, set] of moved) setOnStream(t, set, at, streamAt(t, n));
    holdOnDeck(t, moved, at);
  };

  return [
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)$/,
      async (request, [id, which]) => {
        const n = tableNumber(which!);
        const who = signedIn(request);
        const organizer = manages(who, found(id!));
        const body = await readJson(request);
        if (!organizer && (streamerOf(who.discord, found(id!)) !== n || body.streamer !== undefined)) fail(403, "only its organizers, or this table's streamer, may");
        const t = context.change(id!, organizer ? request : null, (t) => {
          applyStreamBody(t, n, body, !organizer, (discord) => nameOf(t, discord));
          // A streamer who plays too: their own sets join their table now.
          if (body.streamer) after(t, queueOwnSets(t));
        });
        return [200, { n, ...streamAt(t, n)! }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)\/items$/,
      async (request, [id, which]) => {
        const n = tableNumber(which!);
        const organizer = onTable(request, id!, n);
        const body = await readJson(request);
        const at = (body.at ?? "end") as Place;
        if (!PLACES.includes(at)) fail(400, 'at is "end", "next" or "now"');
        const t = context.change(id!, organizer ? request : null, (t) => after(t, addItem(t, n, body.item, at, !organizer)));
        return [200, { n, ...streamAt(t, n)! }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)\/move$/,
      async (request, [id, which]) => {
        // An organizer moves an item not started yet from table n's queue to another table.
        const n = tableNumber(which!);
        if (!manages(signedIn(request), found(id!))) fail(403, "only its organizers move items between tables");
        const body = await readJson(request);
        const to = body.to;
        if (typeof to !== "number" || !Number.isInteger(to) || to < 0 || to >= MAX_STREAMS || to === n) fail(400, `to is another table, 0 to ${MAX_STREAMS - 1}`);
        const at = body.at ?? "end";
        if (at !== "end" && at !== "next") fail(400, 'at is "end" or "next"');
        // `items` moves several at once, in order, all or none (the game's Move to table N for a table without its streamer).
        const items = body.items === undefined ? [body.item] : Array.isArray(body.items) && body.items.length >= 1 && body.items.length <= MAX_QUEUE ? (at === "next" ? [...body.items].reverse() : body.items) : fail(400, `items is a list of 1 to ${MAX_QUEUE} items`);
        const t = context.change(id!, request, (t) => {
          for (const item of items) after(t, moveItem(t, n, item, to, at));
        });
        return [200, { n: to, ...streamAt(t, to)! }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)\/advance$/,
      async (request, [id, which]) => {
        const n = tableNumber(which!);
        const organizer = onTable(request, id!, n);
        const body = await readJson(request);
        const t = context.change(id!, organizer ? request : null, (t) => after(t, advanceTable(t, n, body.after)));
        return [200, { n, ...streamAt(t, n)! }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)\/go$/,
      async (request, [id, which]) => {
        // Go now on a table: lets go the held set on it (the one on the table first, else the one on deck).
        // Organizers and admins may let go any hold; a table's own streamer only the stream's own (letsGo).
        const n = tableNumber(which!);
        const who = signedIn(request);
        const before = found(id!);
        const organizer = manages(who, before);
        if (!organizer && streamerOf(who.discord, before) !== n) fail(403, "only its organizers, or this table's streamer, may");
        if (!tableExists(before, n)) fail(404, `no table ${n + 1}`);
        const held = heldOn(before, n) ?? fail(409, `nothing is held on table ${n + 1}`);
        if (!organizer && !letsGo(who.discord, before, held.id)) fail(403, "a hold the desk put on a set is the organizers' to let go");
        if (held.ember_match) await context.bridge.holdStart(held.ember_match, false).catch(context.bridgeFailure);
        const t = context.change(id!, organizer ? request : null, (t) => {
          const set = streamable(t).find((each) => each.id === held.id)!;
          delete set.release_at;
          delete set.stream_hold;
          delete set.start_held;
          if (set.ember_match) set.hold_sent = "free";
        });
        return [200, context.seen(request, t)];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/watch-next$/,
      async (request, [id]) => {
        // The set a game following table n watches once the one it watched has
        // ended, so it is never left in a finished set's room: the set on that
        // table, the one on deck, then its queue, each with an Ember match
        // still to finish. A replay on the table: none, and `item` names it, so
        // the game goes back to the hub and its station plays it. None: the
        // game goes back to the hub.
        const t = found(id!);
        const asker = watcher(request, t);
        const body = await readJson(request);
        const n = body.stream === undefined ? 0 : Number.isInteger(body.stream) && (body.stream as number) >= 0 && (body.stream as number) < MAX_STREAMS ? (body.stream as number) : fail(400, `stream is 0 to ${MAX_STREAMS - 1}`);
        if (!asker.organizer && asker.stream !== n) fail(403, "a streamer follows their own table");
        const afterMatch = typeof body.after === "string" ? body.after : null;
        const stream = streamAt(t, n);
        const item = stream?.set ?? null;
        if (isReplay(item)) return [200, { match_id: null, set: null, item, mine: false }];
        const sets = streamable(t);
        const live = stream ? stream.queue.filter((token) => !isReplay(token)) : [];
        const deck = live.filter((setId) => sets.some((set) => set.id === setId && set.on_deck));
        const order = stream ? [stream.set, ...deck, ...live] : [];
        const next = order
          .map((setId) => sets.find((set) => set.id === setId))
          .find((set) => set && set.ember_match && !set.winner && set.ember_match !== afterMatch);
        if (!next) return [200, { match_id: null, set: null, item, mine: false }];
        // A streamer who plays too and is in that set plays it rather than watching it.
        const discord = signedIn(request).discord;
        const ember = discord ? t.entrants.find((each) => each.discord === discord)?.ember_id : null;
        const mine = !!ember && next.entries.includes(ember);
        if (!mine) await context.letWatch(request, next.ember_match!);
        return [200, { match_id: next.ember_match, set: next.id, item, mine }];
      },
    ],
  ];
}
