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
    Code, Failure, Outcome, Request, Shared,
    client::{BridgeCall, Verb},
    desk::{self, answer, is_slug, sets, site_call, text, unix_any},
};

/// The bracket site's requests, the desk's and the hub's, each logged
/// (`desk_logged`); any other request back unchanged, for the bridge's own.
pub(super) async fn site_request(
    shared: &Arc<Shared>,
    request: Request,
) -> Result<Outcome, Box<Request>> {
    Ok(match request {
        Request::DeskRead {
            bridge_id,
            event,
            set,
        } => {
            let what = format!("read {}", event.as_deref().unwrap_or("list"));
            let outcome = desk::read(shared, &bridge_id, event.as_deref(), set.as_deref()).await;
            desk_logged(&what, outcome)
        }
        Request::DeskAct {
            bridge_id,
            path,
            command,
        } => {
            let what = format!("act {path}");
            desk_logged(&what, desk::act(shared, &bridge_id, &path, command).await)
        }
        Request::WatchNext {
            bridge_id,
            event,
            after,
            stream,
        } => {
            let what = format!("watch next in {event} stream {stream}");
            let outcome = desk::watch_next(shared, &bridge_id, &event, &after, stream).await;
            desk_logged(&what, outcome)
        }
        Request::HubRead {
            bridge_id,
            event,
            since,
            match_id,
        } => {
            let what = match (&event, &match_id) {
                (Some(event), _) => format!("hub read {event}"),
                (None, Some(id)) => format!("hub read events, seat of {id}"),
                (None, None) => "hub read events".to_owned(),
            };
            let (event, match_id) = (event.as_deref(), match_id.as_deref());
            let outcome = read(shared, &bridge_id, event, since, match_id).await;
            desk_logged(&what, outcome)
        }
        Request::DeskStop { bridge_id, event } => {
            let what = format!("stop {event}");
            desk_logged(&what, desk::stop(shared, &bridge_id, &event).await)
        }
        Request::DeskOpen { bridge_id } => {
            desk_logged("open site", desk::open(shared, &bridge_id).await)
        }
        Request::DeskRedeem { bridge_id, code } => desk_logged(
            "redeem invite",
            desk::redeem(shared, &bridge_id, &code).await,
        ),
        other => return Err(Box::new(other)),
    })
}

/// A desk request's outcome, with a line in the helper log saying what was
/// asked of the bracket site and how it ended: the desk's reads fail on the
/// player's screen, and this is where they are found again.
fn desk_logged(what: &str, outcome: Outcome) -> Outcome {
    match &outcome {
        Ok(Some(found)) => crate::helper_log!(
            "desk: {what} ok (events={} sets={})",
            found["events"].as_array().map_or(0, Vec::len),
            found["sets"].as_array().map_or(0, Vec::len)
        ),
        Ok(None) => crate::helper_log!("desk: {what} ok"),
        Err(failure) => crate::helper_log!("desk: {what} failed: {}", failure.as_str()),
    }
    outcome
}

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
/// Without an event, `match_id` also asks for the seat of the player's set
/// with that match, echoed back so the game can pair answer and ask.
pub async fn read(
    shared: &Arc<Shared>,
    bridge_id: &str,
    event: Option<&str>,
    since: u64,
    match_id: Option<&str>,
) -> Outcome {
    let Some(event) = event else {
        let path = match match_id {
            Some(id) if is_match_id(id) => format!("/hub?match={id}"),
            Some(_) => return Err(Failure::new(Code::InvalidRequest)),
            None => "/hub".to_owned(),
        };
        let call = BridgeCall::new(Verb::Get, &path, &[200]).limit(MAX_ANSWER);
        let (_, status, body) = site_call(shared, bridge_id, &call).await?;
        return Ok(Some(listed(&answer(status, &body)?, match_id)));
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

/// "emt_" and a lowercase version 4 UUID, as TournamentLink.hxx reads it.
fn is_match_id(id: &str) -> bool {
    let Some(uuid) = id.strip_prefix("emt_").map(str::as_bytes) else {
        return false;
    };
    uuid.len() == 36
        && uuid.iter().enumerate().all(|(at, &b)| match at {
            8 | 13 | 18 | 23 => b == b'-',
            14 => b == b'4',
            19 => matches!(b, b'8' | b'9' | b'a' | b'b'),
            _ => b.is_ascii_digit() || (b'a'..=b'f').contains(&b),
        })
}

/// The player's place for one set: which table it waits at and whether
/// to go in. Null when the site gives none or anything odd.
fn seat(found: &Value) -> Value {
    let slug = |v: &Value| v.as_str().filter(|s| is_slug(s)).map(str::to_owned);
    let (Some(event), Some(set)) = (slug(&found["event"]), slug(&found["set"])) else {
        return Value::Null;
    };
    let state = match found["state"].as_str() {
        Some(s @ ("play" | "wait" | "done")) => s,
        _ => return Value::Null,
    };
    let within = |v: &Value, low: u64, high: u64| {
        v.as_u64()
            .filter(|x| (low..=high).contains(x))
            .map_or(Value::Null, |x| json!(x))
    };
    json!({
        "event": event,
        "set": set,
        "match_id": text(&found["match_id"]),
        "table": within(&found["table"], 1, MAX_TABLES as u64),
        "n": within(&found["n"], 0, MAX_TABLES as u64 - 1),
        "place": within(&found["place"], 0, MAX_QUEUE as u64),
        "state": state,
        "held": found["held"] == true,
        "release_at": unix_any(&found["release_at"]).map_or(Value::Null, |at| json!(at)),
    })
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
            let kind = if streamer["kind"] == "plays" { "plays" } else { "stream_only" };
            json!({ "discord": text(&streamer["discord"]), "name": text(&streamer["name"]), "kind": kind })
        } else {
            Value::Null
        },
        // A site from before this field: every table's streamer counts as there.
        "streamer_here": s["streamer_here"].as_bool().unwrap_or(true),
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
            // `stream`: the table a streamer runs there, null when the site does not say.
            json!({ "id": text(&e["id"]), "title": text(&e["title"]),
                "status": text(&e["state"]), "role": role_of(&e["role"]),
                "stream": stream_index(&e["stream"]) })
        })
        .collect();
    json!({ "events": events })
}

/// The live events and, when the game asked for a match, that set's seat
/// and the asked match.
fn listed(found: &Value, match_id: Option<&str>) -> Value {
    let mut reply = events(found);
    if let Some(id) = match_id {
        reply["seat"] = seat(&found["seat"]);
        reply["match"] = json!(id);
    }
    reply
}

/// The site's hub answer as the game reads it.
fn hub(event: &str, found: &Value, origin: &str) -> Value {
    let t = &found["tournament"];
    let role = role_of(&found["role"]);
    // Undecided sets first, then the ones decided last.
    let mut all = sets(t);
    // A set's Ready is for the event's staff: a site that still sends it to
    // everyone does not make the game show it to a player or a viewer.
    if !matches!(role, "organizer" | "streamer") {
        for set in &mut all {
            if let Some(set) = set.as_object_mut() {
                set.remove("both_ready");
                set.remove("ready_at");
            }
        }
    }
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
        "me": { "set": text(&me["set"]), "match_id": text(&me["match_id"]), "seat": seat(&me["seat"]) },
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
/// the oldest. The player's seat is never dropped.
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
        assert_eq!(
            reply["me"],
            json!({ "set": "r1-1", "match_id": "emt_1", "seat": null })
        );
        assert_eq!(reply["format"], "double");
        assert_eq!(reply["sets"][0]["id"], "r1-1");
        assert_eq!(reply["sets"][1]["id"], "r1-0");
        assert_eq!(
            reply["streams"][1]["streamer"],
            json!({ "discord": "22", "name": "Velvet", "kind": "stream_only" })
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
            json!({ "id": "w", "title": "W", "status": "live", "role": "viewer", "stream": null })
        );
    }

    /// Go now in the game is offered for the set on a table when it waits on
    /// its hold (the break Off): the game reads that from the set's row.
    #[test]
    fn hub_sets_keep_a_tables_hold() {
        let mut found = sample("streamer");
        found["tournament"]["sets"][1]["start_held"] = json!(true);
        found["tournament"]["sets"][1]["underway"] = json!(false);
        let reply = hub("w", &found, "");
        assert_eq!(reply["streams"][0]["set"], "r1-1");
        assert_eq!(reply["sets"][0]["id"], "r1-1");
        assert_eq!(reply["sets"][0]["start_held"], true);
        assert_eq!(reply["sets"][1]["start_held"], false);
    }

    #[test]
    fn hub_sets_keep_their_ready_for_staff_only() {
        for (role, staff) in [("organizer", true), ("streamer", true), ("player", false), ("viewer", false)] {
            let mut found = sample(role);
            let set = &mut found["tournament"]["sets"][1];
            set["ember_match"] = json!("emt_1");
            set["both_ready"] = json!({ "ember_match": "emt_1", "at": "2026-12-08T20:00:00.000Z", "now": true });
            let reply = hub("w", &found, "");
            let shown = &reply["sets"][0];
            assert_eq!(shown["id"], "r1-1", "{role}");
            assert_eq!(shown["both_ready"] == true, staff, "{role}");
            assert_eq!(shown["ready_at"].is_u64(), staff, "{role}");
        }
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
    #[test]
    fn hub_reads_seat() {
        let wait = json!({ "event": "weekly_3", "set": "r2-1", "match_id": "emt_1", "table": 3, "n": 2,
            "place": 2, "state": "wait", "held": true, "release_at": "2026-11-12T19:00:00.123Z" });
        assert_eq!(
            seat(&wait),
            json!({ "event": "weekly_3", "set": "r2-1", "match_id": "emt_1", "table": 3, "n": 2,
                "place": 2, "state": "wait", "held": true, "release_at": 1_794_510_000u64 })
        );
        let mut found = sample("player");
        found["me"]["seat"] = wait.clone();
        let reply = hub("weekly_3", &found, "");
        assert_eq!(reply["me"]["seat"]["place"], 2);
        assert_eq!(reply["me"]["seat"]["table"], 3);
        let mut odd = wait.clone();
        odd["state"] = json!("later");
        assert_eq!(seat(&odd), Value::Null);
        let mut odd = wait.clone();
        odd["set"] = json!("../x");
        assert_eq!(seat(&odd), Value::Null);
        let mut odd = wait;
        odd["place"] = json!(40);
        odd["table"] = json!(5);
        odd["held"] = json!("yes");
        odd["release_at"] = json!("soon");
        let read = seat(&odd);
        assert_eq!(read["place"], Value::Null);
        assert_eq!(read["table"], Value::Null);
        assert_eq!(read["held"], false);
        assert_eq!(read["release_at"], Value::Null);
        assert_eq!(seat(&Value::Null), Value::Null);
    }

    #[test]
    fn hub_reads_streamer_kind() {
        let mut found = sample("viewer");
        found["streams"][1]["streamer"]["kind"] = json!("plays");
        found["streams"][0]["streamer"] = json!({ "discord": "11", "name": "K", "kind": "boss" });
        let reply = hub("w", &found, "");
        assert_eq!(reply["streams"][1]["streamer"]["kind"], "plays");
        assert_eq!(reply["streams"][0]["streamer"]["kind"], "stream_only");
    }

    #[test]
    fn hub_reads_streamer_here_true_when_missing() {
        let mut found = sample("organizer");
        found["streams"][1]["streamer_here"] = json!(false);
        found["streams"][0]["streamer_here"] = json!("no");
        let reply = hub("w", &found, "");
        assert_eq!(reply["streams"][1]["streamer_here"], false);
        assert_eq!(reply["streams"][0]["streamer_here"], true);
    }

    #[test]
    fn hub_match_ask_takes_only_match_ids() {
        let id = "emt_0b6f2a3c-1d2e-4f50-9a7b-c8d9e0f1a2b3";
        assert!(is_match_id(id));
        for bad in [
            "emt_0B6F2A3C-1D2E-4F50-9A7B-C8D9E0F1A2B3",
            "emt_0b6f2a3c-1d2e-3f50-9a7b-c8d9e0f1a2b3",
            "emt_0b6f2a3c-1d2e-4f50-7a7b-c8d9e0f1a2b3",
            "brg_0b6f2a3c-1d2e-4f50-9a7b-c8d9e0f1a2b3",
            "emt_0b6f2a3c-1d2e-4f50-9a7b-c8d9e0f1a2b",
            "emt_x&y=1",
        ] {
            assert!(!is_match_id(bad), "{bad}");
        }
    }

    #[test]
    fn hub_events_carry_a_streamers_table() {
        let found = json!({ "events": [
            { "id": "w", "title": "Weekly", "state": "live", "role": "streamer", "stream": 2 },
            { "id": "m", "title": "Monthly", "state": "live", "role": "streamer", "stream": 4 },
            { "id": "o", "title": "Open", "state": "check_in", "role": "player" },
        ] });
        let reply = events(&found);
        assert_eq!(reply["events"][0]["stream"], 2);
        assert_eq!(reply["events"][0]["role"], "streamer");
        assert_eq!(reply["events"][1]["stream"], Value::Null);
        assert_eq!(reply["events"][2]["stream"], Value::Null);
    }

    #[test]
    fn hub_match_answer_echoes_the_match() {
        let id = "emt_0b6f2a3c-1d2e-4f50-9a7b-c8d9e0f1a2b3";
        let found = json!({ "events": [], "seat": { "event": "w", "set": "r1-1", "state": "wait", "place": 3 } });
        let reply = listed(&found, Some(id));
        assert_eq!(reply["match"], id);
        assert_eq!(reply["seat"]["place"], 3);
        let reply = listed(&json!({ "events": [], "seat": null }), Some(id));
        assert_eq!(reply["seat"], Value::Null);
        assert_eq!(reply["match"], id);
        assert_eq!(listed(&found, None), json!({ "events": [] }));
    }

    #[test]
    fn hub_fit_keeps_the_seat() {
        let mut found = sample("organizer");
        found["me"]["seat"] = json!({ "event": "w", "set": "r1-1", "state": "play" });
        let mut reply = hub("w", &found, "");
        let long = "x".repeat(MAX_CHAT_TEXT);
        let items: Vec<Value> = (0..300u64)
            .map(|n| json!({ "n": n, "at": 0, "discord": "1", "name": "a", "text": long }))
            .collect();
        reply["chat"]["items"] = json!(items);
        fit(&mut reply);
        assert_eq!(reply["me"]["seat"]["state"], "play");
    }
}
