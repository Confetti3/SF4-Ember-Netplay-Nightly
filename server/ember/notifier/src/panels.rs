//! The sign-up and check-in panels (`ember_discord_look::panel`) in each
//! channel an event's news goes to, with `brackets.board` and the bot's
//! token. The bot posts them: a channel webhook no application owns cannot
//! carry buttons that act. Its channel is the webhook's own, which Discord
//! says when asked for the webhook.
//!
//! A sign-up panel is posted when sign-ups open, edited when the entrants
//! change, and edited a last time when they close; the check-in panel is
//! posted when check-in opens (its text pings the players still missing),
//! edited as they check in, and a last time at the start. The buttons are
//! `/tournament`'s (`tournament.rs`), which act as the presser.
//!
//! A bot Discord keeps out of the channel (403: no Send Messages or Embed
//! Links there) is logged once per event and reported to the site, whose
//! desk shows it; a later post that goes clears it.
use std::time::Duration;

use ember_discord_look::panel::{CheckIn, SignUps, check_in_panel, check_in_pings, sign_up_panel};
use reqwest::Method;
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    Notifier,
    config::resolve,
    feed::{Listed, Live, is_shared, is_user, own_channel, unix},
};

pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS panels (
    tournament TEXT NOT NULL, channel TEXT NOT NULL, kind TEXT NOT NULL, channel_id TEXT NOT NULL,
    message TEXT NOT NULL, body TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tournament, channel, kind));
CREATE TABLE IF NOT EXISTS panel_problems (tournament TEXT PRIMARY KEY, problem TEXT NOT NULL);";

/// The problem the desk is told of.
const CANNOT_POST: &str = "Ember bot can't post in this channel: it needs View Channel, Send Messages and Embed Links there";

/// A tournament as the site shows it to anyone.
#[derive(Deserialize)]
struct Shown {
    title: String,
    state: String,
    #[serde(default)]
    format: String,
    games_to_win: u32,
    #[serde(default)]
    cap: Option<u32>,
    #[serde(default)]
    starts_at: Option<String>,
    #[serde(default)]
    check_in: bool,
    #[serde(default)]
    entrants: Vec<Entrant>,
}

#[derive(Deserialize)]
struct Entrant {
    discord: String,
    name: String,
    #[serde(default)]
    checked_in: bool,
}

/// How a post or an edit went.
enum Sent {
    Done(Option<String>),
    /// The bot may not post there.
    Kept(String),
    /// The message is gone.
    Gone,
    Failed,
}

impl Notifier {
    /// Whether the notifier keeps panels: a board, and the bot's token.
    fn keeps_panels(&self) -> bool {
        self.0.config.brackets.as_ref().is_some_and(|b| b.board)
            && self
                .0
                .config
                .discord
                .as_ref()
                .and_then(|d| d.interactions.as_ref())
                .is_some_and(|i| i.bot_token.is_some())
    }

    /// One round: each listed tournament's panels, as its state wants them.
    pub(crate) async fn update_panels(&self, base: &str, live: &Live) {
        if !self.keeps_panels() {
            return;
        }
        for tournament in live.tournaments.iter().filter(|each| each.feed.is_none()) {
            self.update_panels_of(base, tournament).await;
        }
    }

    /// The panels of the tournament `id` now, after a press changed it.
    pub(crate) async fn refresh_panels(&self, id: &str) {
        let Some(brackets) = self
            .0
            .config
            .brackets
            .as_ref()
            .filter(|_| self.keeps_panels())
        else {
            return;
        };
        let base = brackets.base.trim_end_matches('/').to_owned();
        let Ok(token) = resolve(&brackets.token) else {
            return;
        };
        let Some(live) = self.live(&base, &token).await else {
            return;
        };
        if let Some(tournament) = live.tournaments.iter().find(|each| each.id == id) {
            self.update_panels_of(&base, tournament).await;
        }
    }

    async fn update_panels_of(&self, base: &str, tournament: &Listed) {
        let id = tournament.id.as_str();
        let open = matches!(tournament.state.as_str(), "sign_ups" | "check_in");
        if !is_slug(id) || (!open && !self.has_open_panel(id)) {
            return;
        }
        let Some(shown) = self.shown(base, id).await else {
            return;
        };
        let page = format!("{base}/t/{id}");
        let mut channels: Vec<(&str, String)> = Vec::new();
        if let Some(url) = &self.0.discord_url {
            channels.push(("main", url.as_str().to_owned()));
        }
        let shared = self.0.discord_url.as_deref().map(|url| url.as_str());
        let brackets = self.0.config.brackets.as_ref().expect("keeps panels");
        if let Some(url) = tournament
            .webhook
            .as_deref()
            .filter(|url| !is_shared(url, shared))
            .and_then(|url| own_channel(&brackets.webhooks, url))
        {
            channels.push(("hook", url));
        }
        let starts_at = shown
            .starts_at
            .as_deref()
            .and_then(unix)
            .map(|at| at as u64);
        let sign_ups = SignUps {
            lang: "en".into(),
            title: shown.title.clone(),
            format: shown.format.clone(),
            games_to_win: shown.games_to_win,
            starts_at,
            entrants: shown.entrants.iter().map(|e| e.name.clone()).collect(),
            cap: shown.cap,
            check_in: shown.check_in,
            open: shown.state == "sign_ups",
            page: page.clone(),
            sign_up: format!("tournament:signup:{id}"),
            leave: format!("tournament:leave:{id}"),
        };
        let missing: Vec<&Entrant> = shown.entrants.iter().filter(|e| !e.checked_in).collect();
        let check_in = CheckIn {
            lang: "en".into(),
            title: shown.title.clone(),
            starts_at,
            checked_in: (shown.entrants.len() - missing.len()) as u32,
            total: shown.entrants.len() as u32,
            missing: missing.iter().map(|e| e.name.clone()).collect(),
            open: shown.state == "check_in",
            page,
            check_in: format!("tournament:checkin:{id}"),
        };
        let pings: Vec<String> = missing
            .iter()
            .map(|e| e.discord.clone())
            .filter(|user| is_user(user))
            .collect();
        let mut problem = None;
        let mut went = false;
        for (channel, url) in channels {
            // Sign-ups: posted while open, closed once past them.
            let wanted = [
                (
                    "signup",
                    shown.state == "sign_ups",
                    sign_up_panel(&sign_ups),
                ),
                (
                    "checkin",
                    shown.state == "check_in",
                    check_in_panel(&check_in),
                ),
            ];
            for (kind, posts, body) in wanted {
                match self
                    .keep_panel(id, channel, &url, kind, posts, body, &pings, check_in.open)
                    .await
                {
                    Some(Ok(())) => went = true,
                    Some(Err(why)) => problem = Some(why),
                    None => {}
                }
            }
        }
        match problem {
            Some(why) => self.report_problem(base, id, Some(&why)).await,
            None if went => self.report_problem(base, id, None).await,
            None => {}
        }
    }

    /// One panel in one channel: posted, edited or closed as needed. None
    /// when nothing was sent; else whether Discord let the bot post.
    #[allow(clippy::too_many_arguments)]
    async fn keep_panel(
        &self,
        id: &str,
        channel: &str,
        url: &str,
        kind: &str,
        posts: bool,
        mut body: Value,
        pings: &[String],
        open: bool,
    ) -> Option<Result<(), String>> {
        let kept = self.panel_row(id, channel, kind);
        let (channel_id, message) = match &kept {
            Some((_, _, _, true)) => return None,
            Some((channel_id, message, before, false)) => {
                if before == &body.to_string() {
                    return None;
                }
                (channel_id.clone(), Some(message.clone()))
            }
            None if posts => (self.channel_of(url).await?, None),
            None => return None,
        };
        let closing = !posts;
        if kind == "checkin" && closing {
            // The pings' text goes with the panel once it closed.
            body["content"] = check_in_pings("en", false, &[])["content"].clone();
        }
        let shown = body.to_string();
        let sent = match &message {
            Some(message) => {
                self.bot_send(
                    Method::PATCH,
                    &format!("/channels/{channel_id}/messages/{message}"),
                    &body,
                )
                .await
            }
            None => {
                let mut first = body.clone();
                if kind == "checkin" {
                    let text = check_in_pings("en", open, pings);
                    first["content"] = text["content"].clone();
                    first["allowed_mentions"] = text["allowed_mentions"].clone();
                }
                self.bot_send(
                    Method::POST,
                    &format!("/channels/{channel_id}/messages"),
                    &first,
                )
                .await
            }
        };
        match sent {
            Sent::Done(posted) => {
                let message = posted.or(message)?;
                self.set_panel(id, channel, kind, &channel_id, &message, &shown, closing);
                Some(Ok(()))
            }
            Sent::Gone => {
                // Deleted in Discord: posted again while open, else let go.
                self.drop_panel(id, channel, kind);
                None
            }
            Sent::Kept(why) => {
                eprintln!(
                    "ember-notifier: the bot cannot post the {kind} panel of {id} in channel {channel_id}: {why}; it needs View Channel, Send Messages and Embed Links there"
                );
                Some(Err(why))
            }
            Sent::Failed => None,
        }
    }

    async fn bot_send(&self, method: Method, path: &str, body: &Value) -> Sent {
        let Ok(request) = self.bot_request(method, path) else {
            return Sent::Failed;
        };
        let Ok(response) = request
            .json(body)
            .timeout(Duration::from_secs(15))
            .send()
            .await
        else {
            return Sent::Failed;
        };
        let status = response.status().as_u16();
        let answer: Value = response.json().await.unwrap_or(Value::Null);
        match status {
            200..=299 => Sent::Done(
                answer["id"]
                    .as_str()
                    .filter(|id| is_user(id))
                    .map(str::to_owned),
            ),
            403 => Sent::Kept(match answer["code"].as_u64() {
                Some(code) => format!("Discord refused it (403, code {code})"),
                None => "Discord refused it (403)".into(),
            }),
            404 => Sent::Gone,
            _ => Sent::Failed,
        }
    }

    /// The channel a webhook posts in, as Discord says.
    async fn channel_of(&self, url: &str) -> Option<String> {
        // The URL holds the webhook's token: it is never logged.
        let answer: Value = self.0.http.get(url).send().await.ok()?.json().await.ok()?;
        answer["channel_id"]
            .as_str()
            .filter(|id| is_user(id))
            .map(str::to_owned)
    }

    async fn shown(&self, base: &str, id: &str) -> Option<Shown> {
        let response = self
            .0
            .http
            .get(format!("{base}/tournaments/{id}"))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        response.json().await.ok()
    }

    /// Tells the site why the bot cannot post, or that it can again; only
    /// when that changed.
    async fn report_problem(&self, base: &str, id: &str, why: Option<&str>) {
        let before = self.0.db.lock().ok().and_then(|db| {
            db.query_row(
                "SELECT problem FROM panel_problems WHERE tournament = ?1",
                [id],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .ok()
            .flatten()
        });
        if before.is_some() == why.is_some() {
            return;
        }
        let Some(brackets) = &self.0.config.brackets else {
            return;
        };
        let Ok(token) = resolve(&brackets.token) else {
            return;
        };
        let problem = why.map(|_| CANNOT_POST);
        let told = self
            .0
            .http
            .put(format!("{base}/tournaments/{id}/discord-problem"))
            .bearer_auth(token.as_str())
            .json(&json!({ "problem": problem }))
            .send()
            .await
            .is_ok_and(|answer| answer.status().is_success());
        if told && let Ok(db) = self.0.db.lock() {
            let _ = match problem {
                Some(problem) => db.execute(
                    "INSERT OR REPLACE INTO panel_problems (tournament, problem) VALUES (?1, ?2)",
                    [id, problem],
                ),
                None => db.execute("DELETE FROM panel_problems WHERE tournament = ?1", [id]),
            };
        }
    }

    fn has_open_panel(&self, id: &str) -> bool {
        self.0.db.lock().ok().is_some_and(|db| {
            db.query_row(
                "SELECT EXISTS (SELECT 1 FROM panels WHERE tournament = ?1 AND closed = 0)",
                [id],
                |row| row.get(0),
            )
            .unwrap_or(false)
        })
    }

    fn panel_row(
        &self,
        id: &str,
        channel: &str,
        kind: &str,
    ) -> Option<(String, String, String, bool)> {
        let db = self.0.db.lock().ok()?;
        db.query_row(
            "SELECT channel_id, message, body, closed FROM panels WHERE tournament = ?1 AND channel = ?2 AND kind = ?3",
            [id, channel, kind],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .ok()
        .flatten()
    }

    #[allow(clippy::too_many_arguments)]
    fn set_panel(
        &self,
        id: &str,
        channel: &str,
        kind: &str,
        channel_id: &str,
        message: &str,
        body: &str,
        closed: bool,
    ) {
        if let Ok(db) = self.0.db.lock() {
            let _ = db.execute(
                "INSERT OR REPLACE INTO panels (tournament, channel, kind, channel_id, message, body, closed)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                rusqlite::params![id, channel, kind, channel_id, message, body, closed],
            );
        }
    }

    fn drop_panel(&self, id: &str, channel: &str, kind: &str) {
        if let Ok(db) = self.0.db.lock() {
            let _ = db.execute(
                "DELETE FROM panels WHERE tournament = ?1 AND channel = ?2 AND kind = ?3",
                [id, channel, kind],
            );
        }
    }
}

/// A site ID that is safe in a URL path.
fn is_slug(id: &str) -> bool {
    (1..=100).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}
