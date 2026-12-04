//! The tournament hub in the game: one place for everyone in an event on
//! the bracket site. Without an event it lists the player's live events;
//! with one it carries the event's sets, its streams, its chat after the
//! message the game last saw, who is here and, for organizers, the
//! entrants. Each set still plays in its own set room; the hub only reads.
use std::sync::Arc;

use serde_json::{Value, json};

use super::{
    Code, Failure, Outcome, Shared,
    client::{BridgeCall, Verb},
    desk::{answer, is_slug, sets, site_call, text, unix_any},
};

/// The most the site's hub answer weighs.
const MAX_ANSWER: usize = 1024 * 1024;
/// The reply goes to the game in one 64 KiB message, with room to spare.
const MAX_REPLY: usize = 60 * 1024;
const MAX_EVENTS: usize = 32;
const MAX_OPEN_SETS: usize = 48;
const MAX_DONE_SETS: usize = 8;
const MAX_QUEUE: usize = 8;
const MAX_CHAT: usize = 30;
const MAX_CHAT_TEXT: usize = 300;
const MAX_REMOVED: usize = 200;
const MAX_PRESENT: usize = 32;
const MAX_ENTRANTS: usize = 64;
const MAX_ARCHIVE_EVENT: usize = 100;

/// The player's live events, or `event`'s hub with chat after `since`.
pub async fn read(
    shared: &Arc<Shared>,
    bridge_id: &str,
    event: Option<&str>,
    since: u64,
) -> Outcome {
    let Some(event) = event else {
        let call = BridgeCall::new(Verb::Get, "/hub", &[200]).limit(MAX_ANSWER);
        let (_, status, body) = site_call(shared, bridge_id, &call).await?;
        return Ok(Some(events(&answer(status, &body)?)));
    };
    if !is_slug(event) {
        return Err(Failure::new(Code::InvalidRequest));
    }
    let path = format!("/tournaments/{event}/hub?since={since}");
    let call = BridgeCall::new(Verb::Get, &path, &[200]).limit(MAX_ANSWER);
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    let mut reply = hub(event, &answer(status, &body)?);
    fit(&mut reply);
    Ok(Some(reply))
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn cut(value: &Value, most: usize) -> Value {
    match value.as_str() {
        Some(text) => json!(text.chars().take(most).collect::<String>()),
        None => Value::Null,
    }
}

/// One of the hub's roles, or "viewer" for anything else.
fn role_of(value: &Value) -> &'static str {
    match value.as_str() {
        Some("organizer") => "organizer",
        Some("streamer") => "streamer",
        Some("player") => "player",
        _ => "viewer",
    }
}

fn stream_index(value: &Value) -> Value {
    value
        .as_u64()
        .filter(|n| *n <= 1)
        .map_or(Value::Null, |n| json!(n))
}

fn events(found: &Value) -> Value {
    let events: Vec<Value> = list(&found["events"])
        .iter()
        .take(MAX_EVENTS)
        .map(|e| {
            json!({ "id": text(&e["id"]), "title": text(&e["title"]),
                "status": text(&e["state"]), "role": role_of(&e["role"]) })
        })
        .collect();
    json!({ "events": events })
}

/// The site's hub answer as the game reads it.
fn hub(event: &str, found: &Value) -> Value {
    let t = &found["tournament"];
    let role = role_of(&found["role"]);
    // Undecided sets first, then the ones decided last.
    let all = sets(t);
    let (done, open): (Vec<Value>, Vec<Value>) =
        all.into_iter().partition(|set| set["desk_state"] == "done");
    let mut shown: Vec<Value> = open.into_iter().take(MAX_OPEN_SETS).collect();
    shown.extend(
        done.iter()
            .skip(done.len().saturating_sub(MAX_DONE_SETS))
            .cloned(),
    );
    let streams: Vec<Value> = list(&found["streams"])
        .iter()
        .take(2)
        .map(|s| {
            let streamer = &s["streamer"];
            json!({
                "n": stream_index(&s["n"]),
                "set": text(&s["set"]),
                "queue": list(&s["queue"]).iter().take(MAX_QUEUE).map(text).collect::<Vec<_>>(),
                "on_deck": text(&s["on_deck"]),
                "streamer": if streamer.is_object() {
                    json!({ "discord": text(&streamer["discord"]), "name": text(&streamer["name"]) })
                } else {
                    Value::Null
                },
                "url": cut(&s["url"], 200),
            })
        })
        .collect();
    let chat = &found["chat"];
    let items = list(&chat["items"]);
    let items: Vec<Value> = items
        .iter()
        .skip(items.len().saturating_sub(MAX_CHAT))
        .map(|m| {
            json!({ "n": m["n"].as_u64().unwrap_or(0), "at": unix_any(&m["at"]).unwrap_or(0),
                "discord": text(&m["discord"]), "name": text(&m["name"]),
                "text": cut(&m["text"], MAX_CHAT_TEXT) })
        })
        .collect();
    let removed: Vec<Value> = list(&chat["removed"])
        .iter()
        .filter_map(Value::as_u64)
        .take(MAX_REMOVED)
        .map(|n| json!(n))
        .collect();
    let present: Vec<Value> = list(&found["present"])
        .iter()
        .take(MAX_PRESENT)
        .map(|p| json!({ "discord": text(&p["discord"]), "name": text(&p["name"]), "role": role_of(&p["role"]) }))
        .collect();
    // Only the organizer promotes entrants, so only they get the list.
    let entrants: Vec<Value> = if role == "organizer" {
        list(&t["entrants"])
            .iter()
            .take(MAX_ENTRANTS)
            .map(|e| {
                json!({ "discord": text(&e["discord"]), "name": text(&e["name"]),
                    "ember_id": text(&e["ember_id"]), "checked_in": e["checked_in"] == true })
            })
            .collect()
    } else {
        Vec::new()
    };
    let me = &found["me"];
    json!({
        "event": event,
        "role": role,
        "my_stream": stream_index(&found["my_stream"]),
        "me": { "set": text(&me["set"]), "match_id": text(&me["match_id"]) },
        "title": text(&t["title"]),
        "status": text(&t["state"]),
        "format": if t["format"] == "double" { "double" } else { "single" },
        "games_to_win": t["games_to_win"].as_u64().unwrap_or(0),
        "sets": shown,
        "streams": streams,
        "archive_event": cut(&found["archive_event"], MAX_ARCHIVE_EVENT),
        "chat": { "items": items, "last": chat["last"].as_u64().unwrap_or(0), "removed": removed },
        "present": present,
        "entrants": entrants,
    })
}

fn size(reply: &Value) -> usize {
    serde_json::to_vec(reply).map_or(usize::MAX, |bytes| bytes.len())
}

/// Keeps the reply under `MAX_REPLY`: the oldest chat goes first, then the
/// entrants, then the decided sets from the oldest.
fn fit(reply: &mut Value) {
    while size(reply) > MAX_REPLY {
        if let Some(items) = reply["chat"]["items"]
            .as_array_mut()
            .filter(|i| !i.is_empty())
        {
            items.remove(0);
        } else if let Some(entrants) = reply["entrants"].as_array_mut().filter(|e| !e.is_empty()) {
            entrants.clear();
        } else if let Some(sets) = reply["sets"].as_array_mut()
            && let Some(at) = sets.iter().position(|set| set["desk_state"] == "done")
        {
            sets.remove(at);
        } else {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(role: &str) -> Value {
        json!({
            "role": role, "my_stream": 1, "me": { "set": "r1-1", "match_id": "emt_1" },
            "tournament": {
                "title": "Weekly", "state": "live", "format": "double", "games_to_win": 2,
                "entrants": [{ "discord": "11", "name": "Kuro", "ember_id": "emb_a", "checked_in": true },
                             { "discord": "22", "name": "Velvet", "ember_id": "emb_b" }],
                "sets": [
                    { "id": "r1-0", "entries": ["emb_a", "emb_b"], "winner": "emb_a" },
                    { "id": "r1-1", "entries": ["emb_a", "emb_b"], "winner": null, "underway": true, "ember_match": "emt_1" },
                ],
            },
            "streams": [{ "n": 0, "set": "r1-1", "queue": ["r2-1"], "on_deck": null, "streamer": null, "url": null, "casters": [] },
                        { "n": 1, "set": null, "queue": [], "on_deck": null,
                          "streamer": { "discord": "22", "name": "Velvet" }, "url": "https://twitch.tv/v" }],
            "archive_event": "Weekly",
            "chat": { "items": [{ "n": 4, "at": "2026-11-12T19:00:00.123Z", "discord": "11", "name": "Kuro", "text": "gl" }],
                      "last": 4, "removed": [2] },
            "present": [{ "discord": "11", "name": "Kuro", "role": "player" }],
        })
    }

    #[test]
    fn hub_maps_the_sites_answer() {
        let reply = hub("weekly_3", &sample("organizer"));
        assert_eq!(reply["role"], "organizer");
        assert_eq!(reply["my_stream"], 1);
        assert_eq!(reply["me"], json!({ "set": "r1-1", "match_id": "emt_1" }));
        assert_eq!(reply["format"], "double");
        assert_eq!(reply["sets"][0]["id"], "r1-1");
        assert_eq!(reply["sets"][1]["id"], "r1-0");
        assert_eq!(
            reply["streams"][1]["streamer"],
            json!({ "discord": "22", "name": "Velvet" })
        );
        assert_eq!(reply["streams"][0]["streamer"], Value::Null);
        assert_eq!(reply["chat"]["items"][0]["at"], 1_794_510_000u64);
        assert_eq!(reply["chat"]["removed"], json!([2]));
        assert_eq!(reply["entrants"][1]["checked_in"], false);
        let listed = events(
            &json!({ "events": [{ "id": "w", "title": "W", "state": "live", "role": "boss" }] }),
        );
        assert_eq!(
            listed["events"][0],
            json!({ "id": "w", "title": "W", "status": "live", "role": "viewer" })
        );
    }

    #[test]
    fn hub_entrants_only_for_organizers() {
        for role in ["player", "streamer", "viewer"] {
            assert_eq!(hub("w", &sample(role))["entrants"], json!([]), "{role}");
        }
    }

    #[test]
    fn hub_fit_drops_oldest_chat_first() {
        let mut reply = hub("w", &sample("organizer"));
        let long = "x".repeat(MAX_CHAT_TEXT);
        let items: Vec<Value> = (0..300u64)
            .map(|n| json!({ "n": n, "at": 0, "discord": "1", "name": "a", "text": long }))
            .collect();
        reply["chat"]["items"] = json!(items);
        fit(&mut reply);
        assert!(size(&reply) <= MAX_REPLY);
        let kept = reply["chat"]["items"].as_array().unwrap();
        assert!(!kept.is_empty() && kept.len() < 300);
        assert_eq!(kept.last().unwrap()["n"], 299);
        assert_eq!(reply["entrants"].as_array().unwrap().len(), 2);
    }
}
