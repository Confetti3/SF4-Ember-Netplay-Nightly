//! Organizer alerts over Discord's HTTP interactions, against a mock bracket
//! site and a mock Discord API: each organizer gets a message, the first
//! press wins, a second is told who handled it, every other organizer's
//! message is edited to say so, and a failed site action gives it back.
mod support;

use std::sync::{Arc, Mutex};

use ed25519_dalek::{Signer, SigningKey};
use ember_notifier::{Brackets, Clock, Config, Discord, Interactions, Notifier};
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, base_config};

const KAI: &str = "274220342558756145";
const RIN: &str = "80351110224678912";
const TOKEN: &str = "interaction-token_1";
const MESSAGE: &str = "1300000000000000001";
const ALERT: &str = "problem-r1-1-1796493540000";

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

/// A site whose feed has one problem alert; `call` answers an organizer's call.
async fn site(call: (u16, String)) -> Mock {
    let item = json!({
        "n": 1, "at": at(), "kind": "alert", "set": "r1-1", "text": "Ann reports a problem in Semifinals.",
        "alert": {
            "id": ALERT, "kind": "problem", "set": "r1-1", "round_label": "Semifinals", "players": ["Ann", "Bob"],
            "from": "Ann", "text": "Cannot connect", "organizers": [KAI, RIN],
        },
    });
    let call = Arc::new(Mutex::new(call));
    Mock::start(
        move |request| match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "cup", "title": "Friday Cup", "state": "live", "last": 1 }] }).to_string(),
            ),
            ("GET", "/tournaments/cup/feed") => (200, json!({ "items": [item] }).to_string()),
            ("POST", "/tournaments/cup/sets/r1-1/call") => call.lock().unwrap().clone(),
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

/// Sends each organizer their message, then serves interactions on the
/// same database (without sending again); the interactions URL and the
/// sending notifier's configuration.
async fn serve(name: &str, site: &Mock, discord: &Mock) -> (String, Config) {
    let config = config(name, site, discord);
    let now = support::unix_now();
    Notifier::new(config.clone(), Clock::frozen(now))
        .unwrap()
        .dm_round()
        .await;
    let mut serving = config.clone();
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
    (url, config)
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

fn press(user: (&str, &str), action: &str) -> Value {
    json!({
        "type": 3, "token": TOKEN,
        "user": { "id": user.0, "username": user.1.to_lowercase(), "global_name": user.1 },
        "data": { "custom_id": format!("al:{action}:cup:{ALERT}"), "component_type": 2 },
    })
}

fn sent_to(discord: &Mock, user: &str) -> Vec<Logged> {
    discord
        .requests()
        .into_iter()
        .filter(|request| {
            request
                .path
                .starts_with(&format!("/channels/{user}/messages"))
        })
        .collect()
}

#[tokio::test]
async fn each_organizer_is_told_the_first_press_wins_and_the_others_see_who() {
    let site = site((204, String::new())).await;
    let discord = discord().await;
    let (url, sending) = serve("alert-done", &site, &discord).await;
    for user in [KAI, RIN] {
        let sent = sent_to(&discord, user);
        assert_eq!(sent.len(), 1);
        assert_eq!(
            sent[0].body["content"],
            "Problem in Semifinals: Ann vs Bob."
        );
        let ids: Vec<&str> = sent[0].body["components"][0]["components"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|button| button["custom_id"].as_str())
            .collect();
        assert_eq!(ids.len(), 3);
        assert_eq!(ids[2], format!("al:done:cup:{ALERT}"));
    }

    let answer = send(&url, press((KAI, "Kai"), "done")).await;
    assert_eq!(
        answer["type"], 7,
        "the presser's own message changes at once"
    );
    assert_eq!(
        answer["data"]["embeds"][0]["description"],
        "Kai marked it handled."
    );
    assert_eq!(
        answer["data"]["components"][0]["components"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    let second = send(&url, press((RIN, "Rin"), "call")).await;
    assert_eq!(
        second,
        json!({ "type": 4, "data": { "content": "Already handled by Kai.", "flags": 64 } })
    );
    assert!(
        !site
            .requests()
            .iter()
            .any(|request| request.path.ends_with("/call")),
        "the losing press does nothing"
    );
    let stranger = send(&url, press(("80351110224678913", "Zed"), "done")).await;
    assert_eq!(
        stranger["data"]["content"],
        "Only this event's organizers can do that."
    );

    // The other organizer's message is edited; the presser's is not sent again.
    Notifier::new(sending, Clock::frozen(support::unix_now()))
        .unwrap()
        .dm_round()
        .await;
    let rin = sent_to(&discord, RIN);
    eprintln!(
        "{:?}",
        rin.iter()
            .map(|r| (
                r.method.clone(),
                r.path.clone(),
                r.body["embeds"][0]["description"].clone()
            ))
            .collect::<Vec<_>>()
    );
    assert_eq!(rin.len(), 2);
    assert_eq!(rin[1].method, Method::PATCH);
    assert_eq!(rin[1].path, format!("/channels/{RIN}/messages/{MESSAGE}"));
    assert_eq!(
        rin[1].body["embeds"][0]["description"],
        "Kai marked it handled."
    );
    assert_eq!(sent_to(&discord, KAI).len(), 1);
}

#[tokio::test]
async fn a_call_goes_to_the_site_as_the_presser_and_a_refusal_gives_the_alert_back() {
    let site = site((
        403,
        json!({ "error": "not an organizer of cup" }).to_string(),
    ))
    .await;
    let discord = discord().await;
    let (url, _) = serve("alert-call", &site, &discord).await;
    assert_eq!(
        send(&url, press((KAI, "Kai"), "call")).await,
        json!({ "type": 6 })
    );
    let told = discord
        .wait_for(Method::POST, &format!("/webhooks/app1/{TOKEN}"))
        .await;
    assert_eq!(
        told.body["content"],
        "That did not work: not an organizer of cup."
    );
    let asked = site
        .requests()
        .into_iter()
        .find(|request| request.path.ends_with("/call"))
        .unwrap();
    assert_eq!(asked.headers["x-discord-user"], KAI);
    // Given back: the next press is taken.
    let answer = send(&url, press((RIN, "Rin"), "done")).await;
    assert_eq!(
        answer["data"]["embeds"][0]["description"],
        "Rin marked it handled."
    );
}

#[tokio::test]
async fn a_call_the_site_takes_edits_the_pressers_message() {
    let site = site((204, String::new())).await;
    let discord = discord().await;
    let (url, _) = serve("alert-called", &site, &discord).await;
    send(&url, press((KAI, "Kai"), "call")).await;
    let edit = discord
        .wait_for(
            Method::PATCH,
            &format!("/webhooks/app1/{TOKEN}/messages/@original"),
        )
        .await;
    assert_eq!(
        edit.body["embeds"][0]["description"],
        "Kai called the players again."
    );
}

#[tokio::test]
async fn two_presses_at_once_have_one_winner() {
    let site = site((204, String::new())).await;
    let discord = discord().await;
    let (url, _) = serve("alert-race", &site, &discord).await;
    let (kai, rin) = tokio::join!(
        send(&url, press((KAI, "Kai"), "done")),
        send(&url, press((RIN, "Rin"), "done"))
    );
    let mut kinds = [kai["type"].as_u64(), rin["type"].as_u64()];
    kinds.sort();
    assert_eq!(kinds, [Some(4), Some(7)]);
    let told = if kai["type"] == 4 { &kai } else { &rin };
    assert!(
        told["data"]["content"]
            .as_str()
            .unwrap()
            .starts_with("Already handled by")
    );
}
