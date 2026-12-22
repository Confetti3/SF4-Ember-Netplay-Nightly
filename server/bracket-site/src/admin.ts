// The admins' desk (docs/design/BRACKET_SITE.md, "Admins"): the Discord
// accounts named in the site's config manage the organizers and invites,
// see every tournament, mark events official and read the admin log. An
// admin may also do on any tournament what its organizers may; the server
// asks them for a reason when it is not one of their own and writes it here.
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";

import { status } from "./bracket.ts";
import { addOrganizer, makeInvite, organizerTables } from "./ember.ts";
import { fail, readJson, type Json, type Route } from "./http.ts";
import type { Actor } from "./server.ts";
import type { Store } from "./store.ts";
import type { State, Tournament } from "./tournament.ts";

const DISCORD_ID = /^\d{17,20}$/;
const NOTE_BYTES = 512;
const PAGE = 50;
/** A live tournament where nothing happened for this long needs a look. */
const STUCK_MINUTES = 60;
/** A tournament not live yet this long after its start time is stale. */
const STALE_DAYS = 3;
const WAITING: State[] = ["draft", "planned", "sign_ups", "check_in"];

/** One admin log row: who did what, to what, when and why. */
export interface LogRow {
  n: number;
  at: string;
  by: string;
  action: string;
  target: string;
  tournament: string | null;
  note: string;
}

export interface AdminOptions {
  db: DatabaseSync;
  store: Store;
  /** The admins' Discord user IDs (BRACKET_SITE_ADMINS). */
  admins: string[];
  now: () => string;
}

/** A reason or note: 1 to 512 bytes when `required`, else at most 512. */
export function note(value: unknown, required: boolean): string {
  const given = typeof value === "string" ? value.trim() : "";
  if (required && !given) fail(400, "a reason is required");
  if (Buffer.byteLength(given) > NOTE_BYTES) fail(400, `a reason is at most ${NOTE_BYTES} bytes`);
  return given;
}

export class Admin {
  readonly #options: AdminOptions;
  readonly #admins: Set<string>;
  /** The names already written, so a request writes only a new one. */
  readonly #seen = new Map<string, string>();

  constructor(options: AdminOptions) {
    this.#options = options;
    this.#admins = new Set(options.admins.filter((id) => DISCORD_ID.test(id)));
    organizerTables(options.db);
    options.db.exec(`CREATE TABLE IF NOT EXISTS admin_log (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, by TEXT NOT NULL,
        action TEXT NOT NULL, target TEXT NOT NULL, tournament TEXT, note TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS organizer_requests (discord TEXT PRIMARY KEY, name TEXT NOT NULL, message TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS seen_names (discord TEXT PRIMARY KEY, name TEXT NOT NULL)`);
  }

  /** The Discord name someone signed in with, for the desk's lists. */
  seen(discord: string, name: string): void {
    if (this.#seen.get(discord) === name) return;
    this.#seen.set(discord, name);
    this.#options.db.prepare("INSERT INTO seen_names (discord, name) VALUES (?, ?) ON CONFLICT (discord) DO UPDATE SET name = excluded.name").run(discord, name);
  }

  isAdmin(discord: string | null): boolean {
    return discord !== null && this.#admins.has(discord);
  }

  /** Rows are only ever added. */
  log(by: string, action: string, target: string, tournament: string | null, why: string): void {
    this.#options.db
      .prepare("INSERT INTO admin_log (at, by, action, target, tournament, note) VALUES (?, ?, ?, ?, ?, ?)")
      .run(this.#options.now(), by, action, target, tournament, why);
  }

  /** Discord names the site has seen: its sign-ins, entrants and requests. */
  #names(): Map<string, string> {
    const { db, store } = this.#options;
    const names = new Map<string, string>();
    for (const tournament of store.all()) for (const entrant of tournament.entrants) names.set(entrant.discord, entrant.name);
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name));
    if (tables.has("grants")) {
      for (const row of db.prepare("SELECT discord, username FROM grants ORDER BY expires_at").all() as { discord: string; username: string }[]) names.set(row.discord, row.username);
    }
    for (const row of db.prepare("SELECT discord, name FROM organizer_requests").all() as { discord: string; name: string }[]) names.set(row.discord, row.name);
    for (const row of db.prepare("SELECT discord, name FROM seen_names").all() as { discord: string; name: string }[]) names.set(row.discord, row.name);
    return names;
  }

  /** What needs an admin now: requests, live events gone quiet, events left before their start. */
  #attention(all: Tournament[], names: Map<string, string>): Json[] {
    const now = Date.parse(this.#options.now());
    const items: Json[] = [];
    for (const row of this.#requests()) items.push({ kind: "request", discord: row.discord, name: row.name, message: row.message, at: row.at });
    for (const tournament of all) {
      const last = lastActivity(tournament);
      if (tournament.state === "live" && last && now - Date.parse(last) > STUCK_MINUTES * 60_000) {
        items.push({ kind: "stuck", tournament: tournament.id, title: tournament.title, since: last, organizers: tournament.organizers.map((id) => names.get(id) ?? id) });
      }
      if (WAITING.includes(tournament.state) && tournament.starts_at && now - Date.parse(tournament.starts_at) > STALE_DAYS * 86_400_000) {
        items.push({ kind: "stale", tournament: tournament.id, title: tournament.title, state: tournament.state, starts_at: tournament.starts_at });
      }
    }
    return items;
  }

  #requests(): { discord: string; name: string; message: string; at: string }[] {
    return this.#options.db.prepare("SELECT discord, name, message, at FROM organizer_requests ORDER BY at").all() as {
      discord: string;
      name: string;
      message: string;
      at: string;
    }[];
  }

  /** The admin log, newest first: `before` a row number, by one admin, or one kind of action (`organizer`, `score`...). */
  #rows(before: number | null, by: string | null, kind: string | null, tournament: string | null): LogRow[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (before !== null) (where.push("n < ?"), args.push(before));
    if (by) (where.push("by = ?"), args.push(by));
    if (kind) (where.push("(action = ? OR action LIKE ?)"), args.push(kind, `${kind}.%`));
    if (tournament) (where.push("tournament = ?"), args.push(tournament));
    const sql = `SELECT n, at, by, action, target, tournament, note FROM admin_log ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY n DESC LIMIT ${PAGE}`;
    return this.#options.db.prepare(sql).all(...args) as unknown as LogRow[];
  }

  /** `signedIn`: who asks. Every route but a player's own request is the admins'. */
  routes(signedIn: (request: IncomingMessage) => Actor): Route[] {
    const { db, store } = this.#options;
    const admin = (request: IncomingMessage) => {
      const who = signedIn(request);
      if (!who.operator && !this.isAdmin(who.discord)) fail(403, "only admins may");
      return who.discord ?? "operator";
    };
    const seconds = () => Math.floor(Date.parse(this.#options.now()) / 1000);
    const organizerRow = (discord: string) =>
      db.prepare("SELECT discord, since, added_by, removed_at, removed_by, removed_note FROM organizers WHERE discord = ?").get(discord) as
        | { discord: string; since: number; added_by: string | null; removed_at: number | null; removed_by: string | null; removed_note: string | null }
        | undefined;
    return [
      [
        "GET",
        /^\/admin\/overview$/,
        (request) => {
          admin(request);
          const all = store.all();
          const names = this.#names();
          const count = (states: State[]) => all.filter((tournament) => states.includes(tournament.state)).length;
          const organizers = (db.prepare("SELECT COUNT(*) AS n FROM organizers WHERE removed_at IS NULL").get() as { n: number }).n;
          return [
            200,
            {
              admins: [...this.#admins].map((id) => ({ discord: id, name: names.get(id) ?? null })),
              counts: { organizers, live: count(["live"]), sign_ups: count(["sign_ups", "check_in"]), drafts: count(["draft", "planned"]) },
              attention: this.#attention(all, names),
              log: logged(this.#rows(null, null, null, null).slice(0, 5), names, all),
            },
          ];
        },
      ],
      [
        "GET",
        /^\/admin\/organizers$/,
        (request) => {
          admin(request);
          const names = this.#names();
          const all = store.all();
          const rows = db.prepare("SELECT discord, since, added_by, removed_at, removed_by, removed_note FROM organizers ORDER BY since").all() as {
            discord: string;
            since: number;
            added_by: string | null;
            removed_at: number | null;
            removed_by: string | null;
            removed_note: string | null;
          }[];
          const theirs = (discord: string) => all.filter((tournament) => tournament.organizers.includes(discord));
          const invites = db.prepare("SELECT id, made_at, made_by, note FROM organizer_invites WHERE id IS NOT NULL ORDER BY made_at").all() as Json[];
          return [
            200,
            {
              organizers: rows.map((row) => {
                const mine = theirs(row.discord);
                return {
                  discord: row.discord,
                  name: names.get(row.discord) ?? null,
                  admin: this.isAdmin(row.discord),
                  since: new Date(row.since * 1000).toISOString(),
                  added_by: row.added_by && (names.get(row.added_by) ?? row.added_by),
                  removed: row.removed_at === null ? null : { at: new Date(row.removed_at * 1000).toISOString(), by: names.get(row.removed_by ?? "") ?? row.removed_by, note: row.removed_note },
                  tournaments: mine.length,
                  live: mine.filter((tournament) => tournament.state === "live").length,
                  last_active: mine.map(lastActivity).filter((at): at is string => !!at).sort().at(-1) ?? null,
                };
              }),
              invites: invites.map((invite) => ({ ...invite, made_at: new Date(Number(invite.made_at) * 1000).toISOString(), made_by: names.get(String(invite.made_by)) ?? invite.made_by })),
              requests: this.#requests(),
            },
          ];
        },
      ],
      [
        "POST",
        /^\/admin\/invites$/,
        async (request) => {
          const by = admin(request);
          const why = note((await readJson(request)).note, false);
          const code = makeInvite(db, by, why, seconds());
          const { id } = db.prepare("SELECT id FROM organizer_invites ORDER BY rowid DESC LIMIT 1").get() as { id: string };
          this.log(by, "invite.make", id, null, why);
          return [201, { code, id }];
        },
      ],
      [
        "DELETE",
        /^\/admin\/invites\/(inv_[0-9a-f-]{36})$/,
        async (request, [id]) => {
          const by = admin(request);
          const why = note((await readJson(request)).note, false);
          if (db.prepare("DELETE FROM organizer_invites WHERE id = ?").run(id!).changes !== 1) fail(404, "no such invite, or it was used");
          this.log(by, "invite.withdraw", id!, null, why);
          return [204];
        },
      ],
      [
        "PUT",
        /^\/admin\/organizers\/(\d{17,20})$/,
        async (request, [discord]) => {
          const by = admin(request);
          const why = note((await readJson(request)).note, false);
          const before = organizerRow(discord!);
          addOrganizer(db, discord!, by, seconds());
          db.prepare("DELETE FROM organizer_requests WHERE discord = ?").run(discord!);
          this.log(by, before ? "organizer.restore" : "organizer.add", discord!, null, why);
          return [200, { organizer: true }];
        },
      ],
      [
        "DELETE",
        /^\/admin\/organizers\/(\d{17,20})$/,
        async (request, [discord]) => {
          const by = admin(request);
          const why = note((await readJson(request)).note, true);
          if (this.isAdmin(discord!)) fail(409, "an admin stays an organizer while named in the site's config");
          const changed = db.prepare("UPDATE organizers SET removed_at = ?, removed_by = ?, removed_note = ? WHERE discord = ? AND removed_at IS NULL").run(seconds(), by, why, discord!);
          if (changed.changes !== 1) fail(404, "not an organizer");
          this.log(by, "organizer.remove", discord!, null, why);
          return [204];
        },
      ],
      [
        "DELETE",
        /^\/admin\/requests\/(\d{17,20})$/,
        async (request, [discord]) => {
          const by = admin(request);
          const why = note((await readJson(request)).note, false);
          if (db.prepare("DELETE FROM organizer_requests WHERE discord = ?").run(discord!).changes !== 1) fail(404, "no such request");
          this.log(by, "request.decline", discord!, null, why);
          return [204];
        },
      ],
      [
        "POST",
        /^\/organizer-requests$/,
        async (request) => {
          const who = signedIn(request);
          const discord = who.discord ?? fail(400, "who? (X-Discord-User)");
          if (who.organizer) fail(409, "you organize already");
          const message = note((await readJson(request)).message, true);
          db.prepare("INSERT INTO organizer_requests (discord, name, message, at) VALUES (?, ?, ?, ?) ON CONFLICT (discord) DO UPDATE SET message = excluded.message, at = excluded.at").run(
            discord,
            who.name ?? discord,
            message,
            this.#options.now(),
          );
          return [201, { requested: true }];
        },
      ],
      [
        "GET",
        /^\/admin\/tournaments$/,
        (request, _, url) => {
          admin(request);
          const names = this.#names();
          const state = url.searchParams.get("state");
          const organizer = url.searchParams.get("organizer");
          const find = url.searchParams.get("q")?.toLowerCase() ?? "";
          const shown = store
            .all()
            .filter((tournament) => !state || tournament.state === state || (state === "sign_ups" && tournament.state === "check_in") || (state === "draft" && tournament.state === "planned"))
            .filter((tournament) => !organizer || tournament.organizers.includes(organizer))
            .filter((tournament) => !find || tournament.title.toLowerCase().includes(find) || tournament.entrants.some((entrant) => entrant.name.toLowerCase().includes(find)))
            .sort((a, b) => (lastActivity(b) ?? "").localeCompare(lastActivity(a) ?? ""));
          const now = Date.parse(this.#options.now());
          return [
            200,
            {
              tournaments: shown.map((tournament) => ({
                id: tournament.id,
                title: tournament.title,
                state: tournament.state,
                format: tournament.format ?? "single",
                games_to_win: tournament.games_to_win,
                organizers: tournament.organizers.map((id) => ({ discord: id, name: names.get(id) ?? null })),
                entrants: tournament.entrants.length,
                cap: tournament.cap,
                sets: { done: tournament.sets.filter((set) => status(set) === "decided").length, all: tournament.sets.length },
                starts_at: tournament.starts_at,
                official: tournament.official ?? null,
                last_activity: lastActivity(tournament),
                stale: WAITING.includes(tournament.state) && !!tournament.starts_at && now - Date.parse(tournament.starts_at) > STALE_DAYS * 86_400_000,
              })),
              organizers: (db.prepare("SELECT discord FROM organizers ORDER BY since").all() as { discord: string }[]).map((row) => ({ discord: row.discord, name: names.get(row.discord) ?? null })),
            },
          ];
        },
      ],
      [
        "PUT",
        /^\/admin\/tournaments\/([^/]+)\/official$/,
        async (request, [id]) => {
          const by = admin(request);
          const body = await readJson(request);
          if (typeof body.official !== "boolean") fail(400, "official is true or false");
          const why = note(body.note, !body.official);
          const tournament = store.get(id!) ?? fail(404, `no tournament ${id}`);
          if (body.official && tournament.official) fail(409, "it is official already");
          if (!body.official && !tournament.official) fail(409, "it is not official");
          tournament.official = body.official ? { by, at: this.#options.now(), note: why } : null;
          store.save(tournament);
          this.log(by, body.official ? "official.set" : "official.revoke", id!, id!, why);
          return [200, { official: tournament.official }];
        },
      ],
      [
        "GET",
        /^\/admin\/log$/,
        (request, _, url) => {
          admin(request);
          const before = url.searchParams.get("before");
          const names = this.#names();
          const rows = this.#rows(
            before && /^\d{1,15}$/.test(before) ? Number(before) : null,
            url.searchParams.get("by"),
            url.searchParams.get("kind"),
            url.searchParams.get("tournament"),
          );
          return [200, { log: logged(rows, names, store.all()), more: rows.length === PAGE }];
        },
      ],
    ];
  }
}

/** Log rows with the names of who did it, to whom, and in which tournament. */
function logged(rows: LogRow[], names: Map<string, string>, all: Tournament[]) {
  const titles = new Map(all.map((tournament) => [tournament.id, tournament.title]));
  return rows.map((row) => ({
    ...row,
    by_name: names.get(row.by) ?? row.by,
    target_name: names.get(row.target) ?? null,
    title: row.tournament ? (titles.get(row.tournament) ?? row.tournament) : null,
  }));
}

/** The last thing that happened to it: its feed, else its state log. */
export function lastActivity(tournament: Tournament): string | null {
  return tournament.feed?.at(-1)?.at ?? tournament.log.at(-1)?.at ?? null;
}

/** What a request did, for the log line of an admin acting on another organizer's tournament: its method and the path past the tournament. */
export function describe(method: string, path: string): string {
  return `${method} ${path.replace(/^\/tournaments\/[^/]+/, "") || "/"}`.slice(0, 200);
}
