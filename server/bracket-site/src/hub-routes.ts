// The tournament hub the game shows everyone in an event: the events a
// player is in, one event's sets, stream tables, replays, chat and who is
// there, the chat itself and watching sets from the game; the stream tables'
// own routes are in stream-table-routes.ts (docs/design/BRACKET_SITE.md, "Hub").
//
// Presence and the chat's rate limits live in memory: a restart forgets them.
import type { IncomingMessage } from "node:http";

import { status } from "./bracket.ts";
import { fail, Failure, readJson, type Json, type Route } from "./http.ts";
import type { Viewer } from "./page-matches.ts";
import { findByMatch, seatOf } from "./seat.ts";
import type { Actor } from "./server.ts";
import type { Store } from "./store.ts";
import { allStreams, DEFAULT_BREAK_SECS, kindOf, MAX_STREAMS, parseItem, streamable, streamerOf, streamOf, tableExists, type Stream } from "./stream.ts";
import { replaysOf, tableRoutes } from "./stream-table-routes.ts";
import type { Tournament } from "./tournament.ts";

export interface HubContext {
  store: Store;
  found: (id: string) => Tournament;
  /** The tournament as `viewer` may see it: match links only for their own sets, or all for staff (page-matches.ts). */
  view: (tournament: Tournament, viewer?: Viewer) => Json;
  signedIn: (request: IncomingMessage) => Actor;
  manager: (request: IncomingMessage, tournament: Tournament) => Tournament;
  manages: (who: Actor | undefined, managed: { organizers: string[] }) => boolean;
  now: () => string;
  change: (id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void) => Tournament;
  /** Lets the asker's Ember ID watch `match` on the bridge; their Ember ID. */
  letWatch: (request: IncomingMessage, match: string) => Promise<string>;
  /** The bridge, for the start hold of a set's match (Go). */
  bridge: { holdStart: (match: string, held: boolean) => Promise<unknown> };
  /** Turns a bridge failure into the site's answer. */
  bridgeFailure: (error: unknown) => never;
  /** The tournament as the asker may see it, for a route's answer. */
  seen: (request: IncomingMessage, tournament: Tournament) => Json;
}

export type Role = "organizer" | "streamer" | "player" | "viewer";

/** How long someone shows in the hub after their last read. */
export const PRESENT_MS = 90_000;
export const MAX_CHAT = 300;
/** At most one message every 2 s, and 10 a minute, per person and event. */
const GAP_MS = 2000;
const WINDOW_MS = 60_000;
const PER_WINDOW = 10;
const OPEN = ["check_in", "live"];
const CLOSED = ["archived", "cancelled"];

export function hubRoutes(context: HubContext): Route[] {
  const { store, found, signedIn, manager, manages } = context;
  const presence = new Map<string, Map<string, { name: string; role: Role; at: number }>>();
  const posts = new Map<string, number[]>();
  const clock = () => Date.parse(context.now());

  const entrantOf = (who: Actor, t: Tournament) => (who.discord ? t.entrants.find((each) => each.discord === who.discord) : undefined);
  function roleOf(who: Actor, t: Tournament): Role {
    // An account the event lists as an organizer is always in, with or without the site's organizer flag;
    // what they may change there is still decided by `manages`.
    if (manages(who, t) || (!!who.discord && t.organizers.includes(who.discord))) return "organizer";
    if (streamerOf(who.discord, t) !== null) return "streamer";
    return entrantOf(who, t) ? "player" : "viewer";
  }
  /** Lets in an organizer, or one of the event's streamers; which stream they run. */
  function watcher(request: IncomingMessage, t: Tournament): { organizer: boolean; stream: number | null } {
    const who = signedIn(request);
    // Watching changes nothing in the event, so an admin is asked for no reason here.
    if (manages(who, t)) return { organizer: true, stream: streamerOf(who.discord, t) };
    const n = streamerOf(who.discord, t);
    if (n === null) fail(403, "only its organizers and streamers may");
    return { organizer: false, stream: n };
  }
  /** Whom an organizer may make streamer: an entrant, an organizer, or someone in the hub. */
  function nameOf(t: Tournament, discord: string): string | undefined {
    const here = presence.get(t.id)?.get(discord)?.name;
    return t.entrants.find((each) => each.discord === discord)?.name ?? here ?? (t.organizers.includes(discord) ? discord : undefined);
  }
  /**
   * Whom the desk's Add a streamer offers, each once and named by nameOf:
   * entrants, those in the room now, then the event's organizers. Those
   * already on a table are left out. The pick is checked again by nameOf.
   */
  function candidates(t: Tournament): { discord: string; name: string; why: string }[] {
    const taken = new Set(allStreams(t).map(({ stream }) => stream.streamer?.discord));
    const at = clock();
    const here = [...(presence.get(t.id) ?? [])].filter(([, row]) => at - row.at <= PRESENT_MS);
    const people = new Map<string, { discord: string; name: string; why: string }>();
    const add = (discord: string, why: string) => {
      const name = taken.has(discord) || people.has(discord) ? undefined : nameOf(t, discord);
      if (name !== undefined) people.set(discord, { discord, name, why });
    };
    for (const entrant of t.entrants) add(entrant.discord, "entrant");
    for (const [discord, row] of here) add(discord, row.role === "organizer" ? "organizer" : "in the room");
    for (const organizer of t.organizers) add(organizer, "co-organizer");
    return [...people.values()];
  }
  const streamView = (id: string, n: number, stream: Stream, here: boolean) => ({
    n,
    table: n + 1,
    // Table 1 always has its organizers; another table its streamer while they read the hub.
    streamer_here: here,
    set: stream.set,
    item: (() => {
      const item = parseItem(stream.set);
      return item ? { kind: item.kind, set: item.set, game: item.kind === "replay" ? item.game : null } : null;
    })(),
    queue: stream.queue,
    on_deck: stream.set !== null ? (stream.queue[0] ?? null) : null,
    streamer: stream.streamer ? { discord: stream.streamer.discord, name: stream.streamer.name, kind: kindOf(stream.streamer) } : null,
    url: stream.url ?? null,
    casters: stream.casters,
    break_secs: stream.break_secs ?? DEFAULT_BREAK_SECS,
    overlay: `/overlay/${encodeURIComponent(id)}/scoreboard?stream=${n + 1}`,
  });
  /** The asker's undecided set, one under way first, and where it stands on the tables. */
  function mySet(who: Actor, t: Tournament) {
    const ember = entrantOf(who, t)?.ember_id;
    if (!ember) return { set: null, match_id: null, seat: null };
    const rank = (set: ReturnType<typeof streamable>[number]) => (set.underway ? 0 : status(set) === "open" ? 1 : 2);
    const mine = streamable(t)
      .filter((set) => !set.winner && set.entries.includes(ember))
      .sort((a, b) => rank(a) - rank(b))[0];
    return { set: mine?.id ?? null, match_id: mine?.ember_match ?? null, seat: mine ? seatOf(t, mine) : null };
  }

  return [
    [
      "GET",
      /^\/hub$/,
      (request, _, url) => {
        const who = signedIn(request);
        // ?match=<emt>: where that set stands, for one of its fighters or its organizers only; null for anyone else.
        const match = url.searchParams.get("match");
        if (match !== null && !/^emt_[A-Za-z0-9-]{1,64}$/.test(match)) fail(400, "match is an Ember match ID");
        const asked = match ? findByMatch(store, match) : null;
        const ember = asked && entrantOf(who, asked.tournament)?.ember_id;
        const seat = asked && ((ember && asked.set.entries.includes(ember)) || manages(who, asked.tournament)) ? seatOf(asked.tournament, asked.set) : null;
        // The same rule as reading one event's hub (roleOf), so no row is offered that the read then refuses:
        // entrants, the event's organizers and streamers, and every event to an admin.
        const events = who.discord
          ? store
              .all()
              .filter((t) => OPEN.includes(t.state))
              .map((t) => {
                const role = roleOf(who, t);
                // A streamer's row also says which table is theirs (0 to 3), for the card's text.
                return role !== "viewer" && { id: t.id, title: t.title, state: t.state, role, ...(role === "streamer" ? { stream: streamerOf(who.discord, t) } : {}) };
              })
              .filter((each) => !!each)
          : [];
        return [200, match === null ? { events } : { events, seat }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/hub$/,
      (request, [id], url) => {
        const who = signedIn(request);
        const t = found(id!);
        const since = Number(url.searchParams.get("since") ?? 0);
        if (!Number.isInteger(since) || since < 0) fail(400, "since is a whole number");
        const role = roleOf(who, t);
        // The room is for players and staff: entrants (in or out, team substitutes too), the event's organizers
        // and streamers, and admins. Anyone else is refused and never shows in who is here.
        if (role === "viewer") fail(403, "the room is for the event's players and staff");
        const at = clock();
        const here = presence.get(t.id) ?? new Map();
        presence.set(t.id, here);
        if (who.discord) here.set(who.discord, { name: entrantOf(who, t)?.name ?? who.name ?? who.discord, role, at });
        for (const [discord, row] of here) if (at - row.at > PRESENT_MS) here.delete(discord);
        // Table 1 always; the others while they have a streamer.
        const present = (stream: Stream) => !!stream.streamer && here.has(stream.streamer.discord);
        const streams = [
          streamView(t.id, 0, streamOf(t), true),
          ...allStreams(t)
            .filter(({ n }) => n > 0 && tableExists(t, n))
            .map(({ n, stream }) => streamView(t.id, n, stream, present(stream))),
        ];
        return [
          200,
          {
            role,
            my_stream: streamerOf(who.discord, t) ?? (role === "organizer" ? 0 : null),
            me: mySet(who, t),
            tournament: context.view(t, { ember: entrantOf(who, t)?.ember_id ?? null, staff: role === "organizer" || role === "streamer", ...(role === "streamer" ? { table: streamerOf(who.discord, t)! } : {}) }),
            streams,
            max_tables: MAX_STREAMS,
            replays: replaysOf(t),
            archive_event: t.title,
            chat: { items: store.chatSince(t.id, since), last: store.chatLast(t.id), removed: store.chatRemoved(t.id) },
            present: [...here].map(([discord, row]) => ({ discord, name: row.name, role: row.role })),
          },
        ];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/hub\/people$/,
      (request, [id]) => {
        // Whom the desk's Add a streamer offers: its organizers read it without showing in the room.
        const t = manager(request, found(id!));
        return [200, { people: candidates(t) }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/chat$/,
      async (request, [id]) => {
        const who = signedIn(request);
        const t = found(id!);
        const role = roleOf(who, t);
        if (role === "viewer" || !who.discord) fail(403, "only its organizers, streamers and players may chat");
        if (CLOSED.includes(t.state)) fail(409, `the event is ${t.state}`);
        const body = await readJson(request);
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text || [...text].length > MAX_CHAT || /[\r\n]/.test(text)) fail(400, `text is 1 to ${MAX_CHAT} characters on one line`);
        const at = clock();
        const key = `${t.id} ${who.discord}`;
        const recent = (posts.get(key) ?? []).filter((each) => at - each < WINDOW_MS);
        const last = recent.at(-1);
        const wait = last !== undefined && at - last < GAP_MS ? last + GAP_MS - at : recent.length >= PER_WINDOW ? recent[0]! + WINDOW_MS - at : 0;
        if (wait > 0) {
          const retry = Math.ceil(wait / 1000);
          throw new Failure(429, "too many messages", { error: "too many messages", retry_after: retry });
        }
        posts.set(key, [...recent, at]);
        const name = entrantOf(who, t)?.name ?? who.name ?? who.discord;
        return [201, store.chatAdd(t.id, who.discord, name, text, context.now())];
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/chat\/(\d{1,10})$/,
      (request, [id, n]) => {
        const t = manager(request, found(id!));
        if (!store.chatDelete(t.id, Number(n))) fail(404, `no message ${n}`);
        return [200, { n: Number(n) }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/watch$/,
      async (request, [id, setId]) => {
        // An organizer or streamer watches the set from the game: the bridge
        // lets their Ember ID into this match's room, and their helper asks to watch it.
        const t = found(id!);
        watcher(request, t);
        const set = t.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
        const match = set.ember_match ?? fail(409, "the set has no Ember match yet");
        const ember = await context.letWatch(request, match);
        return [200, { match_id: match, ember_id: ember }];
      },
    ],
    ...tableRoutes(context, { watcher, nameOf }),
  ];
}
