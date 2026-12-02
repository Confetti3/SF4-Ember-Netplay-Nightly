//! Private match messages for sets called on the bracket site
//! (docs/design/BRACKET_SITE.md, "Private match messages"). With
//! `brackets.dms` on, the notifier reads each live tournament's feed past
//! its own cursor (`dm:<id>` in `feeds`, apart from the channel's) and
//! turns every fresh item with `dm` into one row per player in `dms`. A
//! sender then messages each player through Discord's API as the bot, at
//! most five a second, and reports how it went back to the site.
//!
//! A row's key makes it once: a set going live or a new attempt
//! (`rematch`) is keyed by its Ember match, so a restart or a feed read
//! again sends nothing twice and a new attempt's match is a new message; an
//! organizer's call is keyed by its feed item, a deliberate second message. A test player gets none.
//! Discord's refusal of the player (400, 403, 404: no shared server, or
//! messages closed) is final; a 429 or a 5xx waits and tries again, until
//! the row is ten minutes old and a late "you're up" would be wrong
//! (`stale`). A failure on the bot's side (a 401, a token that does not
//! resolve) is no player's refusal: every message waits as for a 5xx, and
//! the log says so once.
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    Notifier,
    config::resolve,
    feed::{Item, is_user, unix},
    format::escape_markdown,
    sent::{Reset, retry_delay},
};

/// A feed item older than this when first read gets no message.
const FRESH_SECS: i64 = 15 * 60;
/// A message still not sent this long after it was queued is dropped.
const STALE_SECS: u64 = 10 * 60;
/// Between two messages: opening DM channels has a tight rate limit.
const SEND_GAP: Duration = Duration::from_millis(200);
/// Messages sent in one round at most.
const BATCH: u32 = 25;

/// What the site says of a set's private messages (its feed item's `dm`).
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Dm {
    set: String,
    ember_match: String,
    #[serde(default)]
    title: String,
    round_label: String,
    players: Vec<DmPlayer>,
}

#[derive(Clone, Debug, Deserialize)]
struct DmPlayer {
    discord: String,
    name: String,
    #[serde(default)]
    test: bool,
}

/// How one send went.
enum Outcome {
    Delivered,
    Refused(String),
    Retry(String, u64),
    /// The bot cannot send at all: its token is wrong or does not resolve.
    Bot(String),
}

/// What the log already said, so a failure that lasts is said once.
#[derive(Default)]
pub(crate) struct Warned {
    bot: AtomicBool,
    site: AtomicBool,
}

impl Notifier {
    pub(crate) fn sends_dms(&self) -> bool {
        self.0
            .config
            .brackets
            .as_ref()
            .is_some_and(|brackets| brackets.dms)
    }

    pub(crate) async fn follow_dms(self) {
        let secs = self
            .0
            .config
            .brackets
            .as_ref()
            .map_or(60, |brackets| brackets.feed_secs.max(10));
        let mut read_at: Option<tokio::time::Instant> = None;
        loop {
            if read_at.is_none_or(|at| at.elapsed() >= Duration::from_secs(secs)) {
                self.read_dms().await;
                read_at = Some(tokio::time::Instant::now());
            }
            self.send_dms().await;
            self.report_dms().await;
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }

    /// One round of private match messages: read the feeds, send what is
    /// due, report what is done. The task runs it every second (reading the
    /// feeds every `feed_secs`); nothing happens with `brackets.dms` off.
    pub async fn dm_round(&self) {
        self.read_dms().await;
        self.send_dms().await;
        self.report_dms().await;
    }

    /// Each live tournament's new feed items with `dm`, as rows to send.
    async fn read_dms(&self) {
        let Some(brackets) = self.0.config.brackets.as_ref().filter(|b| b.dms) else {
            return;
        };
        let (Some(bridge_id), Ok(token)) = (&brackets.bridge_id, resolve(&brackets.token)) else {
            return;
        };
        let base = brackets.base.trim_end_matches('/');
        let Some(live) = self.live(base, &token).await else {
            return;
        };
        let now = self.0.clock.now();
        for tournament in live.tournaments {
            if tournament.feed.is_some() || !is_slug(&tournament.id) {
                continue;
            }
            let cursor = format!("dm:{}", tournament.id);
            let after = self.posted(&cursor);
            if tournament.last <= after {
                continue;
            }
            let url = format!("{base}/tournaments/{}/feed?after={after}", tournament.id);
            let feed = match self
                .0
                .http
                .get(url)
                .bearer_auth(token.as_str())
                .send()
                .await
            {
                Ok(response) if response.status().is_success() => {
                    response.json::<crate::feed::Feed>().await.ok()
                }
                _ => None,
            };
            let Some(feed) = feed else {
                continue;
            };
            let page = format!("{base}/t/{}", tournament.id);
            let mut last = after;
            for item in feed.items.iter().filter(|item| item.n > after) {
                last = last.max(item.n);
                if fresh(item, now) {
                    self.queue(&tournament.id, item, bridge_id, &page, now);
                }
            }
            self.set_posted(&cursor, last);
        }
    }

    fn queue(&self, tournament: &str, item: &Item, bridge_id: &str, page: &str, now: u64) {
        let Some(dm) = &item.dm else {
            return;
        };
        if dm.players.len() != 2 || !is_slug(&dm.set) || !is_match(&dm.ember_match) {
            return;
        }
        let Ok(db) = self.0.db.lock() else {
            return;
        };
        for (slot, player) in dm.players.iter().enumerate() {
            if !is_user(&player.discord) {
                continue;
            }
            let key = key(tournament, item, &dm.ember_match, &player.discord);
            let content = message(dm, slot, bridge_id, page);
            // A send whose answer was lost (a timeout, a 5xx) may have been
            // posted: Discord takes a repeat of its nonce as the same message.
            let body = json!({
                "content": content,
                "allowed_mentions": { "parse": [] },
                "nonce": nonce(&key),
                "enforce_nonce": true,
            });
            let test = player.test;
            let _ = db.execute(
                "INSERT OR IGNORE INTO dms (key, tournament, set_id, ember_match, user, body, state,
                     attempts, created_at, next_at, reported)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?8, ?9)",
                rusqlite::params![
                    key,
                    tournament,
                    dm.set,
                    dm.ember_match,
                    player.discord,
                    body.to_string(),
                    if test { "test" } else { "pending" },
                    now,
                    test,
                ],
            );
        }
    }

    /// Sends the messages that are due, one at a time.
    async fn send_dms(&self) {
        if !self.sends_dms() {
            return;
        }
        let now = self.0.clock.now();
        let due: Vec<(String, String, String, u64, u32)> = match self.0.db.lock() {
            Ok(db) => db
                .prepare(
                    "SELECT key, user, body, created_at, attempts FROM dms
                     WHERE state = 'pending' AND next_at <= ?1 ORDER BY next_at, created_at LIMIT ?2",
                )
                .and_then(|mut query| {
                    query
                        .query_map(rusqlite::params![now, BATCH], |row| {
                            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?))
                        })?
                        .collect()
                })
                .unwrap_or_default(),
            Err(_) => return,
        };
        let mut sent_one = false;
        for (key, user, body, created_at, attempts) in due {
            let now = self.0.clock.now();
            if created_at + STALE_SECS < now {
                self.settle(&key, "stale", Some("not sent in time"));
                continue;
            }
            if sent_one {
                tokio::time::sleep(SEND_GAP).await;
            }
            sent_one = true;
            let (why, after) = match self.send_dm(&user, &body).await {
                Outcome::Delivered => {
                    self.bot_sends();
                    self.settle(&key, "delivered", None);
                    continue;
                }
                Outcome::Refused(why) => {
                    self.bot_sends();
                    self.settle(&key, "refused", Some(&why));
                    continue;
                }
                Outcome::Retry(why, after) => (why, after),
                Outcome::Bot(why) => {
                    if !self.0.dms_warned.bot.swap(true, Ordering::Relaxed) {
                        eprintln!(
                            "ember-notifier: private match messages wait, the bot cannot send: {why}"
                        );
                    }
                    (why, 0)
                }
            };
            let wait = if after > 0 {
                after
            } else {
                (5 << attempts.min(3)).min(60)
            };
            // Discord is busy or away, or the bot cannot send: the others wait as long.
            if let Ok(db) = self.0.db.lock() {
                let _ = db.execute(
                    "UPDATE dms SET attempts = attempts + 1, last_error = ?2 WHERE key = ?1",
                    rusqlite::params![key, why],
                );
                let _ = db.execute(
                    "UPDATE dms SET next_at = MAX(next_at, ?1) WHERE state = 'pending'",
                    [now + wait],
                );
            }
            return;
        }
    }

    /// Discord answered about a player: the bot's token works, and a later
    /// failure of it is logged again.
    fn bot_sends(&self) {
        self.0.dms_warned.bot.store(false, Ordering::Relaxed);
    }

    /// The two calls a private message takes: open the player's DM channel,
    /// then post to it.
    async fn send_dm(&self, user: &str, body: &str) -> Outcome {
        let opened = match self.bot_request(Method::POST, "/users/@me/channels") {
            Ok(request) => request.json(&json!({ "recipient_id": user })).send().await,
            Err(why) => return Outcome::Bot(why),
        };
        let channel = match self.dm_answer(opened).await {
            Ok(answer) => match answer["id"].as_str() {
                Some(id) if is_user(id) => id.to_owned(),
                _ => return Outcome::Retry("no channel".into(), 0),
            },
            Err(outcome) => return outcome,
        };
        let sent = match self.bot_request(Method::POST, &format!("/channels/{channel}/messages")) {
            Ok(request) => {
                request
                    .header("content-type", "application/json")
                    .body(body.to_owned())
                    .send()
                    .await
            }
            Err(why) => return Outcome::Bot(why),
        };
        match self.dm_answer(sent).await {
            Ok(_) => Outcome::Delivered,
            Err(outcome) => outcome,
        }
    }

    /// Discord's answer as JSON, or what to do about it: a refusal keeps
    /// Discord's own code (50007: the player takes no messages from the bot);
    /// a 401 is the bot's token, not the player.
    async fn dm_answer(&self, sent: reqwest::Result<reqwest::Response>) -> Result<Value, Outcome> {
        let Ok(response) = sent else {
            return Err(Outcome::Retry("unreachable".into(), 0));
        };
        let status = response.status().as_u16();
        let after = retry_delay(
            response.headers(),
            Reset::After("x-ratelimit-reset-after"),
            self.0.clock.now(),
        );
        let body = response.json::<Value>().await.unwrap_or(Value::Null);
        match status {
            200..=299 => Ok(body),
            401 => Err(Outcome::Bot(format!("status {status}"))),
            400 | 403 | 404 => Err(Outcome::Refused(match body["code"].as_u64() {
                Some(code) => format!("status {status}, code {code}"),
                None => format!("status {status}"),
            })),
            _ => Err(Outcome::Retry(format!("status {status}"), after)),
        }
    }

    fn settle(&self, key: &str, state: &str, why: Option<&str>) {
        if let Ok(db) = self.0.db.lock() {
            let _ = db.execute(
                "UPDATE dms SET state = ?2, attempts = attempts + 1, last_error = COALESCE(?3, last_error)
                 WHERE key = ?1",
                rusqlite::params![key, state, why],
            );
        }
    }

    /// Tells the site how each finished message went, per set and match, so
    /// its desk shows a player who was not reached. A failed report is sent
    /// again next round.
    async fn report_dms(&self) {
        let Some(brackets) = self.0.config.brackets.as_ref().filter(|b| b.dms) else {
            return;
        };
        let Ok(token) = resolve(&brackets.token) else {
            return;
        };
        let done: Vec<(String, String, String, String, String, String)> = match self.0.db.lock() {
            Ok(db) => db
                .prepare(
                    "SELECT key, tournament, set_id, ember_match, user, state FROM dms
                     WHERE reported = 0 AND state IN ('delivered', 'refused', 'stale')
                     ORDER BY tournament, set_id, ember_match",
                )
                .and_then(|mut query| {
                    query
                        .query_map([], |row| {
                            Ok((
                                row.get(0)?,
                                row.get(1)?,
                                row.get(2)?,
                                row.get(3)?,
                                row.get(4)?,
                                row.get(5)?,
                            ))
                        })?
                        .collect()
                })
                .unwrap_or_default(),
            Err(_) => return,
        };
        let base = brackets.base.trim_end_matches('/');
        let mut rest = done.as_slice();
        while let Some((_, tournament, set, ember_match, _, _)) = rest.first() {
            let count = rest
                .iter()
                .take_while(|row| (&row.1, &row.2, &row.3) == (tournament, set, ember_match))
                .count();
            let (group, after) = rest.split_at(count);
            rest = after;
            let players: Vec<Value> = group
                .iter()
                .map(|row| json!({ "discord": row.4, "state": row.5 }))
                .collect();
            let sent = self
                .0
                .http
                .post(format!("{base}/tournaments/{tournament}/sets/{set}/dms"))
                .bearer_auth(token.as_str())
                .json(&json!({ "ember_match": ember_match, "players": players }))
                .send()
                .await;
            // The site took it, or will never take it (a tournament or set
            // gone, a report it cannot read). The rest is sent again next
            // round: a 401 or 403 is the notifier's token, which an operator
            // fixes, so the results are kept until then.
            let status = sent.map_or(0, |response| response.status().as_u16());
            if matches!(status, 401 | 403) {
                if !self.0.dms_warned.site.swap(true, Ordering::Relaxed) {
                    eprintln!(
                        "ember-notifier: the bracket site refused the private message report (status {status}); check brackets.token"
                    );
                }
                // It refuses the others as well: they wait for the next round.
                return;
            } else if (200..300).contains(&status) {
                self.0.dms_warned.site.store(false, Ordering::Relaxed);
            }
            let settled = (200..300).contains(&status)
                || ((400..500).contains(&status) && !matches!(status, 401 | 403 | 408 | 429));
            if settled && let Ok(db) = self.0.db.lock() {
                for row in group {
                    let _ = db.execute("UPDATE dms SET reported = 1 WHERE key = ?1", [&row.0]);
                }
            }
        }
    }
}

/// A row's key: a set going live or a new attempt by its match, an organizer's call by its item.
fn key(tournament: &str, item: &Item, ember_match: &str, user: &str) -> String {
    if item.kind == "call" {
        format!("{tournament}:n{}:{user}", item.n)
    } else {
        format!("{tournament}:{ember_match}:{user}")
    }
}

/// A row's nonce for Discord, at most 25 characters: the same for every
/// try of one message, a different one for each message.
fn nonce(key: &str) -> String {
    // FNV-1a, 64 bits.
    let hash = key.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3)
    });
    format!("{hash:016x}")
}

/// An item read late (after a long stop, or with the setting just turned on) gets no message.
fn fresh(item: &Item, now: u64) -> bool {
    item.at
        .as_deref()
        .and_then(unix)
        .is_none_or(|at| at >= now as i64 - FRESH_SECS)
}

/// The message to the player in `slot`: the event, the round, the opponent
/// and how to play.
fn message(dm: &Dm, slot: usize, bridge_id: &str, page: &str) -> String {
    let you = escape_markdown(&dm.players[slot].name);
    let opponent = escape_markdown(&dm.players[1 - slot].name);
    let event = if dm.title.is_empty() {
        String::new()
    } else {
        format!(" in **{}**", escape_markdown(&dm.title))
    };
    format!(
        "Your set{event} is ready: **{}**\n**{you}** vs **{opponent}**\nPlay in Ember: {}\nOr in Ember: Tournaments > My matches > Play.\nTournament page: <{page}>",
        escape_markdown(&dm.round_label),
        ember_protocol::play::play_url(bridge_id, &dm.ember_match),
    )
}

/// A site ID that is safe in a URL path.
fn is_slug(id: &str) -> bool {
    (1..=100).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// An Ember match ID as the site keeps it.
fn is_match(id: &str) -> bool {
    id.strip_prefix("emt_").is_some_and(|rest| {
        (1..=64).contains(&rest.len())
            && rest
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dm() -> Dm {
        serde_json::from_value(dm_json()).unwrap()
    }

    fn dm_json() -> Value {
        json!({
            "set": "r1-1", "ember_match": "emt_abc-1", "title": "Friday *Cup*", "round_label": "Semifinals",
            "players": [
                { "discord": "274220342558756145", "name": "Ryu_Main" },
                { "discord": "80351110224678912", "name": "Ken", "test": true },
            ],
        })
    }

    fn item(n: u64, kind: &str, at: &str) -> Item {
        serde_json::from_value(
            json!({ "n": n, "kind": kind, "text": "x", "at": at, "dm": dm_json() }),
        )
        .unwrap()
    }

    #[test]
    fn a_message_names_the_event_round_opponent_and_how_to_play() {
        assert_eq!(
            message(&dm(), 0, "brg_1", "https://brackets.example/t/cup"),
            "Your set in **Friday \\*Cup\\*** is ready: **Semifinals**\n**Ryu\\_Main** vs **Ken**\n\
             Play in Ember: https://embernetplay.link/m#brg_1/emt_abc-1\n\
             Or in Ember: Tournaments > My matches > Play.\n\
             Tournament page: <https://brackets.example/t/cup>"
        );
        assert!(message(&dm(), 1, "brg_1", "p").starts_with(
            "Your set in **Friday \\*Cup\\*** is ready: **Semifinals**\n**Ken** vs **Ryu\\_Main**\n"
        ));
    }

    #[test]
    fn a_set_going_live_or_a_new_attempt_is_keyed_by_its_match_and_a_call_by_its_item() {
        let at = "2026-12-05T18:00:00.000Z";
        assert_eq!(
            key("cup", &item(4, "set_live", at), "emt_1", "42"),
            "cup:emt_1:42"
        );
        assert_eq!(key("cup", &item(9, "call", at), "emt_1", "42"), "cup:n9:42");
        assert_eq!(
            key("cup", &item(12, "rematch", at), "emt_2", "42"),
            "cup:emt_2:42"
        );
    }

    #[test]
    fn a_nonce_is_short_and_one_per_message() {
        let one = nonce("cup:emt_abc-1:274220342558756145");
        assert_eq!(one, nonce("cup:emt_abc-1:274220342558756145"));
        assert_ne!(one, nonce("cup:emt_abc-1:80351110224678912"));
        assert!(one.len() <= 25);
    }

    #[test]
    fn an_old_item_is_passed_over() {
        let now = unix("2026-12-05T18:00:00Z").unwrap() as u64;
        assert!(fresh(&item(1, "set_live", "2026-12-05T17:46:00.000Z"), now));
        assert!(!fresh(
            &item(1, "set_live", "2026-12-05T17:44:00.000Z"),
            now
        ));
    }

    #[test]
    fn only_safe_ids_reach_a_url() {
        assert!(is_slug("r1-1") && is_slug("weekly_2"));
        assert!(!is_slug("../admin") && !is_slug("a/b") && !is_slug(""));
        assert!(is_match("emt_abc-1"));
        assert!(!is_match("emt_") && !is_match("emt_a/b") && !is_match("abc"));
    }
}
