//! The sign-up and check-in panels against a mock site and a mock Discord:
//! the bot posts them in the event webhook's channel, edits them when the
//! entrants change, closes the sign-up panel when check-in opens, pings
//! only the players still missing, and tells the site once when Discord
//! keeps the bot out of the channel.
mod support;

use std::sync::{Arc, Mutex};

use ember_notifier::{Brackets, Clock, Discord, Interactions, Notifier};
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, base_config};

const CHANNEL: &str = "200000000000000001";
const MESSAGE: &str = "1300000000000000001";
const ANA: &str = "300000000000000001";
const BEN: &str = "300000000000000002";
const NOW: u64 = 1_796_493_600;

struct Site {
    state: String,
    /// (Discord ID, name, checked in).
    entrants: Vec<(&'static str, &'static str, bool)>,
    /// The bodies of the site's discord-problem calls.
    problems: Vec<Value>,
}

async fn site(state: Arc<Mutex<Site>>) -> Mock {
    Mock::start(move |request: &Logged| {
        let mut site = state.lock().unwrap();
        match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "weekly", "title": "Weekly", "state": site.state, "last": 0,
                    "webhook": "https://discord.com/api/webhooks/123456789012345678/own-token" }] })
                .to_string(),
            ),
            ("GET", "/tournaments/weekly") => (
                200,
                json!({ "title": "Weekly", "state": site.state, "format": "single", "games_to_win": 2,
                    "check_in": true,
                    "entrants": site.entrants.iter().map(|(discord, name, checked_in)|
                        json!({ "discord": discord, "name": name, "checked_in": checked_in })).collect::<Vec<_>>() })
                .to_string(),
            ),
            ("PUT", "/tournaments/weekly/discord-problem") => {
                site.problems.push(request.body.clone());
                (200, "{}".into())
            }
            _ => (404, "{}".into()),
        }
    })
    .await
}

/// Discord: the webhook says its channel; bot posts answer `post`.
async fn discord(post: Arc<Mutex<u16>>) -> Mock {
    Mock::start(
        move |request: &Logged| match (request.method.as_str(), request.path.as_str()) {
            ("GET", path) if path.starts_with("/own/") => {
                (200, json!({ "channel_id": CHANNEL }).to_string())
            }
            (_, path) if path.starts_with("/channels/") => {
                let status = *post.lock().unwrap();
                let body = if status == 403 {
                    json!({ "code": 50013 })
                } else {
                    json!({ "id": MESSAGE })
                };
                (status, body.to_string())
            }
            _ => (200, json!({ "id": MESSAGE }).to_string()),
        },
    )
    .await
}

fn notifier(name: &str, site: &Mock, discord: &Mock) -> Notifier {
    let mut config = base_config(name);
    config.discord = Some(Discord {
        webhook_url: None,
        username: "Ember".into(),
        interactions: Some(Interactions {
            application_id: "100000000000000001".into(),
            public_key: "00".repeat(32),
            api_base: discord.origin.clone(),
            bot_token: Some("test-bot-token".into()),
            guild_id: None,
        }),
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
    Notifier::new(config, Clock::frozen(NOW)).unwrap()
}

/// The bot's calls on the channel's messages, by method.
fn bot(discord: &Mock, method: Method) -> Vec<Logged> {
    discord
        .requests()
        .into_iter()
        .filter(|request| request.method == method && request.path.starts_with("/channels/"))
        .collect()
}

fn buttons(body: &Value) -> Vec<Value> {
    body["components"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|row| row["components"].as_array().cloned().unwrap_or_default())
        .collect()
}

#[tokio::test]
async fn the_panels_are_posted_by_the_bot_edited_in_place_and_ping_only_the_missing() {
    let state = Arc::new(Mutex::new(Site {
        state: "sign_ups".into(),
        entrants: vec![(ANA, "Ana", false)],
        problems: vec![],
    }));
    let site = site(state.clone()).await;
    let discord = discord(Arc::new(Mutex::new(200))).await;
    let notifier = notifier("panels", &site, &discord);

    notifier.news_round().await;
    let posts = bot(&discord, Method::POST);
    assert_eq!(posts.len(), 1, "one sign-up panel");
    assert_eq!(posts[0].path, format!("/channels/{CHANNEL}/messages"));
    let ids: Vec<Value> = buttons(&posts[0].body)
        .iter()
        .map(|b| b["custom_id"].clone())
        .collect();
    assert!(ids.contains(&json!("tournament:signup:weekly")), "{ids:?}");
    assert!(ids.contains(&json!("tournament:leave:weekly")), "{ids:?}");

    // Nothing changed: no edit.
    notifier.news_round().await;
    assert_eq!(bot(&discord, Method::POST).len(), 1);
    assert!(bot(&discord, Method::PATCH).is_empty());

    // A new entrant: the same message is edited.
    state.lock().unwrap().entrants.push((BEN, "Ben", false));
    notifier.news_round().await;
    let edits = bot(&discord, Method::PATCH);
    assert_eq!(edits.len(), 1);
    assert_eq!(
        edits[0].path,
        format!("/channels/{CHANNEL}/messages/{MESSAGE}")
    );
    assert!(edits[0].body.to_string().contains("Ben"));

    // Check-in opens with Ana in: the sign-up panel closes, the check-in
    // panel pings Ben alone.
    {
        let mut site = state.lock().unwrap();
        site.state = "check_in".into();
        site.entrants[0].2 = true;
    }
    notifier.news_round().await;
    let edits = bot(&discord, Method::PATCH);
    assert_eq!(edits.len(), 2, "the sign-up panel closed");
    assert!(
        buttons(&edits[1].body)
            .iter()
            .all(|b| b["custom_id"].is_null() || b["disabled"] == true),
        "a closed sign-up panel acts no more"
    );
    let posts = bot(&discord, Method::POST);
    assert_eq!(posts.len(), 2);
    let check_in = &posts[1].body;
    assert_eq!(check_in["allowed_mentions"]["users"], json!([BEN]));
    assert!(
        check_in["content"]
            .as_str()
            .unwrap()
            .contains(&format!("<@{BEN}>"))
    );
    assert!(!check_in["content"].as_str().unwrap().contains(ANA));
    assert!(
        state.lock().unwrap().problems.is_empty(),
        "no problem to report"
    );
}

#[tokio::test]
async fn a_bot_kept_out_of_the_channel_is_reported_to_the_desk_once_then_cleared() {
    let state = Arc::new(Mutex::new(Site {
        state: "sign_ups".into(),
        entrants: vec![],
        problems: vec![],
    }));
    let site = site(state.clone()).await;
    let answer = Arc::new(Mutex::new(403));
    let discord = discord(answer.clone()).await;
    let notifier = notifier("panels-403", &site, &discord);

    notifier.news_round().await;
    notifier.news_round().await;
    {
        let site = state.lock().unwrap();
        assert_eq!(site.problems.len(), 1, "told once: {:?}", site.problems);
        let problem = site.problems[0]["problem"].as_str().unwrap();
        assert!(
            problem.starts_with("Ember bot can't post in this channel"),
            "{problem}"
        );
    }

    *answer.lock().unwrap() = 200;
    notifier.news_round().await;
    let site = state.lock().unwrap();
    assert_eq!(site.problems.len(), 2);
    assert_eq!(
        site.problems[1],
        json!({ "problem": null }),
        "cleared once it posts"
    );
}
