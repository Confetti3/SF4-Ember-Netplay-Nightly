//! A tournament's board (`brackets.board`) against a mock site and a mock
//! Discord: posted once in each channel, edited in place when the event
//! changes, left alone when it did not, posted again when deleted; the news
//! then leaves results out and still calls the players.
mod support;

use std::sync::{Arc, Mutex};

use ember_notifier::{Brackets, Clock, Config, Discord, Notifier};
use ember_protocol::event::Event;
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, base_config};

const OWN: &str = "/own/123456789012345678/own-token";
const MESSAGE: &str = "1300000000000000001";
const NOW: u64 = 1_796_493_600;

struct Site {
    version: String,
    items: Vec<Value>,
    /// Whether set `r1-1`'s replays are archived.
    archived: bool,
}

fn overlay(version: &str) -> Value {
    let set = |id: &str, state: &str, a: (&str, u32, bool), b: (&str, u32, bool)| {
        json!({ "id": id, "round_label": "Semifinals", "state": state, "games_to_win": 2, "games": [],
            "players": [
                { "name": a.0, "seed": 1, "score": a.1, "characters": [], "winner": a.2 },
                { "name": b.0, "seed": 2, "score": b.1, "characters": [], "winner": b.2 }] })
    };
    json!({
        "version": version,
        "tournament": { "id": "weekly", "title": "Weekly", "format": "single", "state": "live", "games_to_win": 2, "team": null, "starts_at": null, "entrants": 4 },
        "casters": [], "stream_set": null, "set": null, "queue": [], "standings": null, "podium": null, "feed": [],
        "bracket": { "rounds": [{ "label": "Semifinals", "sets": [
            set("r1-1", "done", ("P1", 2, true), ("P4", 0, false)),
            set("r1-2", "live", ("P2", 1, false), ("P3", 0, false)),
        ] }] },
    })
}

async fn site(state: Arc<Mutex<Site>>) -> Mock {
    Mock::start(move |request| {
        let state = state.lock().unwrap();
        match request.path.as_str() {
            "/live" => (
                200,
                json!({ "tournaments": [{ "id": "weekly", "title": "Weekly", "last": state.items.len(), "webhook": "https://discord.com/api/webhooks/123456789012345678/own-token" }] }).to_string(),
            ),
            "/tournaments/weekly/overlay" => (200, overlay(&state.version).to_string()),
            "/tournaments/weekly/feed" => (200, json!({ "items": state.items }).to_string()),
            "/tournaments/weekly/replays/r1-1" if state.archived => (
                200,
                json!({ "set": "r1-1", "match": "emt_1", "games": [{ "crc": "0a0b0c0d" }] }).to_string(),
            ),
            _ => (404, "{}".into()),
        }
    })
    .await
}

/// Discord: a post answers its message; an edit answers `edit`.
async fn discord(edit: Arc<Mutex<u16>>) -> Mock {
    Mock::start(move |request: &Logged| match request.method.as_str() {
        "PATCH" => (*edit.lock().unwrap(), json!({ "id": MESSAGE }).to_string()),
        _ => (200, json!({ "id": MESSAGE }).to_string()),
    })
    .await
}

fn config(name: &str, site: &Mock, discord: &Mock) -> Config {
    let mut config = base_config(name);
    config.discord = Some(Discord {
        webhook_url: None,
        username: "Ember".into(),
        interactions: None,
    });
    config.brackets = Some(Brackets {
        base: site.origin.clone(),
        token: "site-bot-token".into(),
        feed: true,
        feed_secs: 3600,
        webhooks: format!("{}/own", discord.origin),
        roles: None,
        dms: false,
        bridge_id: None,
        board: true,
        replays: None,
        link_help: None,
    });
    config
}

fn to(discord: &Mock, method: Method) -> Vec<Logged> {
    discord
        .requests()
        .into_iter()
        .filter(|request| request.method == method && request.path.starts_with(OWN))
        .collect()
}

/// The posts and edits of the board alone (news posts have no embeds).
fn boards(discord: &Mock, method: Method) -> Vec<Logged> {
    to(discord, method)
        .into_iter()
        .filter(|request| request.body["embeds"].is_array())
        .collect()
}

#[tokio::test]
async fn the_board_is_posted_once_then_edited_in_place_only_when_the_event_changes() {
    let state = Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items: vec![],
        archived: false,
    }));
    let site = site(state.clone()).await;
    let edit = Arc::new(Mutex::new(200));
    let discord = discord(edit.clone()).await;
    let notifier = Notifier::new(config("board", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let posts = boards(&discord, Method::POST);
    assert_eq!(posts.len(), 1);
    let post = &posts[0];
    assert_eq!(post.path, OWN);
    assert_eq!(
        post.query, "wait=true&with_components=true",
        "link buttons from a plain webhook"
    );
    let embed = &post.body["embeds"][0];
    assert_eq!(embed["title"], "Weekly · Live");
    assert_eq!(embed["fields"][0]["value"], "P2 1 – 0 P3 · Semifinals");
    assert_eq!(embed["fields"][1]["value"], "**P1** 2 – 0 P4 · Semifinals");
    assert_eq!(
        post.body["components"][0]["components"][0]["url"],
        site.origin.clone() + "/t/weekly"
    );
    assert_eq!(post.body["allowed_mentions"], json!({ "parse": [] }));

    // Nothing changed: nothing sent.
    notifier.news_round().await;
    assert_eq!(discord.requests().len(), 1);

    // A change is an edit of the same message.
    state.lock().unwrap().version = "v2".into();
    notifier.news_round().await;
    let edits = boards(&discord, Method::PATCH);
    assert_eq!(edits.len(), 1);
    assert_eq!(edits[0].path, format!("{OWN}/messages/{MESSAGE}"));
    assert_eq!(edits[0].query, "with_components=true");
    assert_eq!(boards(&discord, Method::POST).len(), 1);

    // Someone deleted it: posted again.
    *edit.lock().unwrap() = 404;
    state.lock().unwrap().version = "v3".into();
    notifier.news_round().await;
    assert_eq!(boards(&discord, Method::POST).len(), 2);
    // An edit Discord refuses otherwise is tried again next round.
    *edit.lock().unwrap() = 500;
    state.lock().unwrap().version = "v4".into();
    notifier.news_round().await;
    notifier.news_round().await;
    assert_eq!(boards(&discord, Method::PATCH).len(), 4);
}

#[tokio::test]
async fn with_a_board_the_news_calls_players_and_leaves_results_out() {
    let state = Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items: vec![
            json!({ "n": 1, "kind": "set_done", "set": "r1-1", "text": "Semifinals: P1 beats P4 2-0.", "result": {
                "round_label": "Semifinals", "players": ["P1", "P4"], "winner": 0, "scores": [2, 0],
                "games": [0, 0], "characters": [["RYU", "BLR"], ["RYU", "VEG"]], "next": ["Final", null] } }),
            json!({ "n": 2, "kind": "upset", "set": "r1-1", "text": "Upset: seed 4 P4." }),
            json!({ "n": 3, "kind": "set_live", "set": "r1-2", "text": "Semifinals: P2 vs P3 is live.", "mentions": ["274220342558756145"] }),
        ],
        archived: false,
    }));
    let site = site(state).await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let notifier =
        Notifier::new(config("board-news", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let news: Vec<Logged> = to(&discord, Method::POST)
        .into_iter()
        .filter(|request| request.body["embeds"][0]["author"].is_null())
        .collect();
    assert_eq!(news.len(), 1, "one message: the call and the result post");
    assert_eq!(news[0].body["content"], "<@274220342558756145>");
    let embeds = news[0].body["embeds"].as_array().unwrap();
    assert_eq!(embeds.len(), 2, "one post per set, the upset in it");
    assert_eq!(embeds[1]["title"], "Semifinals: P2 vs P3 is live.");
    assert_eq!(embeds[1]["footer"]["text"], "Weekly");
    assert_eq!(
        news[0].body["components"][0]["components"][0]["label"],
        "Bracket"
    );
    let results = &embeds[..1];
    assert_eq!(results[0]["title"], "Semifinals · P1 wins");
    assert_eq!(
        results[0]["description"],
        "**P1** 2 – 0 P4\nUpset: seed 4 P4."
    );
    assert_eq!(results[0]["footer"]["text"], "Weekly");
    assert_eq!(results[0]["fields"][0]["value"], "Ryu vs Vega, M. Bison");
    assert_eq!(
        results[0]["fields"][2]["value"],
        "P1 plays Final next\nP4 is out"
    );
}

#[tokio::test]
async fn eleven_results_take_two_messages_and_only_the_first_pings() {
    let result = json!({ "round_label": "Round 1", "players": ["A", "B"], "winner": 0, "scores": [2, 0], "next": [null, null] });
    let mut items: Vec<Value> = (1..=11)
        .map(|n| json!({ "n": n, "kind": "set_done", "set": format!("r1-{n}"), "text": "x", "result": result }))
        .collect();
    items.push(json!({ "n": 12, "kind": "set_live", "set": "r2-1", "text": "Round 2: A vs C is live.", "mentions": ["274220342558756145"] }));
    let site = site(Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items,
        archived: false,
    })))
    .await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let notifier =
        Notifier::new(config("board-many", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let news: Vec<Logged> = to(&discord, Method::POST)
        .into_iter()
        .filter(|request| request.body["embeds"][0]["author"].is_null())
        .collect();
    assert_eq!(news.len(), 2);
    assert_eq!(news[0].body["embeds"].as_array().unwrap().len(), 10);
    assert_eq!(
        news[0].body["allowed_mentions"]["users"],
        json!(["274220342558756145"])
    );
    assert_eq!(news[1].body["embeds"].as_array().unwrap().len(), 2);
    assert!(news[1].body["content"].is_null());
    assert_eq!(news[1].body["allowed_mentions"], json!({ "parse": [] }));
}

fn event(kind: &str, data: Value) -> Event {
    serde_json::from_value(json!({
        "specversion": "1.0",
        "id": format!("evt_eeeeeeee-eeee-4eee-8eee-{:012}", data.to_string().len()),
        "source": "https://bridge.ember.example",
        "type": format!("io.ember.tournament.{kind}.v1"),
        "subject": "matches/x",
        "time": "2026-10-01T00:00:00Z",
        "datacontenttype": "application/json",
        "dataschema": format!("urn:ember:identity-tournament:v1:{kind}"),
        "emberseq": "1",
        "data": data,
    }))
    .unwrap()
}

#[tokio::test]
async fn with_a_board_a_site_sets_match_news_is_left_to_it() {
    let a = "emb1_j25zrhe6yjirrt6lgivzsqfrlszk3sqwxwoa6k2xtkugpmdhvlja";
    let b = "emb1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let site = site(Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items: vec![],
        archived: false,
    })))
    .await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let mut with = config("board-inbox", &site, &discord);
    with.bridge_origin = "https://bridge.ember.example".into();
    let clock = Clock::frozen(NOW);
    let created = |id: &str, metadata: Value| {
        event(
            "match.created",
            json!({ "match_id": id, "state": "ready", "games_to_win": 2, "metadata": metadata,
                "participants": [{ "slot": 0, "participant_id": "p1", "ember_id": a }, { "slot": 1, "participant_id": "p2", "ember_id": b }] }),
        )
    };
    let placed = created(
        "emt_site",
        json!({ "round_label": "Semifinals", "round": "2" }),
    );
    let node = created(
        "emt_node",
        json!({ "round_label": "Final", "tournament_node": "3", "title": "Cup" }),
    );
    let accept = |notifier: &Notifier, event: &Event| {
        let body = serde_json::to_vec(event).unwrap();
        let secret = ember_protocol::webhook::Secret::parse(support::SECRET).unwrap();
        let headers = ember_protocol::webhook::sign(&[&secret], &event.id, NOW, &body).unwrap();
        assert_eq!(notifier.accept(&headers, &body), Ok(true));
    };
    let notifier = Notifier::new(with.clone(), clock.clone()).unwrap();
    accept(&notifier, &placed);
    accept(&notifier, &node);
    let score = |id: &str| {
        event(
            "match.score.changed",
            json!({ "match_id": id, "scores": [{ "ember_id": a, "wins": 1 }, { "ember_id": b, "wins": 0 }] }),
        )
    };
    assert!(notifier.on_the_board(&placed));
    assert!(notifier.on_the_board(&score("emt_site")));
    assert!(
        !notifier.on_the_board(&node),
        "a bridge tournament has no board"
    );
    assert!(!notifier.on_the_board(&score("emt_node")));
    let cancelled = event(
        "match.cancelled",
        json!({ "match_id": "emt_site", "state": "cancelled" }),
    );
    assert!(
        !notifier.on_the_board(&cancelled),
        "a cancelled set is still said"
    );
    // Without a board, everything is posted as before.
    with.brackets.as_mut().unwrap().board = false;
    let without = Notifier::new(with, clock).unwrap();
    assert!(!without.on_the_board(&score("emt_site")));
}

/// Edits of result posts alone (the board's embed has an author).
fn result_edits(discord: &Mock) -> Vec<Logged> {
    to(discord, Method::PATCH)
        .into_iter()
        .filter(|request| request.body["embeds"][0]["author"].is_null())
        .collect()
}

#[tokio::test]
async fn a_result_post_and_the_board_gain_the_replay_once_archived() {
    let state = Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items: vec![
            json!({ "n": 1, "kind": "set_done", "set": "r1-1", "text": "Semifinals: P1 beats P4 2-0.",
            "result": { "round_label": "Semifinals", "players": ["P1", "P4"], "winner": 0, "scores": [2, 0], "next": [null, null] } }),
        ],
        archived: false,
    }));
    let site = site(state.clone()).await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let mut config = config("board-replay", &site, &discord);
    config.brackets.as_mut().unwrap().replays = Some("https://replays.example/".into());
    let notifier = Notifier::new(config, Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let posted: Vec<Logged> = to(&discord, Method::POST)
        .into_iter()
        .filter(|request| request.body["embeds"][0]["author"].is_null())
        .collect();
    assert_eq!(posted.len(), 1);
    assert_eq!(posted[0].query, "wait=true&with_components=true");
    let buttons = &posted[0].body["components"][0]["components"];
    assert_eq!(buttons.as_array().unwrap().len(), 1, "no replay yet");
    assert_eq!(buttons[0]["url"], site.origin.clone() + "/t/weekly");

    // Archived: the post is edited once, and the board links it.
    state.lock().unwrap().archived = true;
    notifier.news_round().await;
    let edited = result_edits(&discord);
    assert_eq!(edited.len(), 1);
    assert_eq!(edited[0].path, format!("{OWN}/messages/{MESSAGE}"));
    assert_eq!(edited[0].query, "with_components=true");
    let buttons = &edited[0].body["components"][0]["components"];
    assert_eq!(buttons[1]["label"], "Replay");
    assert_eq!(buttons[1]["url"], "https://replays.example/?set=emt_1");
    assert_eq!(edited[0].body["allowed_mentions"], json!({ "parse": [] }));
    assert!(edited[0].body["username"].is_null());
    let board = boards(&discord, Method::PATCH)
        .into_iter()
        .rfind(|request| !request.body["embeds"][0]["author"].is_null())
        .expect("the board was edited");
    assert_eq!(
        board.body["embeds"][0]["fields"][1]["value"],
        "**P1** 2 – 0 P4 · Semifinals · [Replay](https://replays.example/?set=emt_1)"
    );
    notifier.news_round().await;
    assert_eq!(result_edits(&discord).len(), 1, "once");
}

#[tokio::test]
async fn an_events_own_channel_that_is_the_shared_one_gets_everything_once() {
    let state = Arc::new(Mutex::new(Site {
        version: "v1".into(),
        items: vec![
            json!({ "n": 1, "kind": "state", "text": "Weekly: Sign-ups are open.", "link": true }),
        ],
        archived: false,
    }));
    let site = site(state).await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let mut config = config("board-shared", &site, &discord);
    // The site lists this same webhook as the event's own channel.
    config.discord.as_mut().unwrap().webhook_url = Some(format!(
        "{}/api/webhooks/123456789012345678/own-token",
        discord.origin
    ));
    let notifier = Notifier::new(config, Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let requests = discord.requests();
    assert!(
        requests
            .iter()
            .all(|request| !request.path.starts_with(OWN))
    );
    let boards = requests
        .iter()
        .filter(|request| !request.body["embeds"][0]["author"].is_null())
        .count();
    let news: Vec<&Logged> = requests
        .iter()
        .filter(|request| request.body["embeds"][0]["author"].is_null())
        .collect();
    assert_eq!((boards, news.len()), (1, 1), "one board, one news post");
    assert_eq!(
        news[0].body["embeds"][0]["title"],
        "Weekly: Sign-ups are open."
    );
    assert_eq!(
        news[0].body["embeds"][0]["url"],
        site.origin.clone() + "/t/weekly"
    );
}
