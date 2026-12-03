//! Organizer alerts (a player's problem report, `alert` feed items only the
//! bot reads): a private message to each organizer of the event, sent and
//! retried with the players' set messages (`dms.rs`), with buttons to call
//! the set again, hold it or mark it handled.
//!
//! The first organizer to press wins: a claim in the database, taken under
//! its lock, decides, and a second press is told who handled it. The
//! winner's own message changes with the press; every other organizer's is
//! edited to say who did what, without buttons. A site action that fails
//! gives the claim back.
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
};
use ember_discord_look::{
    alert::{Action, Alert, State, alert_dm},
    text::{t, tf},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    Notifier,
    feed::is_user,
    interactions::{Interaction, json_response},
};

const MESSAGE: u8 = 4;
const DEFERRED_UPDATE: u8 = 6;
const UPDATE_MESSAGE: u8 = 7;
const EPHEMERAL: u64 = 64;

/// An alert as the site's feed gives it (`server/bracket-site/src/live.ts`).
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct SiteAlert {
    pub(crate) id: String,
    pub(crate) set: String,
    pub(crate) round_label: String,
    pub(crate) players: [String; 2],
    #[serde(default)]
    pub(crate) from: Option<String>,
    #[serde(default)]
    pub(crate) text: Option<String>,
    /// The event's organizers, by Discord user ID.
    #[serde(default)]
    pub(crate) organizers: Vec<String>,
}

/// `al:<action>:<tournament>:<alert>`.
pub(crate) fn alert_pressed(custom_id: &str) -> Option<(Action, &str, &str)> {
    let mut parts = custom_id.strip_prefix("al:")?.split(':');
    let (action, tournament, alert) = (parts.next()?, parts.next()?, parts.next()?);
    (parts.next().is_none() && plain(tournament) && plain(alert))
        .then_some(())
        .and(Action::from_id(action).map(|action| (action, tournament, alert)))
}

fn plain(text: &str) -> bool {
    (1..=64).contains(&text.len())
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn press_id(action: Action, tournament: &str, alert: &str) -> String {
    format!("al:{}:{tournament}:{alert}", action.id())
}

/// The message an organizer's row holds: `{tournament}:alert:{id}:{user}`.
fn alert_key(tournament: &str, alert: &str, user: &str) -> String {
    format!("{tournament}:alert:{alert}:{user}")
}

/// One organizer's message.
fn render(
    tournament: &str,
    title: &str,
    alert: &SiteAlert,
    desk: &str,
    handled: Option<(&str, Action)>,
) -> Value {
    let shown = Alert {
        lang: "en",
        event: if title.is_empty() { "Ember" } else { title },
        round: &alert.round_label,
        players: [&alert.players[0], &alert.players[1]],
        from: alert.from.as_deref(),
        text: alert.text.as_deref(),
        desk,
    };
    let id = |action: Action| press_id(action, tournament, &alert.id);
    let state = match handled {
        Some((by, action)) => State::Handled { by, action },
        None => State::Open(&id),
    };
    alert_dm(&shown, &state)
}

/// The alerts table, made with the rest of the schema.
pub(crate) const SCHEMA: &str = "CREATE TABLE IF NOT EXISTS alerts (key TEXT PRIMARY KEY,
    tournament TEXT NOT NULL, alert TEXT NOT NULL, title TEXT NOT NULL, desk TEXT NOT NULL,
    handled_by TEXT, handled_name TEXT, action TEXT);";

/// Who took an alert first, by name, when someone did.
fn claim(db: &Connection, key: &str, user: &str, name: &str, action: Action) -> Result<(), String> {
    let won = db
        .execute(
            "UPDATE alerts SET handled_by = ?2, handled_name = ?3, action = ?4 WHERE key = ?1 AND handled_by IS NULL",
            params![key, user, name, action.id()],
        )
        .unwrap_or(0)
        == 1;
    if won {
        return Ok(());
    }
    Err(db
        .query_row(
            "SELECT handled_name FROM alerts WHERE key = ?1",
            [key],
            |row| row.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .unwrap_or_default())
}

impl Notifier {
    /// An `alert` feed item: one message per organizer, sent with the
    /// players' messages.
    pub(crate) fn queue_alert(
        &self,
        tournament: &str,
        title: &str,
        alert: &SiteAlert,
        desk: &str,
        now: u64,
    ) {
        if !plain(&alert.id) {
            return;
        }
        let Ok(db) = self.0.db.lock() else {
            return;
        };
        let key = format!("{tournament}:{}", alert.id);
        let saved = serde_json::to_string(alert).unwrap_or_default();
        let fresh = db
            .execute(
                "INSERT OR IGNORE INTO alerts (key, tournament, alert, title, desk) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![key, tournament, saved, title, desk],
            )
            .unwrap_or(0)
            == 1;
        if !fresh {
            return;
        }
        let body = render(tournament, title, alert, desk, None).to_string();
        for organizer in alert
            .organizers
            .iter()
            .filter(|user| is_user(user))
            .take(25)
        {
            let _ = db.execute(
                "INSERT OR IGNORE INTO dms (key, tournament, set_id, ember_match, user, body, state,
                     attempts, created_at, next_at, reported)
                 VALUES (?1, ?2, ?3, '', ?4, ?5, 'pending', 0, ?6, ?6, 1)",
                params![
                    alert_key(tournament, &alert.id, organizer),
                    tournament,
                    format!("alert:{}", alert.id),
                    organizer,
                    body,
                    now
                ],
            );
        }
    }

    /// A button on an organizer's alert.
    pub(crate) fn alert_press(&self, interaction: Interaction) -> Response {
        let custom_id = interaction
            .data
            .as_ref()
            .map(|data| data.custom_id.clone())
            .unwrap_or_default();
        let (Some((action, tournament, id)), Some(user), true) = (
            alert_pressed(&custom_id),
            interaction.sender().cloned(),
            interaction.token_valid(),
        ) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let lang = ember_discord_look::text::catalog_for(&interaction.locale);
        let private = |text: &str| {
            json_response(
                json!({ "type": MESSAGE, "data": { "content": text, "flags": EPHEMERAL } }),
            )
        };
        let key = format!("{tournament}:{id}");
        let name = user
            .global_name
            .clone()
            .filter(|name| !name.is_empty())
            .unwrap_or(user.username.clone());
        let found = {
            let Ok(db) = self.0.db.lock() else {
                return private(t(lang, "bot.busy"));
            };
            let row: Option<(String, String, String)> = db
                .query_row(
                    "SELECT alert, title, desk FROM alerts WHERE key = ?1",
                    [&key],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()
                .ok()
                .flatten();
            let Some((alert, title, desk)) = row.and_then(|(alert, title, desk)| {
                Some((serde_json::from_str::<SiteAlert>(&alert).ok()?, title, desk))
            }) else {
                return private(t(lang, "bot.busy"));
            };
            if !alert.organizers.contains(&user.id) {
                return private(t(lang, "bot.alert.not_yours"));
            }
            if let Err(by) = claim(&db, &key, &user.id, &name, action) {
                return private(&tf(
                    lang,
                    "bot.alert.already",
                    &[&crate::format::escape_markdown(&by)],
                ));
            }
            (alert, title, desk)
        };
        let (alert, title, desk) = found;
        let tournament = tournament.to_owned();
        let handled = render(&tournament, &title, &alert, &desk, Some((&name, action)));
        if action == Action::Done {
            self.tell_others(&tournament, &alert, &user.id, &handled);
            return json_response(json!({ "type": UPDATE_MESSAGE, "data": handled }));
        }
        let (path, body) = match action {
            Action::Call => (format!("/sets/{}/call", alert.set), json!({})),
            _ => (format!("/sets/{}/hold", alert.set), json!({ "held": true })),
        };
        let this = self.clone();
        let token = interaction.token;
        tokio::spawn(async move {
            match this
                .press_site(lang, &tournament, &path, &user.id, body)
                .await
            {
                Ok(_) => {
                    this.tell_others(&tournament, &alert, &user.id, &handled);
                    this.edit_original_with(&token, handled).await;
                }
                Err(why) => {
                    // Not done: someone may take it again.
                    if let Ok(db) = this.0.db.lock() {
                        let _ = db.execute(
                            "UPDATE alerts SET handled_by = NULL, handled_name = NULL, action = NULL WHERE key = ?1",
                            [&key],
                        );
                    }
                    this.tell(&token, &why).await;
                }
            }
        });
        json_response(json!({ "type": DEFERRED_UPDATE }))
    }

    /// Edits every other organizer's message to the handled one.
    fn tell_others(&self, tournament: &str, alert: &SiteAlert, presser: &str, handled: &Value) {
        let Ok(db) = self.0.db.lock() else {
            return;
        };
        let now = self.0.clock.now();
        let body = handled.to_string();
        for organizer in alert
            .organizers
            .iter()
            .filter(|user| is_user(user) && *user != presser)
        {
            let original = alert_key(tournament, &alert.id, organizer);
            let _ = db.execute(
                "INSERT OR IGNORE INTO dms (key, tournament, set_id, ember_match, user, body, state,
                     attempts, created_at, next_at, reported, edits)
                 VALUES (?1, ?2, ?3, '', ?4, ?5, 'pending', 0, ?6, ?6, 1, ?7)",
                params![
                    format!("{original}:handled"),
                    tournament,
                    format!("alert:{}", alert.id),
                    organizer,
                    body,
                    now,
                    original
                ],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_press_names_its_action_tournament_and_alert() {
        assert_eq!(
            alert_pressed("al:hold:cup:problem-r1-1-1765000000000"),
            Some((Action::Hold, "cup", "problem-r1-1-1765000000000"))
        );
        assert_eq!(alert_pressed("al:ban:cup:a"), None);
        assert_eq!(alert_pressed("al:done:cup"), None);
        assert_eq!(alert_pressed("al:done:../x:a"), None);
        assert_eq!(alert_pressed("dm:ready:cup:r1-1"), None);
    }

    #[test]
    fn the_first_claim_wins_and_the_second_learns_who() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db.execute(
            "INSERT INTO alerts (key, tournament, alert, title, desk) VALUES ('cup:a', 'cup', '{}', 'Cup', 'd')",
            [],
        )
        .unwrap();
        assert_eq!(claim(&db, "cup:a", "1", "Kai", Action::Call), Ok(()));
        assert_eq!(
            claim(&db, "cup:a", "2", "Rin", Action::Done),
            Err("Kai".into())
        );
        assert_eq!(
            claim(&db, "cup:a", "1", "Kai", Action::Hold),
            Err("Kai".into()),
            "not twice either"
        );
    }
}
