//! Presses on a player's set message over Discord's HTTP interactions,
//! against a mock bracket site and a mock Discord API: Ready greys its
//! button in the same message, Problem's form reaches the site as the
//! player, and a refusal is told to the presser alone.
mod support;

use std::sync::{Arc, Mutex};

use ed25519_dalek::{Signer, SigningKey};
use ember_notifier::{Brackets, Clock, Config, Discord, Interactions, Notifier};
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, base_config};

const ANN: &str = "274220342558756145";
const BOB: &str = "80351110224678912";
const TOKEN: &str = "interaction-token_1";
const MESSAGE: &str = "1300000000000000001";

/// When the feed item was written: a minute ago, so the notifier, whose clock
/// is the real one here, does not skip it as stale.
fn at() -> String {
    ember_protocol::event::rfc3339(support::unix_now() - 60)
}

fn signing_key() -> SigningKey {
    SigningKey::from_bytes(&[9u8; 32])
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A site with one live set whose event asks for Ready; `ready` answers
/// the Ready press.
async fn site(ready: (u16, String)) -> Mock {
    let item = json!({
        "n": 1, "at": at(), "kind": "set_live", "set": "r1-1", "text": "x",
        "dm": {
            "set": "r1-1", "ember_match": "emt_one", "title": "Friday Cup", "round_label": "Semifinals",
            "games_to_win": 2, "ready": true,
            "players": [{ "discord": ANN, "name": "Ann" }, { "discord": BOB, "name": "Bob" }],
        },
    });
    let ready = Arc::new(Mutex::new(ready));
    Mock::start(
        move |request| match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "cup", "state": "live", "last": 1 }] }).to_string(),
            ),
            ("GET", "/tournaments/cup/feed") => (200, json!({ "items": [item] }).to_string()),
            ("POST", "/tournaments/cup/sets/r1-1/ready") => ready.lock().unwrap().clone(),
            ("POST", "/tournaments/cup/sets/r1-1/problem") => (204, String::new()),
            ("POST", "/tournaments/cup/sets/r1-1/dms") => (204, String::new()),
            _ => (404, "{}".into()),
        },
    )
    .await
}

async fn discord() -> Mock {
    Mock::start(
        |request: &Logged| match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/users/@me/channels") => (
                200,
                json!({ "id": request.body["recipient_id"] }).to_string(),
            ),
            _ => (200, json!({ "id": MESSAGE }).to_string()),
        },
    )
    .await
}

fn config(name: &str, site: &Mock, discord: &Mock) -> Config {
    let mut config = base_config(name);
    config.discord = Some(Discord {
        webhook_url: None,
        username: "Ember".into(),
        interactions: Some(Interactions {
            application_id: "app1".into(),
            public_key: hex(signing_key().verifying_key().as_bytes()),
            api_base: discord.origin.clone(),
            bot_token: Some("test-bot-token".into()),
            guild_id: None,
        }),
    });
    config.brackets = Some(Brackets {
        base: site.origin.clone(),
        token: "site-bot-token".into(),
        feed: false,
        feed_secs: 3600,
        webhooks: "https://discord.com/api/webhooks".into(),
        roles: None,
        dms: true,
        bridge_id: Some("brg_test".into()),
        board: false,
        replays: None,
        link_help: None,
    });
    config
}

/// Sends each player their message, then serves interactions on the same
/// database (without sending again); the interactions URL.
async fn serve(name: &str, site: &Mock, discord: &Mock) -> String {
    let config = config(name, site, discord);
    let now = support::unix_now();
    Notifier::new(config.clone(), Clock::frozen(now))
        .unwrap()
        .dm_round()
        .await;
    let mut serving = config;
    serving.brackets.as_mut().unwrap().dms = false;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!(
        "http://{}/discord/interactions",
        listener.local_addr().unwrap()
    );
    Notifier::new(serving, Clock::default())
        .unwrap()
        .start(listener)
        .unwrap();
    url
}

async fn send(url: &str, interaction: Value) -> Value {
    let body = interaction.to_string();
    let timestamp = support::unix_now().to_string();
    let signature = signing_key().sign(format!("{timestamp}{body}").as_bytes());
    let response = reqwest::Client::new()
        .post(url)
        .header("x-signature-ed25519", hex(&signature.to_bytes()))
        .header("x-signature-timestamp", timestamp)
        .body(body)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

/// A press in Ann's DM with the bot.
fn press(kind: u8, data: Value) -> Value {
    json!({ "type": kind, "token": TOKEN, "user": { "id": ANN, "username": "ann" }, "data": data })
}

#[tokio::test]
async fn ready_tells_the_site_and_greys_the_button_in_the_same_message() {
    let site = site((200, json!({ "ready": [ANN] }).to_string())).await;
    let discord = discord().await;
    let url = serve("press-ready", &site, &discord).await;
    let sent = discord
        .requests()
        .into_iter()
        .find(|request| request.path == format!("/channels/{ANN}/messages"))
        .unwrap();
    let ready = &sent.body["components"][0]["components"][1];
    assert_eq!(
        (ready["custom_id"].as_str(), ready["disabled"].as_bool()),
        (Some("dm:ready:cup:r1-1"), Some(false))
    );

    let answer = send(
        &url,
        press(
            3,
            json!({ "custom_id": "dm:ready:cup:r1-1", "component_type": 2 }),
        ),
    )
    .await;
    assert_eq!(answer, json!({ "type": 6 }));
    let edit = discord
        .wait_for(
            Method::PATCH,
            &format!("/webhooks/app1/{TOKEN}/messages/@original"),
        )
        .await;
    let buttons = &edit.body["components"][0]["components"];
    assert_eq!(
        buttons[0]["url"],
        "https://embernetplay.link/m#brg_test/emt_one"
    );
    assert_eq!(
        (
            buttons[1]["label"].as_str(),
            buttons[1]["disabled"].as_bool()
        ),
        (Some("Ready"), Some(true))
    );
    let asked = site
        .requests()
        .into_iter()
        .find(|request| request.path.ends_with("/ready"))
        .unwrap();
    assert_eq!(asked.headers["x-discord-user"], ANN);
    assert_eq!(asked.headers["authorization"], "Bearer site-bot-token");
}

#[tokio::test]
async fn a_refused_ready_is_told_to_the_presser_alone() {
    let site = site((409, json!({ "error": "the set is over" }).to_string())).await;
    let discord = discord().await;
    let url = serve("press-ready-refused", &site, &discord).await;
    send(
        &url,
        press(
            3,
            json!({ "custom_id": "dm:ready:cup:r1-1", "component_type": 2 }),
        ),
    )
    .await;
    let told = discord
        .wait_for(Method::POST, &format!("/webhooks/app1/{TOKEN}"))
        .await;
    assert_eq!(told.body["content"], "That did not work: the set is over.");
    assert_eq!(told.body["flags"], 64);
    assert!(
        !discord
            .requests()
            .iter()
            .any(|request| request.path.ends_with("@original")),
        "the message stays as it was"
    );
}

#[tokio::test]
async fn problem_opens_a_form_whose_text_reaches_the_site_as_the_player() {
    let site = site((200, "{}".into())).await;
    let discord = discord().await;
    let url = serve("press-problem", &site, &discord).await;
    let answer = send(
        &url,
        press(
            3,
            json!({ "custom_id": "dm:problem:cup:r1-1", "component_type": 2 }),
        ),
    )
    .await;
    assert_eq!(answer["type"], 9);
    assert_eq!(answer["data"]["custom_id"], "dm:problem:cup:r1-1");

    let form = json!({
        "custom_id": "dm:problem:cup:r1-1",
        "components": [{ "type": 1, "components": [{ "type": 4, "custom_id": "text", "value": "Cannot connect" }] }],
    });
    assert_eq!(
        send(&url, press(5, form)).await,
        json!({ "type": 5, "data": { "flags": 64 } })
    );
    let edit = discord
        .wait_for(
            Method::PATCH,
            &format!("/webhooks/app1/{TOKEN}/messages/@original"),
        )
        .await;
    assert_eq!(edit.body["content"], "Sent to the organizers.");
    let asked = site
        .requests()
        .into_iter()
        .find(|request| request.path.ends_with("/problem"))
        .unwrap();
    assert_eq!(asked.body, json!({ "text": "Cannot connect" }));
    assert_eq!(asked.headers["x-discord-user"], ANN);
}
