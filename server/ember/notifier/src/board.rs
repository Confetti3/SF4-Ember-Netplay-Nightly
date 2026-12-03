//! A tournament's board in each channel its news goes to (`brackets.board`):
//! one message per tournament and channel, posted once and then edited in
//! place each news round when the event changed (`server/ember/discord-look`).
//!
//! It is read from the site's public overlay (`GET /tournaments/<id>/overlay`),
//! whose `version` says whether anything changed. A channel webhook edits its
//! own messages, so no bot permission is needed; link buttons need
//! `with_components=true` on a webhook no application owns. A board someone
//! deleted is posted again.
use std::collections::HashMap;

use ember_discord_look::board::{Board, SetLine, board};
use reqwest::{Method, StatusCode};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::Value;

use crate::{
    Notifier,
    feed::{Live, is_shared, own_channel, unix},
};

#[derive(Deserialize)]
struct Overlay {
    version: String,
    tournament: Event,
    #[serde(default)]
    stream_set: Option<String>,
    #[serde(default)]
    set: Option<Set>,
    #[serde(default)]
    queue: Vec<Set>,
    #[serde(default)]
    bracket: Option<Bracket>,
    #[serde(default)]
    podium: Option<Vec<Place>>,
}

#[derive(Deserialize)]
struct Event {
    title: String,
    #[serde(default)]
    format: String,
    state: String,
    games_to_win: u32,
    #[serde(default)]
    starts_at: Option<String>,
    #[serde(default)]
    entrants: u32,
}

#[derive(Deserialize)]
struct Set {
    id: String,
    round_label: String,
    state: String,
    players: [Player; 2],
}

#[derive(Deserialize)]
struct Player {
    name: String,
    score: u32,
    winner: bool,
}

#[derive(Deserialize)]
struct Bracket {
    rounds: Vec<Round>,
}

#[derive(Deserialize)]
struct Round {
    sets: Vec<Set>,
}

#[derive(Deserialize)]
struct Place {
    place: u32,
    name: String,
}

/// Sets "Up next" and "Latest results" show at most.
const NEXT: usize = 6;
const RESULTS: usize = 5;

fn line(set: &Set) -> SetLine {
    SetLine {
        round: set.round_label.clone(),
        players: [set.players[0].name.clone(), set.players[1].name.clone()],
        scores: [set.players[0].score, set.players[1].score],
        winner: set.players.iter().position(|player| player.winner),
        review: set.state == "review",
        replay: None,
    }
}

/// The overlay as the board shows it.
fn to_board(overlay: &Overlay, page: String, now: u64, replays: &HashMap<String, String>) -> Board {
    let stream = overlay
        .stream_set
        .as_deref()
        .and_then(|id| overlay.set.as_ref().filter(|set| set.id == id));
    let on_stream = |set: &&Set| stream.is_some_and(|stream| stream.id == set.id);
    let all: Vec<&Set> = overlay
        .bracket
        .iter()
        .flat_map(|bracket| bracket.rounds.iter().flat_map(|round| round.sets.iter()))
        .collect();
    let playing = all
        .iter()
        .filter(|set| matches!(set.state.as_str(), "live" | "review") && !on_stream(set))
        .map(|set| line(set))
        .collect();
    let next = overlay
        .queue
        .iter()
        .filter(|set| set.state == "waiting" && !on_stream(set))
        .take(NEXT)
        .map(line)
        .collect();
    // The bracket's order: the latest rounds last, so newest first reversed.
    let results = all
        .iter()
        .rev()
        .filter(|set| set.state == "done")
        .take(RESULTS)
        .map(|set| SetLine {
            replay: replays.get(&set.id).cloned(),
            ..line(set)
        })
        .collect();
    let event = &overlay.tournament;
    Board {
        lang: "en".into(),
        title: event.title.clone(),
        state: event.state.clone(),
        format: event.format.clone(),
        games_to_win: event.games_to_win,
        entrants: event.entrants,
        starts_at: event
            .starts_at
            .as_deref()
            .and_then(unix)
            .map(|at| at as u64),
        stream: stream.map(line),
        playing,
        next,
        results,
        podium: overlay
            .podium
            .iter()
            .flatten()
            .map(|place| (place.place, place.name.clone()))
            .collect(),
        page,
        updated: now,
    }
}

/// A webhook URL with `tail` before its query, then `query`.
pub(crate) fn at(url: &str, tail: &str, query: &str) -> String {
    let (path, own) = url.split_once('?').unwrap_or((url, ""));
    let joined = [own, query]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("&");
    format!("{path}{tail}?{joined}")
}

impl Notifier {
    /// Each listed tournament's board, in the shared channel and in its own.
    pub(crate) async fn update_boards(&self, base: &str, live: &Live) {
        let Some(brackets) = &self.0.config.brackets else {
            return;
        };
        for tournament in live.tournaments.iter().filter(|each| each.feed.is_none()) {
            let id = tournament.id.as_str();
            if !(1..=100).contains(&id.len())
                || !id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                continue;
            }
            let mut channels: Vec<(&str, String)> = Vec::new();
            if let Some(url) = &self.0.discord_url {
                channels.push(("main", url.as_str().to_owned()));
            }
            let shared = self.0.discord_url.as_deref().map(|url| url.as_str());
            if let Some(url) = tournament
                .webhook
                .as_deref()
                .filter(|url| !is_shared(url, shared))
                .and_then(|url| own_channel(&brackets.webhooks, url))
            {
                channels.push(("hook", url));
            }
            if channels.is_empty() {
                continue;
            }
            let Some(overlay) = self.overlay(base, id).await else {
                continue;
            };
            let page = format!("{base}/t/{id}");
            let replays = self.replay_links(id);
            // A replay archived since is a change the overlay does not show.
            let version = format!("{}+{}", overlay.version, replays.len());
            let mut body = board(&to_board(&overlay, page, self.0.clock.now(), &replays));
            body["username"] = self
                .0
                .config
                .discord
                .as_ref()
                .map_or("Ember".into(), |d| d.username.clone().into());
            for (channel, url) in channels {
                let (message, kept_version) = self.board_row(id, channel).unzip();
                if kept_version.as_deref() == Some(version.as_str()) {
                    continue;
                }
                let kept = match message {
                    Some(message) => {
                        match self
                            .board_send(
                                Method::PATCH,
                                &at(
                                    &url,
                                    &format!("/messages/{message}"),
                                    "with_components=true",
                                ),
                                &body,
                            )
                            .await
                        {
                            Some(Ok(_)) => Some(message),
                            // Deleted in Discord: post a new one.
                            Some(Err(StatusCode::NOT_FOUND)) => self.board_post(&url, &body).await,
                            _ => None,
                        }
                    }
                    None => self.board_post(&url, &body).await,
                };
                if let Some(message) = kept {
                    self.set_board(id, channel, &message, &version);
                }
            }
        }
    }

    async fn overlay(&self, base: &str, id: &str) -> Option<Overlay> {
        let response = self
            .0
            .http
            .get(format!("{base}/tournaments/{id}/overlay"))
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        response.json().await.ok()
    }

    /// Posts a new board; its message ID.
    async fn board_post(&self, url: &str, body: &Value) -> Option<String> {
        let answer = self
            .board_send(
                Method::POST,
                &at(url, "", "wait=true&with_components=true"),
                body,
            )
            .await?
            .ok()?;
        answer["id"]
            .as_str()
            .filter(|id| crate::feed::is_user(id))
            .map(str::to_owned)
    }

    /// Discord's answer, its refusal's status, or none when unreachable.
    async fn board_send(
        &self,
        method: Method,
        url: &str,
        body: &Value,
    ) -> Option<Result<Value, StatusCode>> {
        // The URL holds the webhook's token: it is never logged.
        let response = self
            .0
            .http
            .request(method, url)
            .json(body)
            .send()
            .await
            .ok()?;
        let status = response.status();
        if status.is_success() {
            Some(Ok(response.json().await.unwrap_or(Value::Null)))
        } else {
            Some(Err(status))
        }
    }

    fn board_row(&self, tournament: &str, channel: &str) -> Option<(String, String)> {
        let db = self.0.db.lock().ok()?;
        db.query_row(
            "SELECT message, version FROM boards WHERE tournament = ?1 AND channel = ?2",
            [tournament, channel],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .ok()
        .flatten()
    }

    fn set_board(&self, tournament: &str, channel: &str, message: &str, version: &str) {
        if let Ok(db) = self.0.db.lock() {
            let _ = db.execute(
                "INSERT INTO boards (tournament, channel, message, version) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (tournament, channel) DO UPDATE SET message = excluded.message, version = excluded.version",
                rusqlite::params![tournament, channel, message, version],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_webhook_url_keeps_its_own_query() {
        assert_eq!(
            at(
                "https://d/api/webhooks/1/t",
                "/messages/9",
                "with_components=true"
            ),
            "https://d/api/webhooks/1/t/messages/9?with_components=true"
        );
        assert_eq!(
            at("https://d/api/webhooks/1/t?thread_id=5", "", "wait=true"),
            "https://d/api/webhooks/1/t?thread_id=5&wait=true"
        );
    }

    #[test]
    fn only_the_organizers_stream_set_is_on_stream() {
        let overlay: Overlay = serde_json::from_value(serde_json::json!({
            "version": "v1",
            "tournament": { "title": "Cup", "format": "single", "state": "live", "games_to_win": 2, "starts_at": null, "entrants": 4 },
            "stream_set": null,
            "set": { "id": "r1-1", "round_label": "Semifinals", "state": "live", "players": [
                { "name": "A", "score": 1, "winner": false }, { "name": "B", "score": 0, "winner": false }] },
            "queue": [{ "id": "r1-2", "round_label": "Semifinals", "state": "waiting", "players": [
                { "name": "C", "score": 0, "winner": false }, { "name": "D", "score": 0, "winner": false }] }],
            "bracket": { "rounds": [
                { "label": "Semifinals", "sets": [
                    { "id": "r1-1", "round_label": "Semifinals", "state": "live", "players": [
                        { "name": "A", "score": 1, "winner": false }, { "name": "B", "score": 0, "winner": false }] },
                    { "id": "r1-2", "round_label": "Semifinals", "state": "waiting", "players": [
                        { "name": "C", "score": 0, "winner": false }, { "name": "D", "score": 0, "winner": false }] }] },
                { "label": "Final", "sets": [] }] },
            "podium": null, "casters": [], "standings": null, "feed": [],
        }))
        .unwrap();
        let shown = to_board(&overlay, "p".into(), 1, &HashMap::new());
        assert!(
            shown.stream.is_none(),
            "the first set being played is not the stream"
        );
        assert_eq!(shown.playing.len(), 1);
        assert_eq!(shown.next[0].players, ["C".to_string(), "D".to_string()]);
        let mut chosen = overlay;
        chosen.stream_set = Some("r1-1".into());
        let shown = to_board(&chosen, "p".into(), 1, &HashMap::new());
        assert_eq!(shown.stream.unwrap().scores, [1, 0]);
        assert!(
            shown.playing.is_empty(),
            "the stream set is not listed twice"
        );
    }
}
