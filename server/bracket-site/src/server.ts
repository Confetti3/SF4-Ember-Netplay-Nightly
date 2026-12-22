// The HTTP routes: who is asking, the tournaments' API for organizers and
// players, a public view, and the connector's contract (contract.ts).
import { qaPage } from "./qa/index.ts";
import { qaRoutes } from "./qa-routes.ts";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";

import { BridgeError, type BridgeClient } from "../../../sdk/typescript/src/index.ts";
import { Admin, describe, note } from "./admin.ts";
import { adminPage } from "./admin-page.ts";
import { Conflict, correct, Invalid, setLabel, status } from "./bracket.ts";
import { contractRoutes, record } from "./contract.ts";
import { deskPage } from "./desk.ts";
import { setFixRoutes } from "./set-fix.ts";
import { answerError } from "./error-page.ts";
import { DISCORD_ID, fail, readJson, send, SLUG, text, WEBHOOK, whole, type Json, type Route } from "./http.ts";
import { emblem, isKind } from "./emblems.ts";
import type { EmberSignIn } from "./ember.ts";
import { seasonState, standings } from "./league.ts";
import { seasonPage, seriesPage, teamPage } from "./league-page.ts";
import { formatOf, groupRuleOf, leagueRoutes, teamRule } from "./league-routes.ts";
import { teamRoutes } from "./team-routes.ts";
import { eventTeamRoutes } from "./event-team-routes.ts";
import { dashRoutes } from "./dash-routes.ts";
import { hubRoutes } from "./hub-routes.ts";
import { KEY } from "./overlay-follow.ts";
import { overlayRoutes } from "./overlay-routes.ts";
import { isPrivate, push, setCalled, stats } from "./live.ts";
import { OAuth } from "./oauth.ts";
import { DOCK_SETUP_HEADERS, isOverlayKind, OVERLAY_HEADERS, overlayOptions, overlayPage } from "./overlay-page.ts";
import { pairPage } from "./overlay-pair-page.ts";
import { readyFor } from "./both-ready.ts";
import { linkFor, type Viewer } from "./page-matches.ts";
import { letsGo, streamable, streamerOf } from "./stream.ts";
import { home, page, reportPage } from "./page.ts";
import { leave, playRoutes, type PlayContext } from "./play.ts";
import { setDiscordRoutes } from "./set-discord.ts";
import type { Nav } from "./style.ts";
import { manifest, setReplays, type Clip } from "./replays.ts";
import { accept, cast, close as closeVoteOf, due, nominate, open as openVote, shown as voteView, voidVote, type Category, type Nomination } from "./vote.ts";
import type { Store } from "./store.ts";
import { DEFAULT_RULE, isDouble, isGroup, table } from "./group.ts";
import { shownTie } from "./team.ts";
import { teamManageRoutes } from "./team-manage-routes.ts";
import { ACTIONS, actions, beforeLive, enter, makeTestPlayers, move, settle, tidy, type Action, type Entrant, type Tournament } from "./tournament.ts";

export { DISCORD_ID, WEBHOOK };
/** The reason logged for an admin's change made from the game, which has no field to give one. */
const FROM_THE_GAME = "from the game";
/** The most Discord IDs one bridge lookup takes. */
const LOOKUP_BATCH = 32;

/** Who is asking. */
export interface Actor {
  /** Their Discord user ID; none for the operator acting as no one. */
  discord: string | null;
  /** The site's operator: may do anything. */
  operator: boolean;
  /** May create tournaments and manage those they organize: only organizers the bridge lets sign in as one. */
  organizer: boolean;
  /** Their Discord name, when signed in through Discord. */
  name?: string;
  /** Named in the site's config as an admin: manages every tournament and the organizers (`admin.ts`). */
  admin?: boolean;
  /** Signed in from the game (an Ember token), which cannot send X-Admin-Reason: an admin's change then carries "from the game". */
  game?: boolean;
}

export interface Options {
  store: Store;
  /** The operator's token. With `X-Discord-User`, the operator acts as that user. */
  operatorToken: string;
  /** For the connector's configured tournaments. */
  connectorToken: string;
  /** For the Discord bot, which says in `X-Discord-User` who pressed its button. */
  botToken?: string;
  /** Other bearer tokens, for tests. */
  tokens?: (token: string) => Actor | undefined;
  /** Sign-in: the site's OAuth access tokens, browser sessions and their routes. */
  oauth?: OAuth;
  /** Sign-in from Ember with a proof, and the site's own organizers. */
  ember?: EmberSignIn;
  /** The admins and their desk. */
  admin?: Admin;
  /** The site's public origin: a browser's session writes only from its own pages. */
  origin?: string;
  /** The bridge's public origin, which serves a public event's replays. */
  bridgeOrigin?: string;
  fetch?: typeof fetch;
  /**
   * A bridge connection with `discord_lookup`, which finds each player's Ember
   * ID. Deciding or voiding a game also needs the organizer role, on the
   * connection the connector makes matches on.
   */
  bridge: Pick<BridgeClient, "lookupPlayers" | "getMatch" | "recordGame" | "voidGame" | "holdStart" | "grantWatch" | "cancelMatch">;
  now?: () => Date;
  /**
   * Staging only (`BRACKET_SITE_TEST_PLAYERS=1`): an entrant without an Ember
   * link still plays, as a test player whose sets the organizers report by hand.
   */
  testPlayers?: boolean;
  /** The bridge's ID (`EMBER_BRIDGE_ID`), which a set's match link names: without it the site shows no Join buttons. */
  bridgeId?: string;
  /**
   * The connector's bridge connection lets anyone with a match link watch
   * (`link_holders`), so the public page offers Watch to people who do not play.
   */
  watchLinks?: boolean;
}

/** The pages' font and emblem (the bridge desk's own files, assets/OFL.txt), read once. */
const ASSETS = new Map(
  ["inter-latin-400.woff2", "inter-latin-600.woff2", "ember-emblem.png"].map((name) => [name, readFileSync(new URL(`../assets/${name}`, import.meta.url))] as const),
);

export function bracketSite(options: Options): Server {
  const { store } = options;
  const now = () => (options.now?.() ?? new Date()).toISOString();
  const found = (id: string) => store.get(id) ?? fail(404, `no tournament ${id}`);
  const view = (tournament: Tournament, viewer?: Viewer) => viewOf(tournament, !!options.testPlayers, options.bridgeId, viewer);

  /** Who is asking; an organizer also when the site made them one (`ember.ts`). */
  function actor(request: IncomingMessage): Actor | undefined {
    const who = asking(request);
    if (who?.discord && who.name) options.admin?.seen(who.discord, who.name);
    if (who?.discord && options.admin?.isAdmin(who.discord)) return { ...who, organizer: true, admin: true };
    return who && !who.organizer && who.discord && options.ember?.isOrganizer(who.discord) ? { ...who, organizer: true } : who;
  }
  function asking(request: IncomingMessage): Actor | undefined {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    if (!token) {
      const session = options.oauth?.session(request);
      if (session && request.method !== "GET" && request.headers.origin !== options.origin) fail(403, "only from the site's own pages");
      return session;
    }
    const header = request.headers["x-discord-user"];
    const discord = typeof header === "string" && DISCORD_ID.test(header) ? header : null;
    if (same(token, options.operatorToken)) return { discord, operator: true, organizer: true };
    if (options.botToken && same(token, options.botToken)) return discord ? { discord, operator: false, organizer: false } : fail(400, "X-Discord-User is required");
    return options.tokens?.(token) ?? options.ember?.actor(token) ?? options.oauth?.actor(token);
  }
  const signedIn = (request: IncomingMessage) => actor(request) ?? fail(401, "wrong or missing token");
  /** The bot's notifier, whatever user it says it acts for. */
  const isBot = (request: IncomingMessage) => !!options.botToken && same(/^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "", options.botToken);
  const organizes = (who: Actor | undefined, managed: { organizers: string[] }) =>
    !!who && (who.operator || (who.organizer && who.discord !== null && managed.organizers.includes(who.discord)));
  const manages = (who: Actor | undefined, managed: { organizers: string[] }) => organizes(who, managed) || !!who?.admin;
  /** The tournament as the asker may see it: match links for their own sets, all of them for its staff, none signed out. */
  const seen = (request: IncomingMessage, t: Tournament) => {
    const who = (() => { try { return actor(request); } catch { return undefined; } })();
    const table = who && !manages(who, t) ? streamerOf(who.discord, t) : null;
    return view(t, who && { ember: (who.discord && t.entrants.find((each) => each.discord === who.discord)?.ember_id) || null, staff: manages(who, t) || table !== null, ...(table !== null ? { table } : {}) });
  };
  /** An admin's change to a tournament they do not organize, written to the admin log once it succeeds. */
  const adminActs = new WeakMap<IncomingMessage, { by: string; tournament: string; why: string }>();
  const manager = (request: IncomingMessage, tournament: Tournament) => {
    const who = signedIn(request);
    if (!manages(who, tournament)) fail(403, "only its organizers may");
    if (request.method !== "GET" && !organizes(who, tournament) && !adminActs.has(request)) {
      const header = request.headers["x-admin-reason"];
      let why = "";
      try {
        why = typeof header === "string" ? decodeURIComponent(header) : who.game ? FROM_THE_GAME : "";
      } catch {
        fail(400, "X-Admin-Reason is URI-encoded");
      }
      adminActs.set(request, { by: who.discord!, tournament: tournament.id, why: note(why, true) });
    }
    return tournament;
  };
  /** The Ember match a set an organizer runs is played as, and the bridge that decides its games. */
  const played = (request: IncomingMessage, id: string, setId: string) => {
    const set = manager(request, found(id)).sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
    return [set.ember_match ?? fail(409, "the set has no Ember match yet"), options.bridge] as const;
  };
  const player = (request: IncomingMessage) => signedIn(request).discord ?? fail(400, "who? (X-Discord-User)");
  const by = (request: IncomingMessage) => signedIn(request).discord ?? "operator";

  /** Lets the asking organizer's Ember ID watch `match` on the bridge; their Ember ID. */
  async function letWatch(request: IncomingMessage, match: string): Promise<string> {
    const discord = signedIn(request).discord ?? fail(400, "who? (X-Discord-User)");
    const ember = (await lookup([discord])).get(discord) ?? fail(409, "connect an Ember ID to watch a set");
    await options.bridge.grantWatch(match, ember).catch(bridgeFailure);
    return ember;
  }

  /** The Ember IDs connected to these Discord accounts, as many as the bridge finds; none when it fails. */
  async function lookup(discords: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (let i = 0; i < discords.length; i += LOOKUP_BATCH) {
      try {
        for (const player of await options.bridge.lookupPlayers(discords.slice(i, i + LOOKUP_BATCH))) found.set(player.discord_user_id, player.ember_id);
      } catch (error) {
        console.error(`the bridge's lookup failed: ${error instanceof Error ? error.message : error}`);
      }
    }
    return found;
  }

  /** Runs `change` on the tournament as it is now, saves it, and answers the 4xx its refusal means. */
  function change(id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void): Tournament {
    const tournament = found(id);
    if (request) manager(request, tournament);
    try {
      change(tournament);
      tidy(tournament, now());
    } catch (error) {
      if (error instanceof Conflict) fail(409, error.message);
      if (error instanceof Invalid) fail(422, error.message);
      throw error;
    }
    store.save(tournament);
    return tournament;
  }

  /**
   * Sends the bridge each set's stream hold that changed since it was last
   * sent (`BracketSet.hold_sent`), after every save. One run at a time per
   * tournament; a failure is logged and sent again after the next change.
   */
  const syncing = new Map<string, boolean>();
  async function syncHolds(id: string): Promise<void> {
    if (syncing.has(id)) return void syncing.set(id, true);
    syncing.set(id, false);
    try {
      const tournament = store.get(id);
      if (!tournament) return;
      const sent = new Map<string, string>();
      for (const set of streamable(tournament)) {
        if (!set.ember_match || set.winner) continue;
        const want = set.start_held ? `held:${set.release_at ?? ""}` : "free";
        if (want === (set.hold_sent ?? "free")) continue;
        const release = set.start_held && set.release_at ? Math.floor(Date.parse(set.release_at) / 1000) : undefined;
        try {
          await options.bridge.holdStart(set.ember_match, !!set.start_held, release);
          sent.set(set.id, want);
        } catch (error) {
          console.error(`the bridge did not take set ${set.id}'s stream hold: ${error instanceof Error ? error.message : error}`);
        }
      }
      const fresh = sent.size ? store.get(id) : undefined;
      if (fresh) {
        for (const set of streamable(fresh)) if (sent.has(set.id)) set.hold_sent = sent.get(set.id);
        store.save(fresh);
      }
    } finally {
      const again = syncing.get(id);
      syncing.delete(id);
      if (again) void syncHolds(id);
    }
  }
  store.saved = (tournament) => void syncHolds(tournament.id);

  const play: PlayContext = { found, change, manager, signedIn, by, view, bridge: options.bridge, now, isBot, testPlayers: !!options.testPlayers };

  const contract = contractRoutes(store, (request, tournament) => {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
    if (same(token, options.connectorToken)) return;
    // A desk event's connector comes with the organizer's own token.
    if (!tournament || !manages(actor(request), tournament)) fail(401, "wrong or missing token");
  }, now);

  const operator = (request: IncomingMessage) => {
    if (!signedIn(request).operator) fail(403, "only the operator may");
  };
  const leagues = { store, now, signedIn, manages, lookup };
  const routes: Route[] = [
    ...leagueRoutes(leagues),
    ...dashRoutes(leagues),
    ...qaRoutes({ store, signedIn, now }),
    ...hubRoutes({ store, found, view, signedIn, manager, manages, now, change, letWatch, bridge: options.bridge, bridgeFailure, seen }),
    ...teamManageRoutes(leagues),
    ...teamRoutes({ ...leagues, change }),
    ...eventTeamRoutes({ ...leagues, change }),
    ...overlayRoutes({ store, found, change, bridge: options.bridge, now, origin: options.origin, organizer: (request) => { const who = actor(request); return who?.organizer && who.discord ? who.discord : null; } }),
    ...(options.ember?.routes(signedIn, operator) ?? []),
    ...(options.admin?.routes(signedIn) ?? []),
    ...playRoutes(play),
    ...setDiscordRoutes(play),
    ...setFixRoutes({
      ...play,
      record: (tournament, setId, result) => record(store, tournament, setId, result, now()),
      // A reset set's live match ends; the connector plays the set again as a restart.
      endMatch: async (match, reason) => {
        const found = await options.bridge.getMatch(match).catch(bridgeFailure);
        const state = String(found.state ?? "");
        if (["completed", "cancelled", "expired", "failed"].includes(state)) return;
        await options.bridge.cancelMatch(match, String(found.revision), reason).catch(bridgeFailure);
      },
    }),
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/correction$/,
      async (request, [id, setId]) => {
        // A decided set's result changed by its organizers or an admin, with a reason the feed shows.
        const body = await readJson(request);
        const scores = body.scores as Record<string, number>;
        if (typeof body.winner !== "string" || typeof scores !== "object" || scores === null) fail(400, "a correction is { winner, scores: { <ember id>: <games> }, reason }");
        const why = note(body.reason, true);
        const tournament = change(id!, request, (tournament) => {
          if (tournament.state !== "live" && tournament.state !== "finished") throw new Conflict(`the tournament is ${tournament.state}`);
          const set = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
          if (tournament.state === "finished" && set.winner !== body.winner) throw new Conflict("it is finished: another winner would change its places and awards");
          const before = set.scores ? [...set.scores] : null;
          correct(tournament.sets, setId!, { winner: body.winner as string, scores, key: null }, tournament.rounds, isDouble(tournament));
          const at = now();
          const name = (entry: string | null) => tournament.entrants.find((entrant) => entrant.ember_id === entry)?.name ?? entry ?? "?";
          push(tournament, { at, kind: "set_done", set: set.id, text: `Corrected: ${name(set.winner)} wins ${set.scores!.join("-")}${before ? ` (was ${before.join("-")})` : ""}. ${why}` });
          settle(tournament, at);
        });
        // An admin's correction of someone else's tournament is its own log line, not a generic change.
        const acted = adminActs.get(request);
        adminActs.delete(request);
        if (acted) options.admin?.log(acted.by, "score.correct", setId!, id!, why);
        return [200, seen(request, tournament)];
      },
    ],
    [
      "POST",
      /^\/tournaments$/,
      async (request) => {
        const who = signedIn(request);
        if (!who.organizer) fail(403, "only organizers may create tournaments");
        const body = await readJson(request);
        const id = body.id === undefined ? `t${randomBytes(6).toString("hex")}` : text(body.id, SLUG, "id is 1 to 64 letters, digits, _ or -");
        const tournament: Tournament = {
          id,
          title: "",
          games_to_win: 2,
          check_in: false,
          cap: null,
          starts_at: null,
          season: null,
          organizers: who.discord ? [who.discord] : [],
          state: "draft",
          entrants: [],
          rounds: 0,
          sets: [],
          log: [],
        };
        settings(tournament, body, who.operator ? null : who.discord);
        if (!tournament.title) fail(400, "title is 1 to 100 characters");
        if (tournament.season && !store.leagueOf(tournament.season)) fail(400, `no season ${tournament.season}`);
        if (!store.add(tournament)) fail(409, `tournament ${id} exists`);
        return [201, seen(request, tournament)];
      },
    ],
    [
      "GET",
      /^\/tournaments$/,
      (request) => {
        const who = signedIn(request);
        // An admin's own only: every tournament is on the admin desk.
        const mine = store.all().filter((tournament) => organizes(who, tournament) && tournament.state !== "archived");
        return [200, { tournaments: mine.map((each) => seen(request, each)) }];
      },
    ],
    ["GET", /^\/tournaments\/([^/]+)$/, (request, [id]) => [200, seen(request, found(id!))]],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/feed$/,
      (request, [id], url) => {
        const after = Number(url.searchParams.get("after") ?? 0);
        // Private match messages are for the bot's notifier to send, not for anyone to read.
        const bot = isBot(request);
        const items = (found(id!).feed ?? []).filter((item) => item.n > after);
        return [200, { items: bot ? items : items.filter((item) => !isPrivate(item)).map(({ dm: _, ...item }) => item) }];
      },
    ],
    ["GET", /^\/tournaments\/([^/]+)\/stats$/, (_, [id]) => [200, stats(found(id!))]],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/standings$/,
      (_, [id]) => {
        // Swiss and round robin: each pool's table, and who had a bye in which round.
        const tournament = found(id!);
        if (!tournament.group) fail(404, "only a Swiss or round robin event has standings");
        return [200, { pools: tournament.group.pools.map((_, pool) => table(tournament, pool)), byes: tournament.group.byes, cut: tournament.group.cut }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/replays\/([^/]+)$/,
      async (_, [id, setId]) => {
        const bridge = options.bridgeOrigin ?? fail(404, "this site links no replays");
        const set = found(id!).sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
        let replays;
        try {
          replays = await setReplays(bridge, set, options.fetch);
        } catch {
          fail(502, "the bridge did not answer; try again");
        }
        return [200, replays ?? fail(404, "no public replays of this set")];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/clips$/,
      async (request, [id]) => {
        const body = await readJson(request);
        let clip: Clip | undefined;
        change(id!, request, (tournament) => {
          const set = tournament.sets.find((each) => each.id === body.set);
          if (!set?.ember_match) throw new Invalid("set is a set Ember played");
          const frame = (value: unknown) => typeof value === "string" && /^\d{1,12}$/.test(value);
          if (typeof body.crc !== "string" || !/^[0-9a-f]{8}$/.test(body.crc)) throw new Invalid("crc is a game's 8 hex digits");
          if (!frame(body.from_frame) || !frame(body.to_frame) || Number(body.to_frame) <= Number(body.from_frame)) throw new Invalid("from_frame and to_frame are frames, to after from");
          const title = text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters");
          const clips = (tournament.clips ??= []);
          clip = { id: `c${clips.length + 1}`, set: set.id, crc: body.crc, from_frame: body.from_frame as string, to_frame: body.to_frame as string, title };
          clips.push(clip);
        });
        return [201, clip!];
      },
    ],
    ["GET", /^\/tournaments\/([^/]+)\/clips$/, (_, [id]) => [200, { clips: found(id!).clips ?? [] }]],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/clips\/([^/]+)$/,
      (_, [id, clipId]) => {
        const tournament = found(id!);
        const clip = tournament.clips?.find((each) => each.id === clipId) ?? fail(404, `no clip ${clipId}`);
        return [200, manifest(options.bridgeOrigin ?? "", tournament, clip)];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/vote$/,
      async (request, [id]) => {
        const body = await readJson(request);
        const hours = body.hours === undefined ? 48 : whole(body.hours, 1, 336, "hours is 1 to 336");
        return [201, voteView(change(id!, request, (tournament) => openVote(tournament, new Date(now()), hours)).vote!, null)];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/vote$/,
      (request, [id]) => {
        const tournament = closeIfDue(id!);
        return [200, voteView(tournament.vote ?? fail(404, "no vote"), actor(request)?.discord ?? options.oauth?.session(request)?.discord ?? null)];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/vote\/nominations$/,
      async (request, [id]) => {
        const by = player(request);
        const organizer = manages(signedIn(request), found(id!));
        const body = await readJson(request);
        const title = text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters");
        const ref = body.ref === undefined || body.ref === null ? null : text(body.ref, /^[A-Za-z0-9_:-]{1,100}$/, "ref names a clip or a game");
        let made: Nomination | undefined;
        change(closeIfDue(id!).id, null, (tournament) => {
          made = nominate(tournament, { category: body.category as Category, player: String(body.player), title, ref, by }, organizer);
        });
        return [201, made!];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/vote\/nominations\/([^/]+)\/accept$/,
      (request, [id, nomination]) => [200, voteView(change(id!, request, (tournament) => accept(tournament, nomination!)).vote!, null)],
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/votes\/([^/]+)$/,
      async (request, [id, category]) => {
        const voter = player(request);
        const body = await readJson(request);
        change(closeIfDue(id!).id, null, (tournament) => cast(tournament, category as Category, voter, String(body.nomination), new Date(now())));
        return [204];
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/votes\/([^/]+)\/(\d{17,20})$/,
      (request, [id, category, voter]) => {
        change(id!, request, (tournament) => voidVote(tournament, category as Category, voter!));
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/vote\/close$/,
      (request, [id]) => {
        manager(request, found(id!));
        const tournament = closeVote(id!);
        return [200, voteView(tournament.vote ?? fail(404, "no vote"), null)];
      },
    ],
    ["GET", /^\/tournaments\/([^/]+)\/report$/, (_, [id]) => [200, found(id!).report ?? fail(404, "its report comes once it is finished")]],
    [
      "GET",
      /^\/live$/,
      (request) => {
        // The bot's notifier also gets each tournament's own channel.
        const bot = isBot(request);
        // Announced and still to come, live, or over within the hour, so a follower sees how it ended.
        const recent = (tournament: Tournament) => Date.parse(tournament.log.at(-1)?.at ?? "") > Date.parse(now()) - 3600_000;
        const shown = store.all().filter((tournament) => ["planned", "sign_ups", "check_in", "live"].includes(tournament.state) || (["finished", "cancelled"].includes(tournament.state) && recent(tournament)));
        // A league with news within the hour, such as a closed season's awards.
        const leagues = store.leagues().filter((league) => Date.parse(league.feed?.at(-1)?.at ?? "") > Date.parse(now()) - 3600_000);
        return [
          200,
          {
            tournaments: [
              ...shown.map((tournament) => ({
                id: tournament.id,
                title: tournament.title,
                state: tournament.state,
                last: tournament.feed?.at(-1)?.n ?? 0,
                ...(bot && tournament.discord_webhook ? { webhook: tournament.discord_webhook } : {}),
              })),
              ...leagues.map((league) => ({ id: `league:${league.id}`, title: league.title, state: "league", last: league.feed!.at(-1)!.n, feed: `/leagues/${league.id}/feed` })),
            ],
          },
        ];
      },
    ],
    [
      "PATCH",
      /^\/tournaments\/([^/]+)$/,
      async (request, [id]) => {
        const body = await readJson(request);
        const who = signedIn(request);
        return [200, seen(request, change(id!, request, (tournament) => {
          // Its Discord channel and Ready may change any time; the rest, rules text included, is fixed once it is live, so players play by what they signed up for.
          if (!beforeLive(tournament) && Object.keys(body).some((key) => key !== "discord_webhook" && key !== "ready_check")) throw new Conflict(`its settings and rules are fixed while ${tournament.state}`);
          settings(tournament, body, who.operator ? null : who.discord);
          if (tournament.season && !store.leagueOf(tournament.season)) throw new Invalid(`no season ${tournament.season}`);
        }))];
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)$/,
      (request, [id]) => {
        manager(request, found(id!));
        store.delete(id!);
        return [204];
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/state$/,
      async (request, [id]) => {
        const body = await readJson(request);
        const action = body.action as Action;
        if (!ACTIONS.includes(action)) fail(400, `action is one of ${ACTIONS.join(", ")}`);
        const seeding = body.seeding ?? "join";
        if (seeding !== "join" && seeding !== "random" && seeding !== "points") fail(400, 'seeding is "join", "random" or "points"');
        manager(request, found(id!));
        // Entrants still waiting for their Discord link are looked up once more, and dropped at the start if still not linked.
        // A test player from an earlier start who has linked since plays under their Ember ID.
        if (action === "start") {
          const linked = await lookup(found(id!).entrants.filter((entrant) => !entrant.ember_id || entrant.test).map((entrant) => entrant.discord));
          change(id!, null, (tournament) => {
            for (const entrant of tournament.entrants) {
              const ember = linked.get(entrant.discord);
              if (entrant.test && ember) {
                entrant.ember_id = ember;
                delete entrant.test;
              } else entrant.ember_id ??= ember ?? null;
            }
          });
        }
        return [200, seen(request, change(id!, request, (tournament) => {
          if (action === "start" && seeding === "random") shuffle(tournament.entrants);
          if (action === "start" && seeding === "points") byPoints(tournament);
          if (action === "start" && options.testPlayers) makeTestPlayers(tournament);
          move(tournament, action, by(request), now());
          const tested = action === "start" ? tournament.entrants.filter((entrant) => entrant.test).map((entrant) => entrant.name) : [];
          if (tested.length) push(tournament, { at: now(), kind: "state", text: `Playing as test players, their sets reported by hand: ${tested.join(", ")}.` });
        }))];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/entrants$/,
      async (request, [id]) => {
        const who = signedIn(request);
        const body = await readJson(request);
        const discord = body.discord === undefined ? player(request) : text(body.discord, DISCORD_ID, "discord is a Discord user ID");
        const name = body.name !== undefined ? text(body.name, /^.{1,64}$/u, "name is 1 to 64 characters") : discord === who.discord ? (who.name ?? discord) : discord;
        const forSomeoneElse = discord !== who.discord;
        if (forSomeoneElse) manager(request, found(id!));
        const organizer = manages(who, found(id!));
        // Refused before the bridge is asked, and asked again after, as it may have changed meanwhile.
        const entrant: Entrant = { discord, name, ember_id: null, checked_in: false };
        enterOrFail(found(id!), entrant, organizer);
        entrant.ember_id = (await lookup([discord])).get(discord) ?? null;
        // A sign-up from Discord's button needs the Ember link the matches open with: nothing is changed without it.
        if (body.require_ember === true && !entrant.ember_id) fail(412, "link your Ember ID first");
        change(id!, null, (tournament) => enter(tournament, entrant, organizer));
        return [201, entrant];
      },
    ],
    [
      "DELETE",
      /^\/tournaments\/([^/]+)\/entrants\/([^/]+)$/,
      (request, [id, discord]) => {
        if (discord !== signedIn(request).discord) manager(request, found(id!));
        // Once it is live, leaving is withdrawing: the sets left to them are walkovers.
        if (found(id!).state === "live") {
          leave(play, request, id!, discord!);
          return [204];
        }
        change(id!, null, (tournament) => {
          if (!beforeLive(tournament)) throw new Conflict(`entrants are fixed while ${tournament.state}`);
          const before = tournament.entrants.length;
          tournament.entrants = tournament.entrants.filter((each) => each.discord !== discord);
          if (tournament.entrants.length === before) throw new Invalid(`${discord} has not signed up`);
        });
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/result$/,
      async (request, [id, setId]) => {
        const tournament = manager(request, found(id!));
        const body = await readJson(request);
        const scores = body.scores as Record<string, number>;
        if (typeof body.winner !== "string" || typeof scores !== "object" || scores === null) fail(400, "a result is { winner, scores: { <ember id>: <games> } }");
        record(store, tournament, setId!, { winner: body.winner, scores, key: null }, now());
        return [200, seen(request, found(id!))];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/(hold|call)$/,
      async (request, [id, setId, what]) => {
        const body = await readJson(request);
        // A table's own streamer lets go the hold of the set current or on deck on their table (the game's Go now); nothing else here is theirs.
        const own = what === "hold" && body.held === false && !manages(signedIn(request), found(id!)) && letsGo(signedIn(request).discord, found(id!), setId!);
        const before = (own ? found(id!) : manager(request, found(id!))).sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
        // A set under way has its Ember match: its next game is held on the
        // bridge, and the players' ready check waits. Holding the set itself
        // would read as pending to the connector, which ends a changed match.
        // Letting go is also the desk's Go for a set held on deck.
        if (what === "hold" && ((before.underway && before.ember_match) || before.start_held) && status(before) === "open") {
          if (typeof body.held !== "boolean") fail(400, "held is true or false");
          if (before.ember_match) {
            await options.bridge.holdStart(before.ember_match, body.held).catch(bridgeFailure);
          }
          const tournament = change(id!, own ? null : request, (tournament) => {
            const set = tournament.sets.find((each) => each.id === setId)!;
            delete set.release_at;
            delete set.stream_hold;
            if (body.held) set.start_held = true;
            else delete set.start_held;
            if (set.ember_match) set.hold_sent = body.held ? "held:" : "free";
          });
          return [200, seen(request, tournament)];
        }
        const tournament = change(id!, request, (tournament) => {
          const set = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
          if (status(set) !== "open") fail(409, "only a set waiting to be played");
          if (what === "call") return setCalled(tournament, set, now());
          if (typeof body.held !== "boolean") fail(400, "held is true or false");
          // Before its match exists the set waits here; once under way its games are held on the bridge.
          if (body.held && set.underway) fail(409, "the set is already being played");
          set.held = body.held;
        });
        return [200, seen(request, tournament)];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/games$/,
      async (request, [id, setId]) => {
        const [match, bridge] = played(request, id!, setId!);
        const found = await bridge.getMatch(match).catch(bridgeFailure);
        const games = (found.attempts as Json[] | undefined) ?? [];
        return [200, { revision: found.revision ?? null, games: games.map(({ attempt_id, seq, outcome, state }: Json) => ({ attempt_id, seq, outcome, state })) }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/adjudications$/,
      async (request, [id, setId]) => {
        // The bridge's own body (kind, winner_slot or draw, attempt_id, reason, expected_revision): it checks the rest.
        const body = await readJson(request);
        const [match, bridge] = played(request, id!, setId!);
        const revision = text(body.expected_revision, /^\d{1,20}$/, "expected_revision is the match's revision");
        const reason = text(body.reason, /^.+$/su, "reason is 1 to 512 bytes");
        if (Buffer.byteLength(reason) > 512) fail(400, "reason is 1 to 512 bytes");
        const attempt = body.attempt_id === undefined ? undefined : text(body.attempt_id, SLUG, "attempt_id is a game's ID");
        const header = request.headers["idempotency-key"];
        const key = typeof header === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(header) ? header : randomUUID();
        const answer =
          body.kind === "void_game"
            ? bridge.voidGame(match, attempt ?? fail(400, "attempt_id is the game to void"), revision, reason, key)
            : body.kind === "game_result" && (body.draw === true || body.winner_slot === 0 || body.winner_slot === 1)
              ? bridge.recordGame(match, { ...(body.draw === true ? { draw: true as const } : { winnerSlot: body.winner_slot as 0 | 1 }), ...(attempt ? { attemptId: attempt } : {}) }, revision, reason, key)
              : fail(400, "kind is game_result (winner_slot 0 or 1, or draw: true) or void_game");
        return [200, (await answer.catch(bridgeFailure)) as Json];
      },
    ],
    ["GET", /^\/awards$/, (_, __, url) => [200, { awards: store.awardsAfter(Number(url.searchParams.get("after") ?? 0) || 0) }]],
    [
      "GET",
      /^\/players\/(\d{17,20})$/,
      (_, [discord]) => {
        const awards = store.awardsOf(discord!);
        const entered = store.all().flatMap((tournament) => tournament.entrants.filter((entrant) => entrant.discord === discord));
        if (!awards.length && !entered.length) fail(404, "no such player here");
        const shown = awards.map((award) => ({ ...award, emblem: `/emblems/${award.kind}.svg` }));
        return [200, { discord, name: entered.at(-1)?.name ?? awards.at(-1)!.name, ember_id: entered.findLast((each) => each.ember_id)?.ember_id ?? null, awards: shown }];
      },
    ],
    ...contract,
    ...(options.oauth?.routes() ?? []),
  ];

  /**
   * Seeds by the season's standings at the start: the most points first,
   * those without any after them in join order.
   */
  function byPoints(tournament: Tournament): void {
    const league = tournament.season ? store.leagueOf(tournament.season) : undefined;
    const season = league?.seasons.find((each) => each.id === tournament.season) ?? fail(409, "points seeding needs the tournament's season");
    const order = standings(season, store.all()).map((row) => row.discord);
    const rank = (discord: string) => (order.includes(discord) ? order.indexOf(discord) : order.length);
    // A stable sort keeps join order among those ranked the same.
    tournament.entrants.sort((a, b) => rank(a.discord) - rank(b.discord));
  }

  /** Closes the vote once its time is up; the tournament as it is now. */
  function closeIfDue(id: string): Tournament {
    return due(found(id), new Date(now())) ? closeVote(id) : found(id);
  }

  /** Closes the vote: its results into the report, its winners' awards, each announced. */
  function closeVote(id: string): Tournament {
    return change(id, null, (tournament) => {
      const at = now();
      const awards = store.addAwards(closeVoteOf(tournament, new Date(at)));
      if (tournament.report && tournament.vote?.results) tournament.report.votes = tournament.vote.results;
      for (const award of awards) push(tournament, { at, kind: "award", text: `${award.name}: ${award.title} of ${award.of} (${award.detail}).` });
    });
  }

  /** The top bar's sign-in for a page. */
  function nav(request: IncomingMessage, here: string): Nav {
    const viewer = options.oauth?.session(request);
    return { name: viewer ? (viewer.name ?? viewer.discord) : null, signIn: !!options.oauth, here, admin: !!viewer?.discord && !!options.admin?.isAdmin(viewer.discord) };
  }

  /** A series' page (`/s/{id}`), a season's (`/l/{league}/{season}`) or a team's (`/team/{id}`); undefined for any other path. */
  function leaguePage(path: string, nav: Nav, viewer: () => string | null): string | undefined {
    const [, kind, one, two] = /^\/(s|l|team)\/([^/]+)(?:\/([^/]+))?$/.exec(path) ?? [];
    if (!kind || (kind === "l") !== (two !== undefined)) return undefined;
    const id = decodeURIComponent(one!);
    if (kind === "s") {
      const series = store.series(id) ?? fail(404, `no series ${id}`);
      const events = series.made.map((each) => store.get(each)).filter((each) => !!each);
      const league = series.league ? store.league(series.league) : undefined;
      const seasonId = series.season ?? events.findLast((each) => each.season)?.season;
      const season = league?.seasons.find((each) => each.id === seasonId);
      return seriesPage(series, events, league && season ? { league, season } : null, nav);
    }
    if (kind === "l") {
      const league = store.league(id) ?? fail(404, `no league ${id}`);
      const seasonId = decodeURIComponent(two!);
      const season = league.seasons.find((each) => each.id === seasonId) ?? fail(404, `no season ${seasonId}`);
      const awards = store.awardsOfSeason(season.id);
      return seasonPage(league, season, seasonState(season, now()), standings(season, store.all()), awards, nav);
    }
    const team = store.team(id) ?? fail(404, `no team ${id}`);
    return teamPage(team, store.all().filter((each) => each.teams?.some((entered) => entered.id === team.id)), nav, viewer());
  }

  function enterOrFail(tournament: Tournament, entrant: Entrant, organizer: boolean): void {
    try {
      enter(structuredClone(tournament), entrant, organizer);
    } catch (error) {
      if (error instanceof Conflict) fail(409, error.message);
      throw error;
    }
  }

  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    try {
      const asset = /^\/assets\/([a-z0-9-]+\.(?:woff2|png))$/.exec(url.pathname);
      if (asset && request.method === "GET" && ASSETS.has(asset[1]!)) {
        const type = asset[1]!.endsWith(".png") ? "image/png" : "font/woff2";
        response.writeHead(200, { "content-type": type, "cache-control": "public, max-age=604800" }).end(ASSETS.get(asset[1]!));
        return;
      }
      if (url.pathname === "/" && request.method === "GET") {
        const viewer = options.oauth?.session(request);
        const shown = home(store.all(), viewer ? (viewer.name ?? viewer.discord) : null, !!options.oauth, !!viewer?.discord && !!options.admin?.isAdmin(viewer.discord));
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      if (url.pathname === "/desk" && request.method === "GET" && options.oauth) {
        const who = actor(request);
        const shown = deskPage(who ? { name: who.name ?? who.discord ?? "", organizer: who.organizer, admin: !!who.admin, discord: who.discord } : null);
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      const guide = request.method === "GET" ? qaPage(url.pathname, nav(request, url.pathname), options.origin) : undefined;
      if (guide) {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(guide);
        return;
      }
      if (url.pathname === "/admin" && request.method === "GET" && options.oauth && options.admin) {
        const who = actor(request);
        const shown = adminPage(who ? { name: who.name ?? who.discord ?? "", admin: !!who.admin } : null);
        response.writeHead(who && !who.admin ? 403 : 200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      const badge = /^\/emblems\/([a-z0-9_]+)\.svg$/.exec(url.pathname);
      if (badge && request.method === "GET") {
        const kind = isKind(badge[1]!) ? badge[1] : fail(404, "no such emblem");
        response.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" }).end(emblem(kind));
        return;
      }
      const shown = leaguePage(url.pathname, nav(request, url.pathname), () => {
        // Only a team's pages ask who is looking, and only a GET: any other request answers for itself.
        try {
          return request.method === "GET" ? (actor(request)?.discord ?? null) : null;
        } catch {
          return null;
        }
      });
      if (shown && request.method === "GET") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      // An OBS browser source that follows an organizer (overlay-follow.ts): their key, then the kind.
      const follow = /^\/overlay\/o\/([^/]+)\/([a-z]+)$/.exec(url.pathname);
      if (follow && request.method === "GET") {
        const [key, kind] = [decodeURIComponent(follow[1]!), follow[2]!];
        if (!isOverlayKind(kind) || !KEY.test(key) || !store.overlayOwner(key)) fail(404, "no such overlay");
        response.writeHead(200, kind === "dock" ? DOCK_SETUP_HEADERS : OVERLAY_HEADERS).end(overlayPage({ follow: key }, overlayOptions(kind, url.searchParams)));
        return;
      }
      // The dock with no key yet: it pairs this OBS with a code (overlay-pair-page.ts).
      if (url.pathname === "/overlay/dock" && request.method === "GET") {
        response.writeHead(200, DOCK_SETUP_HEADERS).end(pairPage(overlayOptions("dock", url.searchParams)));
        return;
      }
      // An OBS browser source: public, as the bracket page is (overlay-page.ts).
      const overlay = /^\/overlay\/([^/]+)\/([a-z]+)$/.exec(url.pathname);
      if (overlay && request.method === "GET") {
        const kind = overlay[2]!;
        if (!isOverlayKind(kind)) fail(404, "no such overlay");
        const tournament = found(decodeURIComponent(overlay[1]!));
        response.writeHead(200, OVERLAY_HEADERS).end(overlayPage(tournament.id, overlayOptions(kind, url.searchParams)));
        return;
      }
      const reported = /^\/t\/([^/]+)\/report$/.exec(url.pathname);
      if (reported && request.method === "GET") {
        const tournament = found(decodeURIComponent(reported[1]!));
        const shown = reportPage(tournament.report ?? fail(404, "its report comes once it is finished"), tournament.id, nav(request, url.pathname));
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      // The page, also at /t/<id>, the short link the desk shows.
      const html = /^\/(?:t\/([^/]+)|tournaments\/([^/]+)\/bracket)$/.exec(url.pathname);
      if (html && request.method === "GET") {
        const viewer = options.oauth?.session(request);
        const admin = !!viewer?.discord && !!options.admin?.isAdmin(viewer.discord);
        const shown = page(found(decodeURIComponent(html[1] ?? html[2]!)), viewer?.discord ?? null, !!options.oauth, viewer ? (viewer.name ?? viewer.discord) : null, admin, !!options.testPlayers, { ...(options.bridgeId ? { bridgeId: options.bridgeId } : {}), watch: !!options.watchLinks });
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
        return;
      }
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(url.pathname);
        if (!match || request.method !== method) continue;
        const [code, body, headers] = await handler(request, match.slice(1).map(decodeURIComponent), url);
        const acted = adminActs.get(request);
        if (acted && code < 300) options.admin?.log(acted.by, "tournament.change", describe(request.method!, url.pathname), acted.tournament, acted.why);
        send(response, code, body, headers);
        return;
      }
      fail(404, "not found");
    } catch (error) {
      answerError(request, response, error, () => nav(request, url.pathname));
    }
  });
}

function same(given: string, token: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(token));
}

/** Reads the settings an organizer may change into `tournament`. `self`: the organizer making the change; null for the operator. */
function settings(tournament: Tournament, body: Json, self: string | null): void {
  if (body.title !== undefined) tournament.title = text(body.title, /^.{1,100}$/u, "title is 1 to 100 characters");
  if (body.games_to_win !== undefined) tournament.games_to_win = whole(body.games_to_win, 1, 10, "games_to_win is 1 to 10");
  if (body.check_in !== undefined) {
    if (typeof body.check_in !== "boolean") fail(400, "check_in is true or false");
    tournament.check_in = body.check_in;
  }
  if (body.ready_check !== undefined) {
    if (typeof body.ready_check !== "boolean") fail(400, "ready_check is true or false");
    tournament.ready_check = body.ready_check;
  }
  if (body.format !== undefined) tournament.format = formatOf(body.format);
  // A new Swiss or round robin event gets the new event's rule, so its cut is double elimination.
  if (isGroup(tournament) && !tournament.group_rule) tournament.group_rule = { ...DEFAULT_RULE };
  if (body.group_rule !== undefined) tournament.group_rule = groupRuleOf(body.group_rule, tournament.group_rule);
  if (body.cap !== undefined) tournament.cap = body.cap === null ? null : whole(body.cap, 2, 1024, "cap is 2 to 1024, or null");
  if (body.starts_at !== undefined) {
    if (body.starts_at !== null && (typeof body.starts_at !== "string" || Number.isNaN(Date.parse(body.starts_at)))) fail(400, "starts_at is a date and time, or null");
    tournament.starts_at = body.starts_at === null ? null : new Date(body.starts_at as string).toISOString();
  }
  if (body.discord_webhook !== undefined) {
    if (body.discord_webhook !== null && (typeof body.discord_webhook !== "string" || !WEBHOOK.test(body.discord_webhook))) {
      fail(400, "discord_webhook is a Discord channel webhook (https://discord.com/api/webhooks/...), or null");
    }
    tournament.discord_webhook = body.discord_webhook as string | null;
  }
  if (body.description !== undefined) {
    if (body.description !== null && (typeof body.description !== "string" || [...body.description].length > 4000)) fail(400, "description is up to 4000 characters, or null");
    tournament.description = (body.description as string | null)?.trim() || null;
  }
  if (body.tier !== undefined) {
    if (body.tier === null) delete tournament.tier;
    else tournament.tier = text(body.tier, SLUG, "tier is a tier's name");
  }
  if (body.team !== undefined) {
    // Singles or teams is fixed once anyone has entered.
    if (tournament.entrants.length) fail(409, "players have entered: singles or teams is fixed");
    if (body.team === null) {
      delete tournament.team;
      delete tournament.teams;
    } else {
      tournament.team = teamRule(body.team);
      tournament.teams ??= [];
    }
  }
  if (tournament.team && isGroup(tournament)) fail(400, "a team event is single or double elimination");
  if (body.season !== undefined) tournament.season = body.season === null ? null : text(body.season, SLUG, "season is 1 to 64 letters, digits, _ or -");
  if (body.organizers !== undefined) {
    const organizers = body.organizers;
    if (!Array.isArray(organizers) || !organizers.length || !organizers.every((each) => typeof each === "string" && DISCORD_ID.test(each))) {
      fail(400, "organizers is a list of Discord user IDs");
    }
    // An organizer may add co-organizers but not leave their own tournament without one.
    if (self !== null && !organizers.includes(self)) fail(400, "organizers must still name you");
    tournament.organizers = [...new Set(organizers as string[])];
  }
}

function shuffle<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}

/** The tournament as anyone may see it, with the actions its state allows; `test_players` when unlinked players join as test players. */
function viewOf(tournament: Tournament, testPlayers: boolean, bridgeId?: string, viewer?: Viewer): Json {
  // The feed, report, clips and vote have routes of their own; a vote's ballots are never shown.
  const { feed: _, report: __, clips: ___, vote: ____, discord_webhook: webhook, discord_problem: _____, ties, ...shown } = tournament;
  return {
    ...shown,
    // A tie's orders stay hidden until both are in; a leg's private message results, like a set's, are for the desk.
    ...(ties ? { ties: ties.map((tie) => shownTie({ ...tie, legs: tie.legs.map((leg) => readyFor(tournament, leg, viewer)).map(({ dms: _, ready: __, ...leg }) => leg) })) } : {}),
    discord: !!webhook,
    ...(testPlayers ? { test_players: true } : {}),
    actions: actions(tournament),
    // A set being played through Ember carries its match link, as the players' Discord message does: for its own players and the staff only.
    sets: tournament.sets.map((played) => {
      const { key: _, dms: __, ready: ___, ...set } = readyFor(tournament, played, viewer);
      const url = linkFor(played, viewer, bridgeId);
      return { ...set, status: status(set), round_label: setLabel(set, tournament.rounds, isDouble(tournament)), ...(url ? { play_url: url } : {}) };
    }),
  };
}

/** The bridge's refusal, passed on as it is. */
function bridgeFailure(error: unknown): never {
  if (error instanceof BridgeError) fail(error.status >= 500 ? 502 : error.status, error.message);
  throw error;
}
