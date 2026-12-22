// Tournaments on local disk, one SQLite row each.
import { DatabaseSync } from "node:sqlite";

import type { Award } from "./awards.ts";
import type { League } from "./league.ts";
import type { Series } from "./series.ts";
import type { Team } from "./team.ts";
import type { Tournament } from "./tournament.ts";

/** A tester's result for one test of one build (`qa-routes.ts`). */
export interface QaResult {
  discord: string;
  name: string;
  test: string;
  role: string;
  build: string;
  result: "pass" | "fail" | "blocked";
  note: string;
  at: string;
}

/** One message of an event's chat. */
export interface ChatRow {
  n: number;
  at: string;
  discord: string;
  name: string;
  text: string;
}

// ponytail: each write saves the whole tournament, fine for brackets of a few
// hundred players; give sets their own rows if events get bigger.
export class Store {
  /** Shared with the sign-in's tables. */
  readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS tournaments (id TEXT PRIMARY KEY, doc TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS leagues (id TEXT PRIMARY KEY, doc TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS series (id TEXT PRIMARY KEY, doc TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, doc TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS awards (discord TEXT NOT NULL, kind TEXT NOT NULL, given_for TEXT NOT NULL, doc TEXT NOT NULL,
        PRIMARY KEY (discord, kind, given_for));
      CREATE TABLE IF NOT EXISTS overlay_keys (discord TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, pinned TEXT);
      CREATE TABLE IF NOT EXISTS overlay_pairs (token TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, expires TEXT NOT NULL, device TEXT, delivered INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS overlay_devices (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, discord TEXT NOT NULL, stream INTEGER NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS event_chat (tournament TEXT NOT NULL, n INTEGER NOT NULL, at TEXT NOT NULL, discord TEXT NOT NULL, name TEXT NOT NULL,
        text TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tournament, n));
      CREATE TABLE IF NOT EXISTS qa_results (discord TEXT NOT NULL, test TEXT NOT NULL, build TEXT NOT NULL, role TEXT NOT NULL, result TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (discord, test, build));
      CREATE INDEX IF NOT EXISTS qa_results_at ON qa_results (at)`);
  }

  /** An organizer's overlay key (`overlay-follow.ts`) and pinned event, made with `fresh` the first time. */
  overlayKey(discord: string, fresh: () => string): { key: string; pinned: string | null } {
    this.db.prepare("INSERT OR IGNORE INTO overlay_keys (discord, key) VALUES (?, ?)").run(discord, fresh());
    return this.db.prepare("SELECT key, pinned FROM overlay_keys WHERE discord = ?").get(discord) as { key: string; pinned: string | null };
  }

  /** A new key for the organizer: links with the old one stop working. */
  rotateOverlayKey(discord: string, key: string): void {
    this.db.prepare("INSERT INTO overlay_keys (discord, key) VALUES (?, ?) ON CONFLICT (discord) DO UPDATE SET key = excluded.key").run(discord, key);
  }

  pinOverlay(discord: string, pinned: string | null, fresh: () => string): void {
    this.overlayKey(discord, fresh);
    this.db.prepare("UPDATE overlay_keys SET pinned = ? WHERE discord = ?").run(pinned, discord);
  }

  /**
   * Whose overlay key `key` is, with their pinned event: an organizer's own
   * key (stream null), or a paired OBS's (`overlay-pair.ts`), bound to one
   * stream table and following the same organizer's pin.
   */
  overlayOwner(key: string): { discord: string; pinned: string | null; stream: number | null } | undefined {
    const own = this.db.prepare("SELECT discord, pinned FROM overlay_keys WHERE key = ?").get(key) as { discord: string; pinned: string | null } | undefined;
    if (own) return { ...own, stream: null };
    const sql = "SELECT d.discord AS discord, k.pinned AS pinned, d.stream AS stream FROM overlay_devices d LEFT JOIN overlay_keys k ON k.discord = d.discord WHERE d.key = ?";
    const device = this.db.prepare(sql).get(key) as { discord: string; pinned: string | null; stream: number } | undefined;
    return device && { ...device };
  }

  /** A new pairing code for an OBS that waits (`overlay-pair.ts`); false when the code or token is taken. Lapsed ones go first. */
  pairAdd(token: string, code: string, expires: string, now: string): boolean {
    this.db.prepare("DELETE FROM overlay_pairs WHERE expires < ?").run(now);
    return this.db.prepare("INSERT OR IGNORE INTO overlay_pairs (token, code, expires) VALUES (?, ?, ?)").run(token, code, expires).changes === 1;
  }

  /** How many codes wait now. */
  pairsWaiting(now: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM overlay_pairs WHERE expires >= ? AND device IS NULL").get(now) as { n: number }).n;
  }

  /** A pairing by its code or its poll token, with the paired OBS's key once there is one. */
  pairOf(by: "code" | "token", value: string): { token: string; code: string; expires: string; delivered: boolean; key: string | null; stream: number | null } | undefined {
    const sql = `SELECT p.token AS token, p.code AS code, p.expires AS expires, p.delivered AS delivered, d.key AS key, d.stream AS stream
      FROM overlay_pairs p LEFT JOIN overlay_devices d ON d.id = p.device WHERE p.${by === "code" ? "code" : "token"} = ?`;
    const row = this.db.prepare(sql).get(value) as { token: string; code: string; expires: string; delivered: number; key: string | null; stream: number | null } | undefined;
    return row && { ...row, delivered: row.delivered === 1 };
  }

  /** Pairs the waiting code with a new OBS of organizer `discord` on `stream`; false when it was used already. */
  pairClaim(code: string, device: { id: string; key: string; discord: string; stream: number; at: string }): boolean {
    return this.transaction(() => {
      if (this.db.prepare("UPDATE overlay_pairs SET device = ? WHERE code = ? AND device IS NULL").run(device.id, code).changes !== 1) return false;
      this.db.prepare("INSERT INTO overlay_devices (id, key, discord, stream, at) VALUES (?, ?, ?, ?, ?)").run(device.id, device.key, device.discord, device.stream, device.at);
      return true;
    });
  }

  /** Marks a pairing's key as handed to its OBS, so the poll gives it once. */
  pairDelivered(token: string): void {
    this.db.prepare("UPDATE overlay_pairs SET delivered = 1 WHERE token = ?").run(token);
  }

  /** An organizer's paired OBS, oldest first; the keys stay out. */
  overlayDevices(discord: string): { id: string; stream: number; at: string }[] {
    return (this.db.prepare("SELECT id, stream, at FROM overlay_devices WHERE discord = ? ORDER BY at, id").all(discord) as { id: string; stream: number; at: string }[]).map((row) => ({ ...row }));
  }

  /** Unpairs one of the organizer's OBS: its links stop. False when they have no such one. */
  overlayDeviceRemove(discord: string, id: string): boolean {
    return this.db.prepare("DELETE FROM overlay_devices WHERE discord = ? AND id = ?").run(discord, id).changes === 1;
  }

  get(id: string): Tournament | undefined {
    const row = this.db.prepare("SELECT doc FROM tournaments WHERE id = ?").get(id) as { doc: string } | undefined;
    return row && (JSON.parse(row.doc) as Tournament);
  }

  all(): Tournament[] {
    return (this.db.prepare("SELECT doc FROM tournaments ORDER BY id").all() as { doc: string }[]).map((row) => JSON.parse(row.doc) as Tournament);
  }

  /** Runs `work` as one write: all of its changes land, or none do if it throws. Joins a write already open. */
  transaction<T>(work: () => T): T {
    if (this.db.isTransaction) return work();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const done = work();
      this.db.exec("COMMIT");
      return done;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Adds a new tournament; false when the ID is taken. */
  add(tournament: Tournament): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO tournaments (id, doc) VALUES (?, ?)").run(tournament.id, JSON.stringify(tournament)).changes === 1;
  }

  /** Told of every tournament saved, after the write: the site sends the bridge its sets' stream holds. */
  saved?: (tournament: Tournament) => void;

  save(tournament: Tournament): void {
    this.db.prepare("UPDATE tournaments SET doc = ? WHERE id = ?").run(JSON.stringify(tournament), tournament.id);
    this.saved?.(tournament);
  }

  delete(id: string): boolean {
    this.db.prepare("DELETE FROM event_chat WHERE tournament = ?").run(id);
    return this.db.prepare("DELETE FROM tournaments WHERE id = ?").run(id).changes === 1;
  }

  /** Adds a message to an event's chat (`hub-routes.ts`), numbered after the last. */
  chatAdd(tournament: string, discord: string, name: string, text: string, at: string): ChatRow {
    return this.transaction(() => {
      const n = this.chatLast(tournament) + 1;
      this.db.prepare("INSERT INTO event_chat (tournament, n, at, discord, name, text) VALUES (?, ?, ?, ?, ?, ?)").run(tournament, n, at, discord, name, text);
      return { n, at, discord, name, text };
    });
  }

  /** The newest `limit` messages after number `since` that are not deleted, oldest first. */
  chatSince(tournament: string, since: number, limit = 50): ChatRow[] {
    const sql = `SELECT n, at, discord, name, text FROM (SELECT * FROM event_chat WHERE tournament = ? AND n > ? AND deleted = 0 ORDER BY n DESC LIMIT ?) ORDER BY n`;
    return (this.db.prepare(sql).all(tournament, since, limit) as unknown as ChatRow[]).map((row) => ({ ...row }));
  }

  /** The numbers of deleted messages among the last 200, so a reader drops them. */
  chatRemoved(tournament: string): number[] {
    const sql = "SELECT n FROM event_chat WHERE tournament = ? AND deleted = 1 AND n > ? ORDER BY n";
    return (this.db.prepare(sql).all(tournament, this.chatLast(tournament) - 200) as { n: number }[]).map((row) => row.n);
  }

  /** Deletes message `n`; false when there is no such message. */
  chatDelete(tournament: string, n: number): boolean {
    return this.db.prepare("UPDATE event_chat SET deleted = 1 WHERE tournament = ? AND n = ?").run(tournament, n).changes === 1;
  }

  /** The last message's number, 0 for none. */
  chatLast(tournament: string): number {
    return ((this.db.prepare("SELECT MAX(n) AS n FROM event_chat WHERE tournament = ?").get(tournament) as { n: number | null }).n ?? 0);
  }

  /** Saves a tester's result for a test; a new mark for the same test and build replaces the old one. */
  qaSet(row: QaResult): void {
    this.db
      .prepare(
        `INSERT INTO qa_results (discord, test, build, role, result, note, name, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (discord, test, build) DO UPDATE SET role = excluded.role, result = excluded.result, note = excluded.note, name = excluded.name, at = excluded.at`,
      )
      .run(row.discord, row.test, row.build, row.role, row.result, row.note, row.name, row.at);
  }

  /** Takes a tester's result back; false when there was none. */
  qaClear(discord: string, test: string, build: string): boolean {
    return this.db.prepare("DELETE FROM qa_results WHERE discord = ? AND test = ? AND build = ?").run(discord, test, build).changes === 1;
  }

  /** One tester's results, newest first. */
  qaOf(discord: string): QaResult[] {
    return (this.db.prepare("SELECT * FROM qa_results WHERE discord = ? ORDER BY at DESC, test").all(discord) as unknown as QaResult[]).map((row) => ({ ...row }));
  }

  /** Everyone's results, newest first, of one role and/or build. */
  qaAll(role?: string, build?: string): QaResult[] {
    const sql = "SELECT * FROM qa_results WHERE (? IS NULL OR role = ?) AND (? IS NULL OR build = ?) ORDER BY at DESC, test, discord";
    const rows = this.db.prepare(sql).all(role ?? null, role ?? null, build ?? null, build ?? null) as unknown as QaResult[];
    return rows.map((row) => ({ ...row }));
  }

  /** The builds anyone has reported on, newest report first. */
  qaBuilds(): string[] {
    return (this.db.prepare("SELECT build FROM qa_results GROUP BY build ORDER BY MAX(at) DESC").all() as { build: string }[]).map((row) => row.build);
  }

  league(id: string): League | undefined {
    const row = this.db.prepare("SELECT doc FROM leagues WHERE id = ?").get(id) as { doc: string } | undefined;
    return row && (JSON.parse(row.doc) as League);
  }

  leagues(): League[] {
    return (this.db.prepare("SELECT doc FROM leagues ORDER BY id").all() as { doc: string }[]).map((row) => JSON.parse(row.doc) as League);
  }

  /** The league holding season `id`. */
  leagueOf(season: string): League | undefined {
    return this.leagues().find((league) => league.seasons.some((each) => each.id === season));
  }

  /** Adds a league, or saves it again; false when a new one's ID is taken. */
  putLeague(league: League, adding: boolean): boolean {
    const sql = adding ? "INSERT OR IGNORE INTO leagues (doc, id) VALUES (?, ?)" : "UPDATE leagues SET doc = ? WHERE id = ?";
    return this.db.prepare(sql).run(JSON.stringify(league), league.id).changes === 1;
  }

  series(id: string): Series | undefined {
    return this.doc<Series>("series", id);
  }

  allSeries(): Series[] {
    return this.docs<Series>("series");
  }

  /** Adds a series, or saves it again; false when a new one's ID is taken. */
  putSeries(series: Series, adding: boolean): boolean {
    return this.put("series", series.id, series, adding);
  }

  team(id: string): Team | undefined {
    return this.doc<Team>("teams", id);
  }

  teams(): Team[] {
    return this.docs<Team>("teams");
  }

  /** Adds a team, or saves it again; false when a new one's ID is taken. */
  putTeam(team: Team, adding: boolean): boolean {
    return this.put("teams", team.id, team, adding);
  }

  private doc<T>(table: "series" | "teams", id: string): T | undefined {
    const row = this.db.prepare(`SELECT doc FROM ${table} WHERE id = ?`).get(id) as { doc: string } | undefined;
    return row && (JSON.parse(row.doc) as T);
  }

  private docs<T>(table: "series" | "teams"): T[] {
    return (this.db.prepare(`SELECT doc FROM ${table} ORDER BY id`).all() as { doc: string }[]).map((row) => JSON.parse(row.doc) as T);
  }

  private put(table: "series" | "teams", id: string, doc: object, adding: boolean): boolean {
    const sql = adding ? `INSERT OR IGNORE INTO ${table} (doc, id) VALUES (?, ?)` : `UPDATE ${table} SET doc = ? WHERE id = ?`;
    return this.db.prepare(sql).run(JSON.stringify(doc), id).changes === 1;
  }

  /** Keeps each award once: the same award for the same event again is ignored. Those new. */
  addAwards(awards: Award[]): Award[] {
    const add = this.db.prepare("INSERT OR IGNORE INTO awards (discord, kind, given_for, doc) VALUES (?, ?, ?, ?)");
    return awards.filter((award) => add.run(award.discord, award.kind, award.tournament ?? `season:${award.season}`, JSON.stringify(award)).changes === 1);
  }

  /** Every award given after number `after`, oldest first, each with its number: a follower's log. */
  awardsAfter(after: number, limit = 100): (Award & { n: number })[] {
    return (this.db.prepare("SELECT rowid AS n, doc FROM awards WHERE rowid > ? ORDER BY rowid LIMIT ?").all(after, limit) as { n: number; doc: string }[]).map(
      (row) => ({ ...(JSON.parse(row.doc) as Award), n: row.n }),
    );
  }

  /** A season's own awards (its champion and top 3), oldest first. */
  awardsOfSeason(season: string): Award[] {
    return (this.db.prepare("SELECT doc FROM awards WHERE given_for = ? ORDER BY rowid").all(`season:${season}`) as { doc: string }[]).map((row) => JSON.parse(row.doc) as Award);
  }

  awardsOf(discord: string): Award[] {
    return (this.db.prepare("SELECT doc FROM awards WHERE discord = ? ORDER BY rowid").all(discord) as { doc: string }[]).map((row) => JSON.parse(row.doc) as Award);
  }

  close(): void {
    this.db.close();
  }
}
