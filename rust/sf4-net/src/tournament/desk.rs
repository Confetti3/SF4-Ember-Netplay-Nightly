//! The tournament desk in the game, on the bracket site the approved bridge
//! names (`capabilities.tournaments`, docs/design/BRACKET_SITE.md): the
//! organizer's tournaments and one tournament's sets, its settings and
//! moves, and the desk's actions on a set (hold or let go, call again, watch,
//! decide or void a game). The site is trusted as part of the bridge, so it
//! is reached as the bridge with the site's origin: a session there is a
//! `tournament.act` proof the site checks with the bridge, and it signs in
//! as the player's Discord account. The site checks the tournament is the
//! player's; the helper only keeps the paths to the desk's own.
use std::sync::Arc;

use ember_protocol::{challenge::Action, encoding::check_origin, event};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use zeroize::Zeroizing;

use super::{
    Code, Failure, Outcome, Shared,
    bridges::Approved,
    browser,
    client::{self, Body, BridgeCall, SiteSession, Verb},
    hub,
};

const TOURNAMENTS: &str = "/tournaments";
const REDEEM: &str = "/organizer-invites/redeem";

/// The most sets an answer carries, and the longest text kept from one: an
/// answer goes to the game in one 64 KiB message.
// ponytail: a bracket past 160 sets shows its first 160; page by round if one ever does.
const MAX_SETS: usize = 160;
const MAX_TEXT: usize = 64;
/// The most a tournament weighs as the site sends it, with its entrants,
/// sets and log.
const MAX_ANSWER: usize = 1024 * 1024;

fn invalid_request() -> Failure {
    Failure::new(Code::InvalidRequest)
}

#[derive(Deserialize)]
struct SessionCreated {
    access_token: String,
    expires_in: u64,
    #[serde(default)]
    organizer: bool,
}

/// A session on the bridge's bracket site, from the cache or a new proof.
pub(super) async fn session(shared: &Arc<Shared>, bridge_id: &str) -> Result<SiteSession, Failure> {
    let ember_id = client::current_id(shared).await?;
    if let Some(session) = shared.client.site_session(bridge_id, &ember_id) {
        return Ok(session);
    }
    let bridge = client::approved(shared, bridge_id)?;
    let offered = shared.client.capabilities(&bridge.origin).await?;
    let origin = offered
        .tournaments
        .ok_or_else(|| Failure::new(Code::Unsupported))?;
    check_origin(&origin, client::POLICY).map_err(|_| Failure::new(Code::InvalidOrigin))?;
    let site = Approved { origin, ..bridge };
    let command = json!({});
    let call = BridgeCall::new(Verb::Post, "/v1/sessions", &[201]).body(Body::Proven {
        action: Action::TournamentAct,
        command: &command,
    });
    let (status, body) = client::send(shared, &site, None, &call).await?;
    // The site knows players by Discord: one not connected in Ember is told so.
    if status == 409 {
        return Err(Failure::new(Code::DiscordRequired));
    }
    let created: SessionCreated = client::read(status, &body, &[201], &call.refusals)?;
    let session = SiteSession {
        site,
        token: Zeroizing::new(created.access_token),
        expires_at: client::now().saturating_add(created.expires_in),
        ember_id,
        organizer: created.organizer,
    };
    shared.client.keep_site_session(session.clone());
    Ok(session)
}

/// `call` on the bracket site, its status and body, with a new session once
/// when the site no longer takes the cached one.
pub(super) async fn site_call(
    shared: &Arc<Shared>,
    bridge_id: &str,
    call: &BridgeCall<'_>,
) -> Result<(SiteSession, u16, Vec<u8>), Failure> {
    let session = session(shared, bridge_id).await?;
    let (status, body) = client::send(shared, &session.site, Some(&session.token), call).await?;
    if status != 401 {
        return Ok((session, status, body));
    }
    shared.client.forget_site_session(bridge_id);
    let session = self::session(shared, bridge_id).await?;
    let (status, body) = client::send(shared, &session.site, Some(&session.token), call).await?;
    Ok((session, status, body))
}

/// The site's answer to a read, as JSON, up to `MAX_ANSWER` bytes.
pub(super) fn answer(status: u16, body: &[u8]) -> Result<Value, Failure> {
    if status != 200 {
        return Err(client::refused(status, body, &client::Refusals::NONE));
    }
    ember_protocol::json::parse(body, MAX_ANSWER)
        .and_then(|value| ember_protocol::json::from_value::<Value>(&value))
        .map_err(|_| Failure::new(Code::BridgeInvalidResponse))
}

/// The organizer's tournaments, or `event`'s sets with what the desk shows
/// of each, when `event` is given; with `set`, that set's games too.
pub async fn read(
    shared: &Arc<Shared>,
    bridge_id: &str,
    event: Option<&str>,
    set: Option<&str>,
) -> Outcome {
    let Some(event) = event else {
        let call = BridgeCall::new(Verb::Get, TOURNAMENTS, &[200]).limit(MAX_ANSWER);
        let (session, status, body) = site_call(shared, bridge_id, &call).await?;
        let found = answer(status, &body)?;
        return Ok(Some(json!({
            "events": events(&found["tournaments"]),
            "access": { "invite_only": true, "allowed": session.organizer },
        })));
    };
    if !is_slug(event) || set.is_some_and(|set| !is_slug(set)) {
        return Err(invalid_request());
    }
    let path = format!("{TOURNAMENTS}/{event}");
    let call = BridgeCall::new(Verb::Get, &path, &[200]).limit(MAX_ANSWER);
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    let found = answer(status, &body)?;
    let mut sets = sets(&found);
    // What needs the organizer, each played set's messages and the sets
    // decided last: the desk draws without them when the site cannot say.
    let path = format!("{TOURNAMENTS}/{event}/attention");
    let call = BridgeCall::new(Verb::Get, &path, &[200]).limit(MAX_ANSWER);
    let attention = match site_call(shared, bridge_id, &call).await {
        Ok((_, status, body)) => answer(status, &body).ok(),
        Err(_) => None,
    };
    let board = board(&found, attention.as_ref());
    // The open set's games, from its Ember match, for the organizer to decide.
    if let Some(set) = set
        && let Some(shown) = sets.iter_mut().find(|shown| shown["id"] == set)
        && shown.get("match_id").is_some()
    {
        let path = format!("{TOURNAMENTS}/{event}/sets/{set}/games");
        let call = BridgeCall::new(Verb::Get, &path, &[200]);
        let (_, status, body) = site_call(shared, bridge_id, &call).await?;
        games(shown, &answer(status, &body)?);
    }
    Ok(Some(
        json!({ "event": event, "sets": sets, "board": board }),
    ))
}

/// A desk action at `path`, one of the site's routes for the organizer's
/// tournaments and their sets, with `command` as its body. A `starts_at`
/// given in Unix seconds goes to the site as its date and time.
pub async fn act(shared: &Arc<Shared>, bridge_id: &str, path: &str, mut command: Value) -> Outcome {
    let Some(verb) = verb_of(path) else {
        return Err(invalid_request());
    };
    let Some(fields) = command.as_object_mut() else {
        return Err(invalid_request());
    };
    if let Some(at) = fields.get("starts_at").and_then(Value::as_u64) {
        fields.insert("starts_at".into(), json!(event::rfc3339(at)));
    }
    let bytes = serde_json::to_vec(&command).map_err(|_| Failure::new(Code::Internal))?;
    let call = BridgeCall::new(verb, path, &[200, 201]).body(Body::Json(&bytes));
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    if !(200..300).contains(&status) {
        return Err(client::refused(status, &body, &client::Refusals::NONE));
    }
    // A new tournament's ID, for the game to go on with it.
    if path != TOURNAMENTS {
        return Ok(None);
    }
    let made = answer(200, &body)?;
    Ok(made["id"]
        .as_str()
        .filter(|id| is_slug(id))
        .map(|id| json!({ "id": id })))
}

/// The set to watch after the match `after` ended, in the organizer's
/// tournament `event`: `{ "match_id": <id or null>, "set": <id or null>,
/// "item": <table item or null> }`. The site picks it from stream table
/// `stream` (0 to 3) and lets the asker's Ember ID watch it; a replay item
/// comes with no match, the game plays it from the archive.
pub async fn watch_next(
    shared: &Arc<Shared>,
    bridge_id: &str,
    event: &str,
    after: &str,
    stream: u8,
) -> Outcome {
    if !is_slug(event) || after.is_empty() || after.len() > 64 || stream > 3 {
        return Err(invalid_request());
    }
    let path = format!("{TOURNAMENTS}/{event}/watch-next");
    let bytes = serde_json::to_vec(&json!({ "after": after, "stream": stream }))
        .map_err(|_| Failure::new(Code::Internal))?;
    let call = BridgeCall::new(Verb::Post, &path, &[200]).body(Body::Json(&bytes));
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    let found = answer(status, &body)?;
    Ok(Some(json!({
        "match_id": text(&found["match_id"]),
        "set": text(&found["set"]),
        "item": hub::item(&found["item"]),
        "mine": found["mine"] == true,
    })))
}

/// Deletes the organizer's tournament `event` on the site.
pub async fn stop(shared: &Arc<Shared>, bridge_id: &str, event: &str) -> Outcome {
    if !is_slug(event) {
        return Err(invalid_request());
    }
    let path = format!("{TOURNAMENTS}/{event}");
    let call = BridgeCall::new(Verb::Delete, &path, &[204]);
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    if !(200..300).contains(&status) {
        return Err(client::refused(status, &body, &client::Refusals::NONE));
    }
    Ok(None)
}

/// Opens the bracket site's desk in this PC's browser, where the organizer
/// signs in with Discord.
pub async fn open(shared: &Arc<Shared>, bridge_id: &str) -> Outcome {
    let session = session(shared, bridge_id).await?;
    browser::open(&format!("{}/desk", session.site.origin))?;
    Ok(None)
}

/// Redeems `code`, an invite to organize on the site.
pub async fn redeem(shared: &Arc<Shared>, bridge_id: &str, code: &str) -> Outcome {
    let code: String = code.trim().chars().take(64).collect();
    if code.is_empty() || !is_slug(&code) {
        return Err(Failure::new(Code::InviteInvalid));
    }
    let bytes =
        serde_json::to_vec(&json!({ "code": code })).map_err(|_| Failure::new(Code::Internal))?;
    let call = BridgeCall::new(Verb::Post, REDEEM, &[200]).body(Body::Json(&bytes));
    let (_, status, body) = site_call(shared, bridge_id, &call).await?;
    match status {
        200 => {
            // The session said who organizes when it opened.
            shared.client.forget_site_session(bridge_id);
            Ok(None)
        }
        404 => Err(Failure::new(Code::InviteInvalid)),
        _ => Err(client::refused(status, &body, &client::Refusals::NONE)),
    }
}

/// 1 to 64 letters, digits, `_` or `-`: the site's tournament and set IDs.
pub(super) fn is_slug(text: &str) -> bool {
    (1..=64).contains(&text.len())
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

/// The verb of a desk action at `path`, or none for a path not the desk's.
fn verb_of(path: &str) -> Option<Verb> {
    if path == TOURNAMENTS {
        return Some(Verb::Post);
    }
    let rest = path.strip_prefix(TOURNAMENTS)?.strip_prefix('/')?;
    let parts: Vec<&str> = rest.split('/').collect();
    match parts.as_slice() {
        [event] if is_slug(event) => Some(Verb::Patch),
        [event, "state" | "stream"] if is_slug(event) => Some(Verb::Put),
        [event, "streams", "0" | "1" | "2" | "3"] if is_slug(event) => Some(Verb::Put),
        [
            event,
            "streams",
            "0" | "1" | "2" | "3",
            "items" | "advance" | "move" | "go",
        ] if is_slug(event) => Some(Verb::Post),
        [event, "chat"] if is_slug(event) => Some(Verb::Post),
        [event, "chat", n]
            if is_slug(event)
                && (1..=10).contains(&n.len())
                && n.bytes().all(|b| b.is_ascii_digit()) =>
        {
            Some(Verb::Delete)
        }
        [event, "sets", set, "hold" | "call" | "adjudications" | "watch" | "fix"]
            if is_slug(event) && is_slug(set) =>
        {
            Some(Verb::Post)
        }
        _ => None,
    }
}

pub(super) fn text(value: &Value) -> Value {
    match value.as_str() {
        Some(text) => json!(text.chars().take(MAX_TEXT).collect::<String>()),
        None => Value::Null,
    }
}

/// A whole number the site sent, or null: nothing else it sends in a number's
/// place is passed on to the game.
fn number(value: &Value) -> Value {
    value.as_i64().map_or(Value::Null, |number| json!(number))
}

/// The site's `2026-11-10T20:00:00.000Z` in Unix seconds, or none.
pub(super) fn unix(value: &Value) -> Option<u64> {
    let at = value.as_str()?;
    let whole = at.get(..19)?;
    matches!(at.get(19..)?, "Z" | ".000Z")
        .then(|| event::parse_rfc3339(&format!("{whole}Z")))
        .flatten()
}

/// What the desk shows of each tournament.
fn events(found: &Value) -> Value {
    let list = found.as_array().map(Vec::as_slice).unwrap_or_default();
    list.iter()
        .take(32)
        .map(|t| {
            let actions: Vec<Value> = t["actions"]
                .as_array()
                .map(|actions| actions.iter().take(12).map(text).collect())
                .unwrap_or_default();
            let mut event = Map::new();
            event.insert("id".into(), text(&t["id"]));
            event.insert("title".into(), text(&t["title"]));
            event.insert("status".into(), text(&t["state"]));
            event.insert(
                "starts_at".into(),
                json!(unix(&t["starts_at"]).unwrap_or(0)),
            );
            event.insert("games_to_win".into(), number(&t["games_to_win"]));
            event.insert(
                "format".into(),
                json!(if t["format"] == "double" {
                    "double"
                } else {
                    "single"
                }),
            );
            // Staff mark an event official (docs/design/TOURNAMENT_CIRCUIT.md); absent is community.
            event.insert("official".into(), json!(t["official"].is_object()));
            event.insert(
                "check_in".into(),
                json!(t["check_in"].as_bool().unwrap_or(false)),
            );
            event.insert("cap".into(), json!(t["cap"].as_u64().unwrap_or(0)));
            let entrants = t["entrants"].as_array().map_or(0, Vec::len);
            event.insert("signed_up".into(), json!(entrants));
            event.insert(
                "discord".into(),
                json!(t["discord"].as_bool().unwrap_or(false)),
            );
            event.insert("actions".into(), json!(actions));
            Value::Object(event)
        })
        .collect()
}

/// What the desk shows of each set: its players by name, its score, and its
/// state in the desk's words.
pub(super) fn sets(found: &Value) -> Vec<Value> {
    let entrants = found["entrants"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let names: Map<String, Value> = entrants
        .iter()
        .filter_map(|e| Some((e["ember_id"].as_str()?.to_owned(), text(&e["name"]))))
        .collect();
    // An entrant by Ember ID with their seed: the site seeds in sign-up order.
    let entrant = |id: &str| {
        entrants
            .iter()
            .enumerate()
            .find(|(_, e)| e["ember_id"] == id)
            .map(|(at, e)| (at + 1, e))
    };
    let list = found["sets"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    list.iter()
        .take(MAX_SETS)
        .map(|set| {
            let players: Vec<Value> = (0..2)
                .map(|slot| {
                    set["entries"][slot]
                        .as_str()
                        .and_then(|id| names.get(id).cloned())
                        .unwrap_or(json!(""))
                })
                .collect();
            let held = set["held"].as_bool().unwrap_or(false);
            let state = if set["winner"].is_string() {
                "done"
            } else if held {
                "held"
            } else if set["underway"].as_bool().unwrap_or(false) {
                "playing"
            } else if set["status"] == "open" {
                "waiting"
            } else {
                "not_ready"
            };
            let mut shown = Map::new();
            shown.insert("id".into(), text(&set["id"]));
            shown.insert("round".into(), number(&set["round"]));
            shown.insert("round_label".into(), text(&set["round_label"]));
            shown.insert("players".into(), json!(players));
            // One score for each of the set's two players.
            if let Some(scores) = set["scores"].as_array() {
                let scores: Vec<Value> = scores.iter().take(2).map(number).collect();
                shown.insert("score".into(), json!(scores));
            }
            shown.insert("desk_state".into(), json!(state));
            shown.insert("held".into(), json!(held));
            // Held for the stream (on deck, or by the desk), and when it lets go.
            shown.insert("start_held".into(), json!(set["start_held"] == true));
            shown.insert("on_deck".into(), json!(set["on_deck"] == true));
            if let Some(at) = unix_any(&set["release_at"]) {
                shown.insert("release_at".into(), json!(at));
            }
            // Each side's Ember ID, which a fix by hand names its players by.
            shown.insert(
                "entries".into(),
                json!([0, 1].map(|slot| set["entries"][slot].as_str().unwrap_or_default())),
            );
            if set["ember_match"].is_string() {
                shown.insert("match_id".into(), text(&set["ember_match"]));
            }
            // The site's `both_ready` for the match the set has now, which only
            // its staff are sent: when both players were first ready at their
            // table (the notice, once per match), and whether both are ready
            // right now with no game started (the mark). Left out otherwise.
            let ready = &set["both_ready"];
            if set["ember_match"].is_string() && ready["ember_match"] == set["ember_match"] {
                if let Some(at) = unix_any(&ready["at"]) {
                    shown.insert("ready_at".into(), json!(at));
                }
                if ready["now"] == true {
                    shown.insert("both_ready".into(), json!(true));
                }
            }
            shown.insert("position".into(), number(&set["position"]));
            // Each player's seed, check-in and whether they play without an Ember ID.
            let each = |slot: usize| set["entries"][slot].as_str().and_then(|id| entrant(id));
            let slots = [each(0), each(1)];
            shown.insert(
                "seeds".into(),
                json!(slots.map(|e| e.map_or(0, |(seed, _)| seed))),
            );
            shown.insert(
                "checked_in".into(),
                json!(slots.map(|e| e.is_some_and(|(_, e)| e["checked_in"] == true))),
            );
            shown.insert(
                "test".into(),
                json!(slots.map(|e| e.is_some_and(|(_, e)| e["test"] == true))),
            );
            shown.insert("characters".into(), characters(set));
            shown.insert("results".into(), results(set));
            if let Some(link) = link(set) {
                shown.insert("link".into(), link);
            }
            if let Some(since) = unix_any(&set["open_since"]) {
                shown.insert("open_since".into(), json!(since));
            }
            if set["forfeit"].is_string() {
                shown.insert("forfeit".into(), text(&set["forfeit"]));
            }
            Value::Object(shown)
        })
        .collect()
}

/// Each side's fighter code in the set's latest game that names one: the
/// bridge's live games while it is played, the reported facts after.
fn characters(set: &Value) -> Value {
    let live = set["live_games"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let from_live = live.iter().rev().find_map(|game| {
        let c = &game["characters"];
        (c[0].is_string() || c[1].is_string()).then(|| json!([code(&c[0]), code(&c[1])]))
    });
    let facts = set["facts"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let from_facts = facts.iter().rev().find_map(|game| {
        let f = &game["fighters"];
        f.is_array()
            .then(|| json!([code(&f[0]["character"]), code(&f[1]["character"])]))
    });
    from_live.or(from_facts).unwrap_or(json!([null, null]))
}

/// The connection in the set's latest live game that says one, as the desk
/// shows it: relayed when either side's game went through a relay, and the
/// longer of the two round trips. None when no game said.
fn link(set: &Value) -> Option<Value> {
    let live = set["live_games"].as_array()?;
    live.iter().rev().find_map(|game| {
        let sides: Vec<(bool, u64)> = game["links"]
            .as_array()?
            .iter()
            .take(2)
            .filter_map(|side| {
                let rtt = side["rtt_ms"]
                    .as_u64()
                    .filter(|rtt| (1..=999).contains(rtt))?;
                match side["path"].as_str()? {
                    "direct" => Some((false, rtt)),
                    "relayed" => Some((true, rtt)),
                    _ => None,
                }
            })
            .collect();
        let rtt = sides.iter().map(|(_, rtt)| *rtt).max()?;
        let relayed = sides.iter().any(|(relayed, _)| *relayed);
        Some(json!({ "relayed": relayed, "rtt_ms": rtt }))
    })
}

/// A fighter code (`RYU`) or null.
fn code(value: &Value) -> Value {
    match value.as_str() {
        Some(c) if (2..=4).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_alphanumeric()) => {
            json!(c)
        }
        _ => Value::Null,
    }
}

/// Each game so far, by the slot that won it (0 or 1) or 2 for one in
/// review: the live games while the set is played, its reported games after.
fn results(set: &Value) -> Value {
    if let Some(live) = set["live_games"].as_array().filter(|live| !live.is_empty()) {
        let shown: Vec<Value> = live
            .iter()
            .take(16)
            .filter_map(|game| {
                if game["review"] == true {
                    return Some(json!(2));
                }
                game["winner"].as_u64().filter(|w| *w < 2).map(|w| json!(w))
            })
            .collect();
        return json!(shown);
    }
    let games = set["games"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let shown: Vec<Value> = games
        .iter()
        .take(16)
        .filter_map(|winner| {
            (0..2)
                .find(|slot| set["entries"][*slot] == *winner)
                .map(|slot| json!(slot))
        })
        .collect();
    json!(shown)
}

/// A time the site sent as `2026-11-10T20:00:00.123Z` in Unix seconds, any
/// milliseconds dropped.
pub(super) fn unix_any(value: &Value) -> Option<u64> {
    let at = value.as_str()?;
    unix(&json!(format!("{}Z", at.get(..19)?)))
}

/// Names from a list the site sent, at most `most`.
fn names(value: &Value, most: usize) -> Value {
    json!(
        value
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .take(most)
            .map(text)
            .collect::<Vec<_>>()
    )
}

/// The tournament as the desk's header and side panes show it: its format,
/// check-in count and stream; with the site's attention answer, what needs
/// the organizer, each played set's messages and the sets decided last.
fn board(found: &Value, attention: Option<&Value>) -> Value {
    let entrants = found["entrants"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    // The desk shows table 1's live sets only; its replays are the hub's.
    let stream = &found["stream"];
    let live = |v: &&Value| !v.as_str().is_some_and(hub::is_replay);
    let queue: Vec<Value> = stream["queue"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter(live)
        .take(8)
        .map(text)
        .collect();
    let mut board = json!({
        "title": text(&found["title"]),
        "state": text(&found["state"]),
        "format": text(&found["format"]),
        "rounds": number(&found["rounds"]),
        "games_to_win": number(&found["games_to_win"]),
        "entrants": entrants.len(),
        "checked_in": entrants.iter().filter(|e| e["checked_in"] == true).count(),
        "check_in": found["check_in"] == true,
        // The break between stream sets: 60 s unless the organizer set it.
        "stream": {
            "set": Some(&stream["set"]).filter(live).map_or(Value::Null, text),
            "queue": queue,
            "break_secs": stream["break_secs"].as_u64().unwrap_or(60).min(600),
        },
    });
    let Some(a) = attention else { return board };
    let list = |key: &str| {
        a[key]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .to_vec()
    };
    let needs: Vec<Value> = list("sets")
        .iter()
        .take(32)
        .map(|n| {
            json!({ "set": text(&n["set"]), "reason": text(&n["reason"]),
                "since": unix_any(&n["since"]).unwrap_or(0), "names": names(&n["not_reached"], 2) })
        })
        .collect();
    let messages: Vec<Value> = list("messages")
        .iter()
        .take(MAX_SETS)
        .map(|m| {
            let p = &m["players"];
            json!({ "set": text(&m["set"]),
                "dm": [text(&p[0]["dm"]), text(&p[1]["dm"])],
                "ready": [p[0]["ready"] == true, p[1]["ready"] == true] })
        })
        .collect();
    let done: Vec<Value> = list("done")
        .iter()
        .take(3)
        .map(|d| json!({ "set": text(&d["set"]), "at": unix_any(&d["at"]).unwrap_or(0) }))
        .collect();
    board["needs"] = json!(needs);
    board["unlinked"] = names(&a["unlinked"], 8);
    board["not_checked_in"] = names(&a["not_checked_in"], 8);
    board["waiting_minutes"] = number(&a["waiting_minutes"]);
    board["messages"] = json!(messages);
    board["done"] = json!(done);
    board
}

/// The set's games from its Ember match, and the match's revision a
/// decision names; a game waiting for review says the set needs it.
fn games(shown: &mut Value, found: &Value) {
    let games: Vec<Value> = found["games"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .take(16)
        .map(|game| {
            json!({
                "attempt_id": text(&game["attempt_id"]),
                "outcome": text(&game["outcome"]),
                "state": text(&game["state"]),
            })
        })
        .collect();
    if games.iter().any(|game| game["state"] == "review") && shown["desk_state"] == "playing" {
        shown["desk_state"] = json!("needs_review");
    }
    shown["games"] = json!(games);
    shown["revision"] = match &found["revision"] {
        Value::Number(n) => json!(n.to_string()),
        other => text(other),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_desks_own_paths_are_sent() {
        assert_eq!(verb_of("/tournaments"), Some(Verb::Post));
        assert_eq!(verb_of("/tournaments/weekly_3"), Some(Verb::Patch));
        assert_eq!(verb_of("/tournaments/weekly_3/state"), Some(Verb::Put));
        assert_eq!(verb_of("/tournaments/weekly_3/stream"), Some(Verb::Put));
        assert_eq!(verb_of("/tournaments/w/streams/1"), Some(Verb::Put));
        assert_eq!(verb_of("/tournaments/w/streams/3"), Some(Verb::Put));
        assert_eq!(verb_of("/tournaments/w/streams/2/items"), Some(Verb::Post));
        assert_eq!(
            verb_of("/tournaments/w/streams/0/advance"),
            Some(Verb::Post)
        );
        assert_eq!(verb_of("/tournaments/w/streams/1/move"), Some(Verb::Post));
        // Go now: the site lets go of the table's held set, the one on it first.
        assert_eq!(verb_of("/tournaments/w/streams/2/go"), Some(Verb::Post));
        assert_eq!(verb_of("/tournaments/w/chat"), Some(Verb::Post));
        assert_eq!(verb_of("/tournaments/w/chat/42"), Some(Verb::Delete));
        for end in ["hold", "call", "adjudications", "watch", "fix"] {
            assert_eq!(
                verb_of(&format!("/tournaments/w/sets/r1-2/{end}")),
                Some(Verb::Post),
                "{end}"
            );
        }
        for path in [
            "/tournaments/",
            "/tournaments/w/entrants",
            "/tournaments/w/sets/r1-2/result",
            "/tournaments/w/sets/../hold",
            "/tournaments/a.b",
            "/tournaments/w/state/x",
            "/tournaments/w/streams/4",
            "/tournaments/w/streams/4/items",
            "/tournaments/w/streams/4/move",
            "/tournaments/w/streams/4/go",
            "/tournaments/w/streams/1/queue",
            "/tournaments/w/chat/x1",
            "/tournaments/w/chat/12345678901",
            "/organizer-invites",
            "/v1/sessions",
        ] {
            assert_eq!(verb_of(path), None, "{path}");
        }
    }

    #[test]
    fn a_tournament_keeps_what_the_desk_shows() {
        let found = json!([{
            "id": "weekly_3", "title": "Weekly", "state": "sign_ups", "starts_at": "2026-11-12T19:00:00.000Z",
            "games_to_win": 3, "format": "double", "check_in": true, "cap": null, "discord": true, "organizers": ["1"],
            "entrants": [{ "discord": "1" }, { "discord": "2" }], "actions": ["close_sign_ups", "start"], "log": [],
        }]);
        assert_eq!(
            events(&found)[0],
            json!({ "id": "weekly_3", "title": "Weekly", "status": "sign_ups", "starts_at": 1_794_510_000,
                "games_to_win": 3, "format": "double", "official": false, "check_in": true, "cap": 0,
                "signed_up": 2, "discord": true,
                "actions": ["close_sign_ups", "start"] })
        );
        assert_eq!(unix(&json!("2026-11-12T19:00:00.500Z")), None);
        assert_eq!(unix(&Value::Null), None);
    }

    // What the site sends in a number's place is passed on only as a number:
    // a text, a list or an object of any size is not.
    #[test]
    fn the_desks_numbers_are_only_numbers() {
        let long = "x".repeat(MAX_ANSWER / 2);
        let found = json!([{ "id": "weekly_3", "games_to_win": long }]);
        assert_eq!(events(&found)[0]["games_to_win"], Value::Null);
        let found = json!([{ "id": "weekly_3", "games_to_win": { "a": [1, 2, 3] } }]);
        assert_eq!(events(&found)[0]["games_to_win"], Value::Null);
        let found = json!({ "sets": [
            { "id": "r1-1", "round": [long], "scores": [2, long, 1, 0] },
            { "id": "r1-2", "round": -2, "scores": { "a": 1 } },
        ] });
        let shown = sets(&found);
        assert_eq!(shown[0]["round"], Value::Null);
        assert_eq!(shown[0]["score"], json!([2, null]));
        assert_eq!(shown[1]["round"], json!(-2));
        assert!(shown[1].get("score").is_none());
        assert!(serde_json::to_vec(&shown).unwrap().len() < 1024);
    }

    #[test]
    fn a_set_says_both_players_are_ready_only_for_the_match_it_has_now() {
        let set = |ember_match: Value, both_ready: Value| {
            json!({ "id": "r1-1", "round": 1, "entries": ["emb_a", "emb_b"], "winner": null,
                "status": "open", "ember_match": ember_match, "both_ready": both_ready })
        };
        let at = "2026-12-08T20:00:00.000Z";
        let found = json!({ "entrants": [], "sets": [
            set(json!("emt_1"), json!({ "ember_match": "emt_1", "at": at, "now": true })),
            // Ready once, not now: one took Ready back, or a game started.
            set(json!("emt_1"), json!({ "ember_match": "emt_1", "at": at })),
            set(json!("emt_1"), json!({ "ember_match": "emt_1", "at": at, "started": true })),
            // A new match after an attempt both were ready in.
            set(json!("emt_2"), json!({ "ember_match": "emt_1", "at": at, "now": true })),
            set(json!("emt_1"), Value::Null),
            set(Value::Null, Value::Null),
        ] });
        let shown = sets(&found);
        assert_eq!(shown[0]["both_ready"], true);
        for told in &shown[..3] {
            assert_eq!(told["ready_at"], json!(1_796_760_000u64), "{told}");
        }
        for other in &shown[1..] {
            assert!(other.get("both_ready").is_none(), "{other}");
        }
        for other in &shown[3..] {
            assert!(other.get("ready_at").is_none(), "{other}");
        }
    }

    #[test]
    fn a_set_carries_seeds_check_in_fighters_and_games() {
        let found = json!({
            "entrants": [
                { "ember_id": "emb_a", "name": "Kuro", "checked_in": true },
                { "ember_id": "emb_b", "name": "Velvet", "checked_in": false, "test": true },
            ],
            "sets": [
                { "id": "r1-1", "round": 1, "position": 0, "entries": ["emb_b", "emb_a"], "winner": null, "underway": true,
                  "status": "open", "open_since": "2026-11-12T19:00:00.250Z", "start_held": true,
                  "on_deck": true, "release_at": "2026-11-12T19:01:00.000Z",
                  "live_games": [{ "winner": 1, "characters": ["RYU", "CMY"], "review": false,
                                   "links": [{ "path": "direct", "rtt_ms": 38 }, { "path": "relayed", "rtt_ms": 61 }] },
                                 { "winner": null, "characters": [null, null], "review": true,
                                   "links": [{ "path": "lan", "rtt_ms": 5 }, null] }] },
                { "id": "r1-2", "round": 1, "position": 1, "entries": ["emb_a", "emb_b"], "winner": "emb_a",
                  "scores": [2, 0], "games": ["emb_a", "emb_a"], "forfeit": "no_show",
                  "facts": [null, { "fighters": [{ "character": "KEN" }, { "character": "<b>" }], "rounds": [] }] },
            ],
        });
        let shown = sets(&found);
        assert_eq!(shown[0]["seeds"], json!([2, 1]));
        assert_eq!(shown[0]["checked_in"], json!([false, true]));
        assert_eq!(shown[0]["test"], json!([true, false]));
        assert_eq!(shown[0]["characters"], json!(["RYU", "CMY"]));
        assert_eq!(shown[0]["results"], json!([1, 2]));
        assert_eq!(shown[0]["open_since"], json!(1_794_510_000));
        assert_eq!(shown[0]["position"], json!(0));
        // The latest game that says how it was played: relayed on either
        // side is relayed, and the longer round trip shows.
        assert_eq!(shown[0]["link"], json!({ "relayed": true, "rtt_ms": 61 }));
        assert!(shown[1].get("link").is_none());
        assert_eq!(shown[0]["start_held"], true);
        assert_eq!(shown[1]["start_held"], false);
        assert_eq!(shown[0]["entries"], json!(["emb_b", "emb_a"]));
        assert_eq!(shown[0]["on_deck"], true);
        assert_eq!(shown[0]["release_at"], json!(1_794_510_060u64));
        assert!(shown[1].get("release_at").is_none());
        assert_eq!(shown[1]["characters"], json!(["KEN", null]));
        assert_eq!(shown[1]["results"], json!([0, 0]));
        assert_eq!(shown[1]["forfeit"], "no_show");
    }

    #[test]
    fn the_board_says_what_needs_the_organizer() {
        let found = json!({
            "title": "Weekly", "state": "live", "format": "double", "rounds": 3, "games_to_win": 2, "check_in": true,
            "entrants": [{ "checked_in": true }, { "checked_in": false }, { "checked_in": true }],
            "stream": { "set": "r2-1", "queue": ["r2-2", "replay:r1-1:2", 7] },
        });
        let bare = board(&found, None);
        assert_eq!(bare["checked_in"], 2);
        assert_eq!(bare["entrants"], 3);
        assert_eq!(
            bare["stream"],
            json!({ "set": "r2-1", "queue": ["r2-2", null], "break_secs": 60 })
        );
        assert!(bare.get("needs").is_none());
        let replaying = json!({ "stream": { "set": "replay:r1-1", "queue": [] } });
        assert_eq!(board(&replaying, None)["stream"]["set"], Value::Null);
        let attention = json!({
            "sets": [{ "set": "r1-1", "reason": "waiting", "since": "2026-11-12T19:00:00.000Z", "players": ["a", "b"] },
                     { "set": "r1-2", "reason": "not_reached", "since": null, "not_reached": ["Velvet"] }],
            "unlinked": ["Test Pad 2"], "not_checked_in": [], "waiting_minutes": 5,
            "messages": [{ "set": "r1-1", "players": [{ "dm": "delivered", "ready": true }, { "dm": null, "ready": false }] }],
            "done": [{ "set": "r1-3", "at": "2026-11-12T19:05:00.000Z" }],
        });
        let full = board(&found, Some(&attention));
        assert_eq!(
            full["needs"][0],
            json!({ "set": "r1-1", "reason": "waiting", "since": 1_794_510_000, "names": [] })
        );
        assert_eq!(full["needs"][1]["names"], json!(["Velvet"]));
        assert_eq!(full["unlinked"], json!(["Test Pad 2"]));
        assert_eq!(
            full["messages"][0],
            json!({ "set": "r1-1", "dm": ["delivered", null], "ready": [true, false] })
        );
        assert_eq!(
            full["done"],
            json!([{ "set": "r1-3", "at": 1_794_510_300 }])
        );
        assert_eq!(full["waiting_minutes"], 5);
    }

    #[test]
    fn a_set_shows_its_players_by_name_and_its_state() {
        let found = json!({
            "entrants": [{ "ember_id": "emb_a", "name": "Kuro" }, { "ember_id": "emb_b", "name": "Velvet" }],
            "sets": [
                { "id": "r1-1", "round": 1, "round_label": "Semifinals", "entries": ["emb_a", "emb_b"], "winner": null,
                  "scores": null, "underway": true, "held": false, "status": "open", "ember_match": "emt_1" },
                { "id": "r1-2", "round": 1, "entries": ["emb_b", null], "winner": null, "underway": false, "held": true, "status": "pending" },
                { "id": "r2-1", "round": 2, "entries": ["emb_a", "emb_b"], "winner": "emb_a", "scores": [2, 1], "underway": true, "status": "decided" },
            ],
        });
        let shown = sets(&found);
        assert_eq!(shown[0]["players"], json!(["Kuro", "Velvet"]));
        assert_eq!(shown[0]["desk_state"], "playing");
        assert_eq!(shown[0]["match_id"], "emt_1");
        assert!(shown[0].get("score").is_none());
        assert_eq!(
            [&shown[1]["desk_state"], &shown[1]["players"]],
            [&json!("held"), &json!(["Velvet", ""])]
        );
        assert_eq!(
            [&shown[2]["desk_state"], &shown[2]["score"]],
            [&json!("done"), &json!([2, 1])]
        );

        let mut set = shown[0].clone();
        games(
            &mut set,
            &json!({ "revision": 7, "games": [{ "attempt_id": "att_1", "seq": 1, "outcome": null, "state": "review" }] }),
        );
        assert_eq!(set["desk_state"], "needs_review");
        assert_eq!(set["revision"], "7");
        assert_eq!(
            set["games"],
            json!([{ "attempt_id": "att_1", "outcome": null, "state": "review" }])
        );
    }
}
