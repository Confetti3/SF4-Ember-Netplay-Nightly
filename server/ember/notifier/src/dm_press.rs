//! Presses on a player's set message (`dms.rs`): Ready tells the bracket
//! site and greys the button in the same message; Problem opens a short
//! form whose text the site turns into an alert for the organizers.
//!
//! Discord signs each interaction, so the user in it is who pressed; the
//! site checks that user plays the set.
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
};
use ember_discord_look::{
    dm::{Stage, problem_modal},
    text::{catalog_for, t, tf},
};
use reqwest::Method;
use serde_json::{Value, json};

use crate::{
    Notifier,
    config::resolve,
    dms::{latest_dm, render},
    format::escape_markdown,
    interactions::{Interaction, json_response},
};

const DEFERRED_MESSAGE: u8 = 5;
const DEFERRED_UPDATE: u8 = 6;
const MODAL: u8 = 9;
const EPHEMERAL: u64 = 64;

/// What a press asks, of which tournament and set: `dm:<what>:<tournament>:<set>`.
pub(crate) fn pressed(custom_id: &str) -> Option<(&str, &str, &str)> {
    let mut parts = custom_id.strip_prefix("dm:")?.split(':');
    let (what, tournament, set) = (parts.next()?, parts.next()?, parts.next()?);
    let plain = |text: &str| {
        (1..=64).contains(&text.len())
            && text
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    };
    (parts.next().is_none()
        && matches!(what, "ready" | "problem")
        && plain(tournament)
        && plain(set))
    .then_some((what, tournament, set))
}

impl Notifier {
    /// A button on a set message.
    pub(crate) fn dm_press(&self, interaction: Interaction) -> Response {
        let custom_id = interaction
            .data
            .as_ref()
            .map(|data| data.custom_id.clone())
            .unwrap_or_default();
        let (Some((what, tournament, set)), Some(user), true) = (
            pressed(&custom_id),
            interaction.sender().map(|user| user.id.clone()),
            interaction.token_valid(),
        ) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let lang = catalog_for(&interaction.locale);
        if what == "problem" {
            return json_response(
                json!({ "type": MODAL, "data": problem_modal(lang, &custom_id) }),
            );
        }
        let (tournament, set) = (tournament.to_owned(), set.to_owned());
        let this = self.clone();
        let token = interaction.token;
        tokio::spawn(async move {
            match this
                .press_site(
                    lang,
                    &tournament,
                    &format!("/sets/{set}/ready"),
                    &user,
                    json!({}),
                )
                .await
            {
                Ok(_) => {
                    if let Some(message) = this.ready_message(&tournament, &set, &user) {
                        this.edit_original_with(&token, message).await;
                    }
                }
                Err(why) => this.tell(&token, &why).await,
            }
        });
        // The message is edited once the site has answered.
        json_response(json!({ "type": DEFERRED_UPDATE }))
    }

    /// The Problem form, sent.
    pub(crate) fn dm_problem(&self, interaction: Interaction) -> Response {
        let data = interaction.data.as_ref();
        let custom_id = data.map(|data| data.custom_id.clone()).unwrap_or_default();
        let said = data.and_then(|data| form_text(&data.components));
        let (Some(("problem", tournament, set)), Some(user), Some(said), true) = (
            pressed(&custom_id),
            interaction.sender().map(|user| user.id.clone()),
            said,
            interaction.token_valid(),
        ) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let lang = catalog_for(&interaction.locale);
        let (tournament, set) = (tournament.to_owned(), set.to_owned());
        let this = self.clone();
        let token = interaction.token;
        tokio::spawn(async move {
            let path = format!("/sets/{set}/problem");
            let text = match this
                .press_site(lang, &tournament, &path, &user, json!({ "text": said }))
                .await
            {
                Ok(_) => t(lang, "bot.dm.problem.sent").to_owned(),
                Err(why) => why,
            };
            this.edit_original_with(&token, json!({ "content": text }))
                .await;
        });
        json_response(json!({ "type": DEFERRED_MESSAGE, "data": { "flags": EPHEMERAL } }))
    }

    /// The player's message for the set, now ready.
    fn ready_message(&self, tournament: &str, set: &str, user: &str) -> Option<Value> {
        let brackets = self.0.config.brackets.as_ref()?;
        let bridge_id = brackets.bridge_id.as_deref()?;
        let page = format!("{}/t/{tournament}", brackets.base.trim_end_matches('/'));
        let db = self.0.db.lock().ok()?;
        let (dm, _) = latest_dm(&db, tournament, set, user)?;
        let slot = dm
            .players
            .iter()
            .position(|player| player.discord == user)?;
        Some(render(
            &dm,
            slot,
            tournament,
            bridge_id,
            &page,
            &Stage::Ready,
        ))
    }

    /// A private note to the presser.
    pub(crate) async fn tell(&self, token: &str, text: &str) {
        let _ = self
            .webhook(
                Method::POST,
                token,
                "",
                json!({ "content": text, "flags": EPHEMERAL }),
            )
            .await;
    }

    /// Asks the bracket site as the user who pressed: its answer, or what
    /// to tell them.
    pub(crate) async fn press_site(
        &self,
        lang: &str,
        tournament: &str,
        path: &str,
        user: &str,
        body: Value,
    ) -> Result<Value, String> {
        let busy = || t(lang, "bot.busy").to_owned();
        let brackets = self.0.config.brackets.as_ref().ok_or_else(busy)?;
        let token = resolve(&brackets.token).map_err(|_| busy())?;
        let url = format!(
            "{}/tournaments/{tournament}{path}",
            brackets.base.trim_end_matches('/')
        );
        let response = self
            .0
            .http
            .post(url)
            .bearer_auth(token.as_str())
            .header("x-discord-user", user)
            .json(&body)
            .send()
            .await
            .map_err(|_| busy())?;
        let status = response.status();
        let answer: Value = response.json().await.unwrap_or(Value::Null);
        if status.is_success() {
            Ok(answer)
        } else if status.is_server_error() {
            Err(busy())
        } else {
            let said = answer["error"]
                .as_str()
                .unwrap_or("the bracket site refused it");
            Err(tf(lang, "bot.dm.failed", &[&escape_markdown(said)]))
        }
    }
}

/// The text box's value in a submitted form.
fn form_text(rows: &[Value]) -> Option<String> {
    rows.iter()
        .flat_map(|row| row["components"].as_array().into_iter().flatten())
        .find(|each| each["custom_id"] == "text")
        .and_then(|each| each["value"].as_str())
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(|text| text.chars().take(300).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_press_names_what_tournament_and_set() {
        assert_eq!(pressed("dm:ready:cup:r1-1"), Some(("ready", "cup", "r1-1")));
        assert_eq!(
            pressed("dm:problem:cup:l2-1"),
            Some(("problem", "cup", "l2-1"))
        );
        assert_eq!(pressed("dm:ready:cup"), None);
        assert_eq!(pressed("dm:ready:cup:r1-1:x"), None);
        assert_eq!(pressed("dm:leave:cup:r1-1"), None);
        assert_eq!(pressed("dm:ready:../x:r1"), None);
        assert_eq!(pressed("tournament:signup:cup"), None);
    }

    #[test]
    fn the_form_text_is_trimmed_and_capped() {
        let rows = json!([{ "type": 1, "components": [{ "type": 4, "custom_id": "text", "value": "  lag  " }] }]);
        assert_eq!(form_text(rows.as_array().unwrap()), Some("lag".into()));
        let empty = json!([{ "type": 1, "components": [{ "type": 4, "custom_id": "text", "value": " " }] }]);
        assert_eq!(form_text(empty.as_array().unwrap()), None);
    }
}
