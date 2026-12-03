//! A tournament's board (`brackets.board`) against a mock site and a mock
//! Discord: posted once in each channel, edited in place when the event
//! changes, left alone when it did not, posted again when deleted; the news
//! then leaves results out and still calls the players.
mod support;

use std::sync::{Arc, Mutex};

use ember_notifier::{Brackets, Clock, Config, Discord, Notifier};
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, base_config};

const OWN: &str = "/own/123456789012345678/own-token";
const MESSAGE: &str = "1300000000000000001";
const NOW: u64 = 1_796_493_600;

struct Site {
    version: String,
    items: Vec<Value>,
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
                json!({ "tournaments": [{ "id": "weekly", "last": state.items.len(), "webhook": "https://discord.com/api/webhooks/123456789012345678/own-token" }] }).to_string(),
            ),
            "/tournaments/weekly/overlay" => (200, overlay(&state.version).to_string()),
            "/tournaments/weekly/feed" => (200, json!({ "items": state.items }).to_string()),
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
            json!({ "n": 1, "kind": "set_done", "set": "r1-1", "text": "Semifinals: P1 beats P4 2-0." }),
            json!({ "n": 2, "kind": "upset", "set": "r1-1", "text": "Upset: seed 4 P4." }),
            json!({ "n": 3, "kind": "set_live", "set": "r1-2", "text": "Semifinals: P2 vs P3 is live.", "mentions": ["274220342558756145"] }),
        ],
    }));
    let site = site(state).await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let notifier =
        Notifier::new(config("board-news", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.news_round().await;
    let news: Vec<Logged> = to(&discord, Method::POST)
        .into_iter()
        .filter(|request| !request.body["embeds"].is_array())
        .collect();
    assert_eq!(news.len(), 1);
    assert_eq!(
        news[0].body["content"],
        "Semifinals: P2 vs P3 is live. <@274220342558756145>"
    );
}
