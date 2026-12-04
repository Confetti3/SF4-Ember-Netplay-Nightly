// The tournament hub the game shows everyone in an event: the events a
// player is in, one event's sets, streams, chat and who is there, the chat
// itself, the second stream's routes and watching sets from the game
// (docs/design/BRACKET_SITE.md, "Hub").
//
// Presence and the chat's rate limits live in memory: a restart forgets them.
import type { IncomingMessage } from "node:http";

import { status } from "./bracket.ts";
import { fail, Failure, readJson, type Json, type Route } from "./http.ts";
import type { Actor } from "./server.ts";
import type { Store } from "./store.ts";
import { allStreams, MAX_STREAMS, streamable, streamAt, streamerOf, streamOf, type Stream } from "./stream.ts";
import { applyStreamBody } from "./stream-routes.ts";
import type { Tournament } from "./tournament.ts";

export interface HubContext {
  store: Store;
  found: (id: string) => Tournament;
  view: (tournament: Tournament) => Json;
  signedIn: (request: IncomingMessage) => Actor;
  manager: (request: IncomingMessage, tournament: Tournament) => Tournament;
  manages: (who: Actor | undefined, managed: { organizers: string[] }) => boolean;
  now: () => string;
  change: (id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void) => Tournament;
  /** Lets the asker's Ember ID watch `match` on the bridge; their Ember ID. */
  letWatch: (request: IncomingMessage, match: string) => Promise<string>;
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
    if (manages(who, t)) return "organizer";
    if (streamerOf(who.discord, t) !== null) return "streamer";
    return entrantOf(who, t) ? "player" : "viewer";
  }
  /** Lets in an organizer, or one of the event's streamers; which stream they run. */
  function watcher(request: IncomingMessage, t: Tournament): { organizer: boolean; stream: number | null } {
    const who = signedIn(request);
    if (manages(who, t)) return { organizer: !!manager(request, t), stream: streamerOf(who.discord, t) };
    const n = streamerOf(who.discord, t);
    if (n === null) fail(403, "only its organizers and streamers may");
    return { organizer: false, stream: n };
  }
  /** Whom an organizer may make streamer: an entrant, an organizer, or someone in the hub. */
  function nameOf(t: Tournament, discord: string): string | undefined {
    const here = presence.get(t.id)?.get(discord)?.name;
    return t.entrants.find((each) => each.discord === discord)?.name ?? here ?? (t.organizers.includes(discord) ? discord : undefined);
  }
  const streamView = (n: number, stream: Stream) => ({
    n,
    set: stream.set,
    queue: stream.queue,
    on_deck: stream.set !== null ? (stream.queue[0] ?? null) : null,
    streamer: stream.streamer ? { discord: stream.streamer.discord, name: stream.streamer.name } : null,
    url: stream.url ?? null,
    casters: stream.casters,
  });
  /** The asker's undecided set, one under way first. */
  function mySet(who: Actor, t: Tournament) {
    const ember = entrantOf(who, t)?.ember_id;
    if (!ember) return { set: null, match_id: null };
    const rank = (set: ReturnType<typeof streamable>[number]) => (set.underway ? 0 : status(set) === "open" ? 1 : 2);
    const mine = streamable(t)
      .filter((set) => !set.winner && set.entries.includes(ember))
      .sort((a, b) => rank(a) - rank(b))[0];
    return { set: mine?.id ?? null, match_id: mine?.ember_match ?? null };
  }

  return [
    [
      "GET",
      /^\/hub$/,
      (request) => {
        const who = signedIn(request);
        const events = who.discord
          ? store
              .all()
              .filter((t) => OPEN.includes(t.state))
              .map((t) => {
                const role = t.organizers.includes(who.discord!) ? "organizer" : streamerOf(who.discord, t) !== null ? "streamer" : entrantOf(who, t) ? "player" : null;
                return role && { id: t.id, title: t.title, state: t.state, role };
              })
              .filter((each) => !!each)
          : [];
        return [200, { events }];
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
        const at = clock();
        const here = presence.get(t.id) ?? new Map();
        presence.set(t.id, here);
        if (who.discord) here.set(who.discord, { name: entrantOf(who, t)?.name ?? who.name ?? who.discord, role, at });
        for (const [discord, row] of here) if (at - row.at > PRESENT_MS) here.delete(discord);
        const streams = [streamView(0, streamOf(t)), ...allStreams(t).filter(({ n }) => n > 0).map(({ n, stream }) => streamView(n, stream))];
        return [
          200,
          {
            role,
            my_stream: streamerOf(who.discord, t) ?? (role === "organizer" ? 0 : null),
            me: mySet(who, t),
            tournament: context.view(t),
            streams,
            archive_event: t.title,
            chat: { items: store.chatSince(t.id, since), last: store.chatLast(t.id), removed: store.chatRemoved(t.id) },
            present: [...here].map(([discord, row]) => ({ discord, name: row.name, role: row.role })),
          },
        ];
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
      "PUT",
      /^\/tournaments\/([^/]+)\/streams\/(\d+)$/,
      async (request, [id, which]) => {
        const n = Number(which);
        if (n >= MAX_STREAMS) fail(404, `no stream ${which}; streams are 0 to ${MAX_STREAMS - 1}`);
        const who = signedIn(request);
        const organizer = manages(who, found(id!));
        const body = await readJson(request);
        if (!organizer && (streamerOf(who.discord, found(id!)) !== n || body.streamer !== undefined)) fail(403, "only its organizers, or this stream's streamer, may");
        const t = context.change(id!, organizer ? request : null, (t) => void applyStreamBody(t, n, body, !organizer, (discord) => nameOf(t, discord)));
        return [200, { n, ...streamAt(t, n)! }];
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
    [
      "POST",
      /^\/tournaments\/([^/]+)\/watch-next$/,
      async (request, [id]) => {
        // The set a game watching stream n watches once the one it watched has
        // ended, so it is never left in a finished set's room: the set on that
        // stream, the one on deck, then its queue, each with an Ember match
        // still to finish. None: the game goes back to the hub.
        const t = found(id!);
        const asker = watcher(request, t);
        const body = await readJson(request);
        const n = body.stream === undefined ? 0 : body.stream === 0 || body.stream === 1 ? body.stream : fail(400, "stream is 0 or 1");
        if (!asker.organizer && asker.stream !== n) fail(403, "a streamer follows their own stream");
        const after = typeof body.after === "string" ? body.after : null;
        const stream = streamAt(t, n);
        const sets = streamable(t);
        const deck = stream?.queue.filter((setId) => sets.some((set) => set.id === setId && set.on_deck)) ?? [];
        const order = stream ? [stream.set, ...deck, ...stream.queue] : [];
        const next = order
          .map((setId) => sets.find((set) => set.id === setId))
          .find((set) => set && set.ember_match && !set.winner && set.ember_match !== after);
        if (!next) return [200, { match_id: null, set: null }];
        await context.letWatch(request, next.ember_match!);
        return [200, { match_id: next.ember_match, set: next.id }];
      },
    ],
  ];
}
