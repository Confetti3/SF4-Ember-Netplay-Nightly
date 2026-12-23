// Running a live tournament from the desk: what needs its organizers now, a
// set given away unplayed, a player out, check-in by an organizer and the
// seed order. The tournament rules are in tournament.ts and bracket.ts.
import type { IncomingMessage } from "node:http";

import type { BridgeClient } from "../../../sdk/typescript/src/index.ts";
import { DM_STATES, setLabel, status, walkover, type BracketSet, type DmState } from "./bracket.ts";
import { isDouble } from "./group.ts";
import { fail, readJson, text, type Json, type Route } from "./http.ts";
import { withoutTeam } from "./event-teams.ts";
import { playedSets } from "./league.ts";
import { setForfeited } from "./live.ts";
import { beforeLive, checkIn, reorder, tidy, withdraw, type Entrant, type Tournament } from "./tournament.ts";

/** A set nobody has started this long after both players were known needs its organizers: a no-show, most likely. */
export const WAITING_MINUTES = 10;
/** How long the desk shows that a player forfeited a set or left the event on the site. */
export const GAVE_UP_MINUTES = 30;

export interface PlayContext {
  found: (id: string) => Tournament;
  /** The tournament changed and saved, refused unless the request may manage it (null: no check). */
  change: (id: string, request: IncomingMessage | null, change: (tournament: Tournament) => void) => Tournament;
  manager: (request: IncomingMessage, tournament: Tournament) => Tournament;
  signedIn: (request: IncomingMessage) => { discord: string | null };
  by: (request: IncomingMessage) => string;
  view: (tournament: Tournament) => Json;
  bridge: Pick<BridgeClient, "getMatch">;
  now: () => string;
  /** The bot's notifier, which reports how a set's private match messages went. */
  isBot: (request: IncomingMessage) => boolean;
  /** Unlinked players join as test players at the start (staging). */
  testPlayers?: boolean;
}

/** A reason an organizer gives, which the feed shows: up to 300 characters, or none. */
const reasonOf = (value: unknown) => (value === undefined || value === "" ? undefined : text(value, /^[^\n]{1,300}$/u, "reason is 1 to 300 characters on one line"));

export function playRoutes(ctx: PlayContext): Route[] {
  const { change, by, now } = ctx;
  return [
    [
      "GET",
      /^\/tournaments\/([^/]+)\/attention$/,
      async (request, [id]) => {
        // What the organizers should look at now, most urgent first.
        const tournament = ctx.manager(request, ctx.found(id!));
        const name = (entry: string | null) => tournament.entrants.find((each) => each.ember_id === entry)?.name ?? "?";
        const item = (set: BracketSet, reason: string, since: string | null) => ({
          set: set.id,
          round_label: setLabel(set, tournament.rounds, isDouble(tournament)),
          players: [name(set.entries[0]), name(set.entries[1])],
          reason,
          since,
        });
        const open = tournament.state === "live" ? tournament.sets.filter((set) => status(set) === "open") : [];
        // A game the players' clients disagreed on, or that a disconnect cut short, waits in the bridge for a decision.
        const review = await Promise.all(
          open
            .filter((set) => set.ember_match)
            .map(async (set) => {
              const match = await ctx.bridge.getMatch(set.ember_match!).catch(() => null);
              const attempts = ((match?.attempts as Json[] | undefined) ?? []).filter((attempt) => attempt.state === "review");
              return attempts.length ? item(set, "review", null) : null;
            }),
        );
        const late = Date.parse(now()) - WAITING_MINUTES * 60_000;
        const waiting = open.filter((set) => !set.underway && !set.held && !set.start_held && set.open_since && Date.parse(set.open_since) < late).map((set) => item(set, "waiting", set.open_since!));
        const held = open.filter((set) => set.held).map((set) => item(set, "held", set.open_since ?? null));
        // A player the bot could not message about their match: no shared server, messages closed, or too late.
        const notReached = (tournament.state === "live" ? playedSets(tournament) : []).flatMap((set) => {
          const missed = status(set) === "open" && set.dms && set.dms.ember_match === set.ember_match ? set.dms.players.filter((each) => each.state === "refused" || each.state === "stale") : [];
          const names = missed.map((each) => tournament.entrants.find((entrant) => entrant.discord === each.discord)?.name ?? "?");
          // A team event's leg: the call and no-show buttons act on the bracket's sets, not on legs.
          return names.length ? [{ ...item(set, "not_reached", null), not_reached: names, ...(tournament.team ? { leg: true } : {}) }] : [];
        });
        const unlinked = beforeLive(tournament) ? tournament.entrants.filter((each) => !each.ember_id).map((each) => each.name) : [];
        const absent = tournament.state === "check_in" ? tournament.entrants.filter((each) => !each.checked_in).map((each) => each.name) : [];
        // A team event: signed-up players in no team are left out at the start.
        const alone = beforeLive(tournament) ? withoutTeam(tournament).map((each) => each.name) : [];
        // The game's desk draws each set being played with how its players' messages went and who pressed Ready, in entries order.
        const discordOf = (entry: string | null) => tournament.entrants.find((each) => each.ember_id === entry)?.discord;
        const messages = open
          .filter((set) => set.ember_match)
          .map((set) => {
            const dms = set.dms && set.dms.ember_match === set.ember_match ? set.dms.players : [];
            const ready = set.ready && set.ready.ember_match === set.ember_match ? set.ready.players : [];
            const each = (entry: string | null) => {
              const discord = discordOf(entry);
              return { dm: dms.find((one) => one.discord === discord)?.state ?? null, ready: !!discord && ready.includes(discord) };
            };
            return { set: set.id, players: [each(set.entries[0]), each(set.entries[1])] };
          });
        // The sets decided last, newest first, for the desk's Done recently.
        const done = (tournament.feed ?? [])
          .filter((item) => item.kind === "set_done" && item.set)
          .slice(-3)
          .reverse()
          .map((item) => ({ set: item.set!, at: item.at }));
        // What players of the sets still open reported, newest first: each player's last word on a set, until it is handled.
        const problems = (tournament.state === "live" ? (tournament.feed ?? []).filter((item) => item.alert && !item.alert.handled) : [])
          .reverse()
          .filter(({ alert }, at, all) => all.findIndex((other) => other.alert!.set === alert!.set && other.alert!.from === alert!.from) === at)
          .filter(({ alert }) => playedSets(tournament).some((set) => set.id === alert!.set && status(set) === "open"))
          .map(({ at, alert }) => ({ id: alert!.id, set: alert!.set, round_label: alert!.round_label, players: alert!.players, from: alert!.from, text: alert!.text, since: at }));
        // What players gave up on the site lately: nothing to decide, but its organizers should know.
        const since = Date.parse(now()) - GAVE_UP_MINUTES * 60_000;
        const recent = (at: string | undefined) => tournament.state === "live" && !!at && Date.parse(at) >= since;
        const gaveUp = [
          ...tournament.sets.filter((set) => set.forfeit === "conceded" && recent(set.forfeited_at)).map((set) => ({ ...item(set, "conceded", null), since: set.forfeited_at!, name: name(set.entries.find((entry) => entry !== set.winner) ?? null) })),
          ...tournament.entrants.filter((each) => each.out?.why === "withdrew" && each.out.by === each.discord && recent(each.out.at)).map((each) => ({ name: each.name, reason: "left", since: each.out!.at })),
        ].sort((a, b) => b.since.localeCompare(a.since));
        return [200, { sets: [...review.filter((each) => each !== null), ...waiting, ...held, ...notReached], problems, gave_up: gaveUp, ...(tournament.discord_problem ? { discord_problem: tournament.discord_problem } : {}), unlinked, ...(ctx.testPlayers ? { test_players: true } : {}), not_checked_in: absent, no_team: alone, waiting_minutes: WAITING_MINUTES, messages, done }];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/problems\/([^/]+)\/handled$/,
      (request, [id, problem]) => {
        change(id!, request, (tournament) => {
          const feed = tournament.feed ?? [];
          const last = feed.findLastIndex((item) => item.alert?.id === problem);
          const { set, from } = feed[last]?.alert ?? fail(404, "no such problem report");
          // What the player wrote before it about the set is answered too; what came after it is not.
          for (const { alert } of feed.slice(0, last + 1)) if (alert && alert.set === set && alert.from === from) alert.handled = true;
        });
        return [204];
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/discord-problem$/,
      async (request, [id]) => {
        // The bot's notifier: why it cannot post the event's panels in its Discord channel, or null once it can.
        if (!ctx.isBot(request)) fail(401, "only the bot's notifier");
        const body = await readJson(request);
        const problem = body.problem;
        if (problem !== null && (typeof problem !== "string" || problem.length < 1 || problem.length > 200)) fail(400, "problem is 1 to 200 characters, or null");
        change(id!, null, (tournament) => {
          if (problem) tournament.discord_problem = problem;
          else delete tournament.discord_problem;
        });
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/dms$/,
      async (request, [id, setId]) => {
        // The bot's notifier: how each player's private message about the set's match went. Only its latest match is kept.
        if (!ctx.isBot(request)) fail(401, "only the bot's notifier");
        const body = await readJson(request);
        const players = Array.isArray(body.players) ? (body.players as Json[]) : fail(400, "players is a list");
        if (typeof body.ember_match !== "string" || !players.every((each) => typeof each.discord === "string" && DM_STATES.includes(each.state as DmState))) fail(400, "a report is { ember_match, players: [{ discord, state }] }");
        change(id!, null, (tournament) => {
          const set = playedSets(tournament).find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
          // A report on an older attempt's match is passed over.
          const match = body.ember_match as string;
          if (match !== set.ember_match) return;
          const kept = set.dms && set.dms.ember_match === match ? set.dms.players.filter((each) => !players.some((other) => other.discord === each.discord)) : [];
          set.dms = { ember_match: match, players: [...kept, ...players.map((each) => ({ discord: each.discord as string, state: each.state as DmState }))] };
        });
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/forfeit$/,
      async (request, [id, setId]) => {
        // An open set given to `winner`: the other did not show (this set only), or is disqualified from the tournament.
        const body = await readJson(request);
        if (body.why !== "no_show" && body.why !== "dq") fail(400, 'why is "no_show" or "dq"');
        if (typeof body.winner !== "string") fail(400, "winner is the Ember ID that goes on");
        const reason = reasonOf(body.reason);
        const tournament = change(id!, request, (tournament) => {
          if (tournament.state !== "live") fail(409, `the tournament is ${tournament.state}`);
          const set = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
          if (status(set) !== "open") fail(409, "only a set waiting for its result");
          if (!set.entries.includes(body.winner as string)) fail(422, `${body.winner} is not in set ${setId}`);
          const loser = tournament.entrants.find((each) => each.ember_id === set.entries.find((entry) => entry !== body.winner))!;
          const at = now();
          if (body.why === "dq") withdraw(tournament, loser.discord, { why: "dq", at, by: by(request), ...(reason ? { note: reason } : {}) });
          else {
            walkover(tournament.sets, set.id, body.winner as string, "no_show", tournament.rounds, isDouble(tournament));
            setForfeited(tournament, set, at);
            tidy(tournament, at);
          }
        });
        return [200, ctx.view(tournament)];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/sets\/([^/]+)\/concede$/,
      (request, [id, setId]) => {
        // A player gives up their own open set: the other goes on, shown FF, and they stay in the event.
        // The connector sees the set decided and ends its Ember match.
        const discord = ctx.signedIn(request).discord ?? fail(401, "sign in first");
        change(id!, null, (tournament) => {
          if (tournament.state !== "live") fail(409, `the tournament is ${tournament.state}`);
          if (tournament.team) fail(409, "a team event's sets are its teams'; ask its organizers");
          const entrant = tournament.entrants.find((each) => each.discord === discord) ?? fail(403, "only its players may");
          const set = tournament.sets.find((each) => each.id === setId) ?? fail(404, `no set ${setId}`);
          if (!entrant.ember_id || !set.entries.includes(entrant.ember_id)) fail(403, "only its players may");
          if (status(set) !== "open") fail(409, "only a set waiting for its result");
          const at = now();
          walkover(tournament.sets, set.id, set.entries.find((entry) => entry !== entrant.ember_id)!, "conceded", tournament.rounds, isDouble(tournament));
          set.forfeited_at = at;
          setForfeited(tournament, set, at);
          tidy(tournament, at);
        });
        return [204];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/entrants\/([^/]+)\/dq$/,
      async (request, [id, discord]) => {
        const reason = reasonOf((await readJson(request)).reason);
        const tournament = change(id!, request, (tournament) => {
          withdraw(tournament, discord!, { why: "dq", at: now(), by: by(request), ...(reason ? { note: reason } : {}) });
        });
        return [200, ctx.view(tournament)];
      },
    ],
    [
      "PUT",
      /^\/tournaments\/([^/]+)\/entrants\/order$/,
      async (request, [id]) => {
        const { order } = await readJson(request);
        if (!Array.isArray(order) || !order.every((each) => typeof each === "string")) fail(400, "order is a list of Discord user IDs");
        return [200, ctx.view(change(id!, request, (tournament) => reorder(tournament, order as string[])))];
      },
    ],
    [
      "POST",
      /^\/tournaments\/([^/]+)\/check-in$/,
      async (request, [id]) => {
        // A player checks themself in; an organizer checks anyone in, or out again.
        const body = await readJson(request);
        const self = ctx.signedIn(request).discord;
        const discord = body.discord === undefined ? (self ?? fail(400, "who? (X-Discord-User)")) : text(body.discord, /^\d{17,20}$/, "discord is a Discord user ID");
        if (body.checked_in !== undefined && typeof body.checked_in !== "boolean") fail(400, "checked_in is true or false");
        let entrant: Entrant | undefined;
        change(id!, discord === self ? null : request, (tournament) => (entrant = checkIn(tournament, discord, body.checked_in !== false)));
        return [200, entrant!];
      },
    ],
  ];
}

/** A player leaving a live tournament: they withdraw, and their sets left are walkovers. */
export function leave(ctx: PlayContext, request: IncomingMessage, id: string, discord: string): void {
  ctx.change(id, discord === ctx.signedIn(request).discord ? null : request, (tournament) => {
    withdraw(tournament, discord, { why: discord === ctx.signedIn(request).discord ? "withdrew" : "dq", at: ctx.now(), by: ctx.by(request) });
  });
}
