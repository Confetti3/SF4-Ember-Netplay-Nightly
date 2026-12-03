//! A finished set's Replay link (`brackets.replays`, the public replay
//! archive's page). A result is posted when the set ends, before its games
//! reach the archive, so each finished set waits in `replay_waits`. Every
//! news round asks the site for the set's replays
//! (`GET /tournaments/<id>/replays/<set>`), which it serves only for a
//! public event's archived set. Once they are there, the set's result posts
//! and its players' private messages are edited to add a Replay button, and
//! the board links it beside the result. A set whose replays never come is
//! given up after `GIVE_UP_SECS`.
use std::collections::HashMap;

use ember_discord_look::add_link;
use reqwest::Method;
use rusqlite::Connection;
use serde_json::{Value, json};

use crate::{
    Notifier,
    board::at,
    feed::{Live, is_shared, own_channel, replay_label},
};

/// How long a finished set waits for its replays.
const GIVE_UP_SECS: u64 = 6 * 3600;
/// Sets asked about in one round at most.
const BATCH: u32 = 20;

pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS replay_waits (
    tournament TEXT NOT NULL, set_id TEXT NOT NULL, created_at INTEGER NOT NULL,
    state TEXT NOT NULL DEFAULT 'waiting', link TEXT, PRIMARY KEY (tournament, set_id));
CREATE TABLE IF NOT EXISTS result_posts (
    channel TEXT NOT NULL, message TEXT NOT NULL, body TEXT NOT NULL, sets TEXT NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY (channel, message));";

/// A finished set starts waiting for its replays, once.
pub(crate) fn wait(db: &Connection, tournament: &str, set: &str, now: u64) {
    let _ = db.execute(
        "INSERT OR IGNORE INTO replay_waits (tournament, set_id, created_at) VALUES (?1, ?2, ?3)",
        rusqlite::params![tournament, set, now],
    );
}

/// The archive page's link to a set, by its Ember match.
fn link(page: &str, ember_match: &str) -> Option<String> {
    let id = ember_match.strip_prefix("emt_")?;
    let ok =
        (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    (ok && ember_discord_look::is_link(page)).then(|| at(page, "", &format!("set={ember_match}")))
}

impl Notifier {
    /// The archive page, when Replay links are on.
    fn replays_page(&self) -> Option<&str> {
        self.0
            .config
            .brackets
            .as_ref()
            .and_then(|brackets| brackets.replays.as_deref())
            .filter(|page| ember_discord_look::is_link(page))
    }

    /// Each finished set's result post, kept to edit in its Replay button.
    pub(crate) fn keep_post(&self, channel: &str, message: &str, body: &Value, sets: &[[&str; 3]]) {
        if self.replays_page().is_none() {
            return;
        }
        if let Ok(db) = self.0.db.lock() {
            let now = self.0.clock.now();
            for [tournament, set, _] in sets {
                wait(&db, tournament, set, now);
            }
            let _ = db.execute(
                "INSERT OR REPLACE INTO result_posts (channel, message, body, sets, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                rusqlite::params![
                    channel,
                    message,
                    body.to_string(),
                    json!(sets).to_string(),
                    now
                ],
            );
        }
    }

    /// A finished set's player messages wait for its replays too.
    pub(crate) fn waits_for_replays(&self) -> bool {
        self.replays_page().is_some()
    }

    /// The set's Replay link, once its replays are archived.
    pub(crate) fn replay_link(&self, tournament: &str, set: &str) -> Option<String> {
        let db = self.0.db.lock().ok()?;
        db.query_row(
            "SELECT link FROM replay_waits WHERE tournament = ?1 AND set_id = ?2 AND state = 'ready'",
            [tournament, set],
            |row| row.get(0),
        )
        .ok()
    }

    /// Every Replay link of a tournament, by set.
    pub(crate) fn replay_links(&self, tournament: &str) -> HashMap<String, String> {
        let Ok(db) = self.0.db.lock() else {
            return HashMap::new();
        };
        db.prepare(
            "SELECT set_id, link FROM replay_waits WHERE tournament = ?1 AND state = 'ready'",
        )
        .and_then(|mut query| {
            query
                .query_map([tournament], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect()
        })
        .unwrap_or_default()
    }

    /// One round: asks for the waiting sets' replays and adds the Replay
    /// button where each set's result was sent.
    pub(crate) async fn check_replays(&self, base: &str, live: &Live) {
        let Some(page) = self.replays_page().map(str::to_owned) else {
            return;
        };
        let now = self.0.clock.now();
        let waiting: Vec<(String, String, u64)> = match self.0.db.lock() {
            Ok(db) => {
                let _ = db.execute(
                    "UPDATE replay_waits SET state = 'gone' WHERE state = 'waiting' AND created_at < ?1",
                    [now.saturating_sub(GIVE_UP_SECS)],
                );
                db.prepare(
                    "SELECT tournament, set_id, created_at FROM replay_waits WHERE state = 'waiting'
                     ORDER BY created_at LIMIT ?1",
                )
                .and_then(|mut query| {
                    query
                        .query_map([BATCH], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
                        .collect()
                })
                .unwrap_or_default()
            }
            Err(_) => return,
        };
        for (tournament, set, _) in waiting {
            let Some(found) = self.archived(base, &tournament, &set, &page).await else {
                continue;
            };
            if let Ok(db) = self.0.db.lock() {
                let _ = db.execute(
                    "UPDATE replay_waits SET state = 'ready', link = ?3 WHERE tournament = ?1 AND set_id = ?2",
                    rusqlite::params![tournament, set, found],
                );
            }
            self.edit_posts(&tournament, &set, &found, live).await;
            self.edit_done_dms(&tournament, &set, &found);
        }
    }

    /// The set's Replay link when the site has its replays.
    async fn archived(
        &self,
        base: &str,
        tournament: &str,
        set: &str,
        page: &str,
    ) -> Option<String> {
        let response = self
            .0
            .http
            .get(format!("{base}/tournaments/{tournament}/replays/{set}"))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let replays: Value = response.json().await.ok()?;
        if replays["games"].as_array().is_none_or(Vec::is_empty) {
            return None;
        }
        link(page, replays["match"].as_str()?)
    }

    /// Adds the set's Replay button to each result post that shows it.
    async fn edit_posts(&self, tournament: &str, set: &str, replay: &str, live: &Live) {
        let posts: Vec<(String, String, String, String)> = match self.0.db.lock() {
            Ok(db) => db
                .prepare(
                    "SELECT channel, message, body, sets FROM result_posts WHERE created_at >= ?1",
                )
                .and_then(|mut query| {
                    query
                        .query_map(
                            [self.0.clock.now().saturating_sub(GIVE_UP_SECS + 3600)],
                            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                        )?
                        .collect()
                })
                .unwrap_or_default(),
            Err(_) => return,
        };
        for (channel, message, body, sets) in posts {
            let sets: Vec<[String; 3]> = serde_json::from_str(&sets).unwrap_or_default();
            let Some([_, _, round]) = sets.iter().find(|[t, s, _]| t == tournament && s == set)
            else {
                continue;
            };
            let Ok(mut body) = serde_json::from_str::<Value>(&body) else {
                continue;
            };
            if !add_link(&mut body, &replay_label(sets.len(), round), replay) {
                continue;
            }
            let Some(url) = self.channel_url(&channel, live) else {
                continue;
            };
            // An edit pings no one; the webhook's name is not edited.
            let mut edit = body.clone();
            edit.as_object_mut().map(|edit| edit.remove("username"));
            edit["allowed_mentions"] = json!({ "parse": [] });
            let sent = self
                .0
                .http
                .request(
                    Method::PATCH,
                    at(
                        &url,
                        &format!("/messages/{message}"),
                        "with_components=true",
                    ),
                )
                .json(&edit)
                .send()
                .await;
            if sent.is_ok_and(|answer| answer.status().is_success())
                && let Ok(db) = self.0.db.lock()
            {
                let _ = db.execute(
                    "UPDATE result_posts SET body = ?3 WHERE channel = ?1 AND message = ?2",
                    rusqlite::params![channel, message, body.to_string()],
                );
            }
        }
    }

    /// Where a kept post's channel is: the shared channel, or a
    /// tournament's own as the site lists it now.
    fn channel_url(&self, channel: &str, live: &Live) -> Option<String> {
        if channel == "main" {
            return self
                .0
                .discord_url
                .as_deref()
                .map(|url| url.as_str().to_owned());
        }
        let id = channel.strip_prefix("hook:")?;
        let brackets = self.0.config.brackets.as_ref()?;
        let shared = self.0.discord_url.as_deref().map(|url| url.as_str());
        live.tournaments
            .iter()
            .find(|each| each.id == id)?
            .webhook
            .as_deref()
            .filter(|url| !is_shared(url, shared))
            .and_then(|url| own_channel(&brackets.webhooks, url))
    }

    /// Each player's "set over" message gets the Replay button, as one more
    /// edit of their set's message (`dms.rs` sends it).
    fn edit_done_dms(&self, tournament: &str, set: &str, replay: &str) {
        let Ok(db) = self.0.db.lock() else {
            return;
        };
        let done: Vec<(String, String, String, String, String)> = db
            .prepare(
                "SELECT user, ember_match, body, edits, dm FROM dms WHERE tournament = ?1 AND set_id = ?2
                 AND key LIKE ?3 AND edits IS NOT NULL AND state IN ('pending', 'delivered')
                 ORDER BY created_at, rowid",
            )
            .and_then(|mut query| {
                query
                    .query_map(
                        rusqlite::params![tournament, set, format!("{tournament}:done:{set}:%")],
                        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get::<_, Option<String>>(4)?.unwrap_or_default())),
                    )?
                    .collect()
            })
            .unwrap_or_default();
        // The newest "set over" of each player.
        let mut newest: HashMap<String, (String, String, String, String)> = HashMap::new();
        for (user, ember_match, body, edits, dm) in done {
            newest.insert(user, (ember_match, body, edits, dm));
        }
        let now = self.0.clock.now();
        for (user, (ember_match, body, edits, dm)) in newest {
            let Ok(mut body) = serde_json::from_str::<Value>(&body) else {
                continue;
            };
            if !add_link(&mut body, &replay_label(1, ""), replay) {
                continue;
            }
            let _ = db.execute(
                "INSERT OR IGNORE INTO dms (key, tournament, set_id, ember_match, user, body, state,
                     attempts, created_at, next_at, reported, dm, edits)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', 0, ?7, ?7, 1, ?8, ?9)",
                rusqlite::params![
                    format!("{tournament}:replay:{set}:{user}"),
                    tournament,
                    set,
                    ember_match,
                    user,
                    body.to_string(),
                    now,
                    dm,
                    edits,
                ],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_link_opens_the_set_on_the_archive_page_and_only_a_match_id() {
        assert_eq!(
            link("https://replays.example/", "emt_add26-93dc").as_deref(),
            Some("https://replays.example/?set=emt_add26-93dc")
        );
        assert_eq!(link("https://replays.example/", "emt_a&b=c"), None);
        assert_eq!(link("https://replays.example/", "r1-2"), None);
        assert_eq!(link("ftp://replays.example/", "emt_1"), None);
    }
}
