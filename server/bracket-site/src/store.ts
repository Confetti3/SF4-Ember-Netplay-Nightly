// Tournaments on local disk, one SQLite row each.
import { DatabaseSync } from "node:sqlite";

import type { Award } from "./awards.ts";
import type { League } from "./league.ts";
import type { Series } from "./series.ts";
import type { Team } from "./team.ts";
import type { Tournament } from "./tournament.ts";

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
      CREATE TABLE IF NOT EXISTS overlay_keys (discord TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, pinned TEXT)`);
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

  /** Whose overlay key `key` is, with their pinned event. */
  overlayOwner(key: string): { discord: string; pinned: string | null } | undefined {
    return this.db.prepare("SELECT discord, pinned FROM overlay_keys WHERE key = ?").get(key) as { discord: string; pinned: string | null } | undefined;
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
    return this.db.prepare("DELETE FROM tournaments WHERE id = ?").run(id).changes === 1;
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
