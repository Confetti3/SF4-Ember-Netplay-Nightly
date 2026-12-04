//! The tournament hub in the game: one place for everyone in an event on
//! the bracket site. Without an event it lists the player's live events;
//! with one it carries the event's sets, its stream tables (up to four: the
//! organizer's and one per streamer, each with its current item and queue),
//! the event's replays, its chat after the message the game last saw, who
//! is here and, for organizers, the entrants. Each set still plays in its
//! own set room; the hub only reads. A table item is a set ID or
//! `replay:<set>[:<game>]`.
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
const MAX_QUEUE: usize = 12;
const MAX_TABLES: usize = 4;
const MAX_CASTERS: usize = 4;
const MAX_REPLAYS: usize = 24;
const MAX_OVERLAY: usize = 200;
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
    let (session, status, body) = site_call(shared, bridge_id, &call).await?;
    let mut reply = hub(event, &answer(status, &body)?, &session.site.origin);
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
        .filter(|n| *n < MAX_TABLES as u64)
        .map_or(Value::Null, |n| json!(n))
}

/// The set and game of a table item: a set ID, or `replay:<set>` for all
/// games of a decided set, or `replay:<set>:<g>` for its game g (1 to 9).
fn split(token: &str) -> Option<(&str, Option<Option<u8>>)> {
    let Some(rest) = token.strip_prefix("replay:") else {
        return is_slug(token).then_some((token, None));
    };
    let (set, game) = match rest.split_once(':') {
        None => (rest, None),
        Some((set, g)) => match g.as_bytes() {
            [d @ b'1'..=b'9'] => (set, Some(d - b'0')),
            _ => return None,
        },
    };
    is_slug(set).then_some((set, Some(game)))
}

/// A table item token, or null for anything else.
pub(super) fn item(value: &Value) -> Value {
    value
        .as_str()
        .filter(|t| split(t).is_some())
        .map_or(Value::Null, |t| json!(t))
}

/// Whether `token` is a replay item.
pub(super) fn is_replay(token: &str) -> bool {
    matches!(split(token), Some((_, Some(_))))
}

fn parsed(value: &Value) -> Value {
    match value.as_str().and_then(split) {
        Some((set, None)) => json!({ "kind": "set", "set": set, "game": null }),
        Some((set, Some(game))) => json!({ "kind": "replay", "set": set, "game": game }),
        None => Value::Null,
    }
}

/// The overlay page on the site as a whole URL, for the OBS link.
fn overlay(value: &Value, origin: &str) -> Value {
    value
        .as_str()
        .filter(|p| {
            p.starts_with("/overlay/")
                && p.len() <= MAX_OVERLAY
                && p.bytes().all(|b| b.is_ascii_graphic())
        })
        .map_or(Value::Null, |p| {
            json!(format!("{}{p}", origin.trim_end_matches('/')))
        })
}

fn stream(s: &Value, origin: &str) -> Value {
    let n = stream_index(&s["n"]);
    let table = s["table"]
        .as_u64()
        .filter(|t| (1..=MAX_TABLES as u64).contains(t))
        .or_else(|| n.as_u64().map(|n| n + 1));
    let streamer = &s["streamer"];
    json!({
        "n": n,
        "table": table,
        "set": item(&s["set"]),
        "item": parsed(&s["set"]),
        "queue": list(&s["queue"]).iter().map(item).filter(|t| !t.is_null())
            .take(MAX_QUEUE).collect::<Vec<_>>(),
        "on_deck": item(&s["on_deck"]),
        "streamer": if streamer.is_object() {
            json!({ "discord": text(&streamer["discord"]), "name": text(&streamer["name"]) })
        } else {
            Value::Null
        },
        "url": cut(&s["url"], 200),
        "casters": list(&s["casters"]).iter().filter(|c| c.is_string()).take(MAX_CASTERS)
            .map(|c| cut(c, 40)).collect::<Vec<_>>(),
        "break_secs": s["break_secs"].as_u64().unwrap_or(60).min(600),
        "overlay": overlay(&s["overlay"], origin),
    })
}

/// The event's decided sets with a match in the replay archive, last first.
fn replays(found: &Value) -> Vec<Value> {
    list(found)
        .iter()
        .filter(|r| r["set"].as_str().is_some_and(is_slug))
        .take(MAX_REPLAYS)
        .map(|r| {
            let players = list(&r["players"]);
            let score = list(&r["score"]);
            let score = match score {
                [a, b] if a.is_u64() && b.is_u64() => json!([a, b]),
                _ => Value::Null,
            };
            json!({
                "set": text(&r["set"]),
                "match_id": text(&r["match_id"]),
                "round": if r["round_label"].is_string() { text(&r["round_label"]) } else { text(&r["round"]) },
                "players": [players.first().map_or(Value::Null, text), players.get(1).map_or(Value::Null, text)],
                "score": score,
                "games": r["games"].as_u64().unwrap_or(0).min(9),
            })
        })
        .collect()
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
fn hub(event: &str, found: &Value, origin: &str) -> Value {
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
        .take(MAX_TABLES)
        .map(|s| stream(s, origin))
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
        "max_tables": found["max_tables"].as_u64().filter(|m| (1..=MAX_TABLES as u64).contains(m)).unwrap_or(MAX_TABLES as u64),
        "me": { "set": text(&me["set"]), "match_id": text(&me["match_id"]) },
        "title": text(&t["title"]),
        "status": text(&t["state"]),
        "format": if t["format"] == "double" { "double" } else { "single" },
        "games_to_win": t["games_to_win"].as_u64().unwrap_or(0),
        "sets": shown,
        "streams": streams,
        "replays": replays(&found["replays"]),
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
/// entrants, then the replays from the oldest, then the decided sets from
/// the oldest.
fn fit(reply: &mut Value) {
    while size(reply) > MAX_REPLY {
        if let Some(items) = reply["chat"]["items"]
            .as_array_mut()
            .filter(|i| !i.is_empty())
        {
            items.remove(0);
        } else if let Some(entrants) = reply["entrants"].as_array_mut().filter(|e| !e.is_empty()) {
            entrants.clear();
        } else if let Some(replays) = reply["replays"].as_array_mut().filter(|r| !r.is_empty()) {
            replays.pop();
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
        let reply = hub("weekly_3", &sample("organizer"), "https://site.test");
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
            assert_eq!(hub("w", &sample(role), "")["entrants"], json!([]), "{role}");
        }
    }

    #[test]
    fn hub_fit_drops_oldest_chat_first() {
        let mut reply = hub("w", &sample("organizer"), "");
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

    #[test]
    fn hub_reads_four_tables_with_replay_items() {
        let mut found = sample("streamer");
        found["streams"] = json!([
            { "n": 0, "set": "replay:r1-0:2", "queue": ["r1-1", "replay:r1-0", "bad token", "replay:r1-0:0", 7],
              "on_deck": "r1-1", "streamer": null, "casters": ["Ann", "y".repeat(60)], "break_secs": 0,
              "overlay": "/overlay/weekly_3/scoreboard?stream=1" },
            { "n": 1, "set": "r1-1", "queue": [], "streamer": { "discord": "22", "name": "V" }, "overlay": "https://evil.test/x" },
            { "n": 2, "set": null, "queue": [], "streamer": { "discord": "33", "name": "W" }, "overlay": "/overlay/a b" },
            { "n": 3, "table": 4, "set": null, "queue": [], "streamer": { "discord": "44", "name": "X" } },
            { "n": 4, "set": null },
        ]);
        found["my_stream"] = json!(3);
        found["replays"] = json!([
            { "set": "r1-0", "match_id": "emt_0", "round_label": "Round 1", "players": ["Kuro", "Velvet"], "score": [2, 1], "games": 3 },
            { "set": "../x", "match_id": "emt_9" },
            { "set": "r0-1", "match_id": "emt_2", "players": ["A"], "score": [2], "games": 40 },
        ]);
        let reply = hub("weekly_3", &found, "https://site.test/");
        let streams = reply["streams"].as_array().unwrap();
        assert_eq!(streams.len(), 4);
        assert_eq!(reply["my_stream"], 3);
        assert_eq!(reply["max_tables"], 4);
        let t = &streams[0];
        assert_eq!(t["table"], 1);
        assert_eq!(t["set"], "replay:r1-0:2");
        assert_eq!(
            t["item"],
            json!({ "kind": "replay", "set": "r1-0", "game": 2 })
        );
        assert_eq!(t["queue"], json!(["r1-1", "replay:r1-0"]));
        assert_eq!(t["on_deck"], "r1-1");
        assert_eq!(t["casters"][1].as_str().unwrap().len(), 40);
        assert_eq!(t["break_secs"], 0);
        assert_eq!(
            t["overlay"],
            "https://site.test/overlay/weekly_3/scoreboard?stream=1"
        );
        assert_eq!(
            streams[1]["item"],
            json!({ "kind": "set", "set": "r1-1", "game": null })
        );
        assert_eq!(streams[1]["overlay"], Value::Null);
        assert_eq!(streams[2]["overlay"], Value::Null);
        assert_eq!(streams[2]["break_secs"], 60);
        assert_eq!(streams[3]["table"], 4);
        assert_eq!(
            reply["replays"],
            json!([
                { "set": "r1-0", "match_id": "emt_0", "round": "Round 1", "players": ["Kuro", "Velvet"], "score": [2, 1], "games": 3 },
                { "set": "r0-1", "match_id": "emt_2", "round": null, "players": ["A", null], "score": null, "games": 9 },
            ])
        );
        assert!(is_replay("replay:r1-0") && !is_replay("r1-0") && !is_replay("replay:r1-0:10"));
    }
}
