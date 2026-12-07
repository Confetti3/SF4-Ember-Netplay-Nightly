//! Private match messages for sets called on the bracket site, against a
//! mock site and a mock Discord API: one message per player, never twice,
//! none to a test player, Discord's refusals kept and reported back.
mod support;

use std::sync::{
    Arc, Mutex,
    atomic::{AtomicUsize, Ordering},
};

use ember_notifier::{Brackets, Clock, Config, Discord, Interactions, Notifier};
use reqwest::Method;
use serde_json::{Value, json};
use support::{Logged, Mock, Reply, base_config};

const ANN: &str = "274220342558756145";
const BOB: &str = "80351110224678912";
const TESTER: &str = "300000000000000005";
/// 2026-12-05T18:00:00Z, a minute after the items below.
const NOW: u64 = 1_796_493_600;
const AT: &str = "2026-12-05T17:59:00.000Z";

/// A feed item for set `r1-1` with its match and players.
fn item(n: u64, kind: &str, ember_match: &str, players: &[(&str, &str, bool)]) -> Value {
    json!({
        "n": n, "at": AT, "kind": kind, "set": "r1-1", "text": "Semifinals: Ann vs Bob is live.",
        "dm": {
            "set": "r1-1", "ember_match": ember_match, "title": "Friday Cup", "round_label": "Semifinals",
            "players": players.iter().map(|(discord, name, test)| json!({ "discord": discord, "name": name, "test": test })).collect::<Vec<_>>(),
        },
    })
}

/// A site whose one live tournament `cup` has `items` in its feed.
async fn site(items: Arc<Mutex<Vec<Value>>>) -> Mock {
    Mock::start(move |request| {
        let items = items.lock().unwrap();
        match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "cup", "state": "live", "last": items.len() }] })
                    .to_string(),
            ),
            ("GET", "/tournaments/cup/feed") => (200, json!({ "items": *items }).to_string()),
            ("POST", "/tournaments/cup/sets/r1-1/dms") => (204, String::new()),
            _ => (404, "{}".into()),
        }
    })
    .await
}

/// A site like `site` whose first `refused` reports are answered 401.
async fn site_refusing(items: Arc<Mutex<Vec<Value>>>, refused: usize) -> Mock {
    let reports = Arc::new(AtomicUsize::new(0));
    Mock::start(move |request| {
        let items = items.lock().unwrap();
        match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "cup", "state": "live", "last": items.len() }] })
                    .to_string(),
            ),
            ("GET", "/tournaments/cup/feed") => (200, json!({ "items": *items }).to_string()),
            ("POST", "/tournaments/cup/sets/r1-1/dms") => {
                if reports.fetch_add(1, Ordering::SeqCst) < refused {
                    (401, json!({ "error": "unauthorized" }).to_string())
                } else {
                    (204, String::new())
                }
            }
            _ => (404, "{}".into()),
        }
    })
    .await
}

/// A Discord API whose DM channel for a user has the user's ID, and whose
/// message posts answer from `messages`.
async fn discord(messages: impl Fn(&str) -> Reply + Send + Sync + 'static) -> Mock {
    Mock::start_with_headers(move |request: &Logged| {
        match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/users/@me/channels") => (
                200,
                json!({ "id": request.body["recipient_id"] }).to_string(),
                vec![],
            ),
            ("POST", path) if path.starts_with("/channels/") => messages(
                path.trim_start_matches("/channels/")
                    .trim_end_matches("/messages"),
            ),
            ("PATCH", path) if path.starts_with("/channels/") => {
                (200, json!({ "id": MESSAGE }).to_string(), vec![])
            }
            _ => (404, "{}".into(), vec![]),
        }
    })
    .await
}

/// The message ID Discord gives every message the mock takes.
const MESSAGE: &str = "1300000000000000001";

fn delivered(_: &str) -> Reply {
    (200, json!({ "id": MESSAGE }).to_string(), vec![])
}

fn config(name: &str, site: &Mock, discord: &Mock) -> Config {
    let mut config = base_config(name);
    config.discord = Some(Discord {
        webhook_url: None,
        username: "Ember".into(),
        interactions: Some(Interactions {
            application_id: "app1".into(),
            public_key: ed25519_dalek::SigningKey::from_bytes(&[9u8; 32])
                .verifying_key()
                .as_bytes()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect(),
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

/// The users messaged, in order.
fn messaged(discord: &Mock) -> Vec<String> {
    discord
        .requests()
        .into_iter()
        .filter(|request| request.path.ends_with("/messages"))
        .map(|request| {
            request
                .path
                .trim_start_matches("/channels/")
                .trim_end_matches("/messages")
                .to_owned()
        })
        .collect()
}

/// The message edits, in order.
fn edits(discord: &Mock) -> Vec<Logged> {
    discord
        .requests()
        .into_iter()
        .filter(|request| request.method == Method::PATCH)
        .collect()
}

/// What the site was told, report by report.
fn reports(site: &Mock) -> Vec<Value> {
    site.requests()
        .into_iter()
        .filter(|request| request.method == Method::POST)
        .map(|request| request.body)
        .collect()
}

#[tokio::test]
async fn each_player_gets_one_message_never_again_after_a_restart() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(delivered).await;
    let config = config("dms-once", &site, &discord);
    let notifier = Notifier::new(config.clone(), Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN, BOB]);
    let first = discord
        .requests()
        .into_iter()
        .find(|request| request.path == format!("/channels/{ANN}/messages"))
        .unwrap();
    let mut body = first.body.clone();
    assert!(
        body["nonce"]
            .as_str()
            .is_some_and(|nonce| nonce.len() <= 25)
    );
    body.as_object_mut().unwrap().remove("nonce");
    assert_eq!(
        body["content"],
        "You're up: Semifinals vs Bob in Friday Cup."
    );
    assert_eq!(body["allowed_mentions"], json!({ "parse": [] }));
    assert_eq!(body["enforce_nonce"], true);
    let buttons = &body["components"][0]["components"];
    assert_eq!(
        buttons[0]["url"],
        "https://embernetplay.link/m#brg_test/emt_one"
    );
    assert_eq!(buttons[2]["url"], site.origin.clone() + "/t/cup");
    assert_eq!(first.headers["authorization"], "Bot test-bot-token");
    assert_eq!(
        sorted_report(&reports(&site)[0]),
        json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "delivered" }, { "discord": BOB, "state": "delivered" }] })
    );

    // Another round, then a restart on the same database: nothing again.
    notifier.dm_round().await;
    let again = Notifier::new(config, Clock::frozen(NOW + 5)).unwrap();
    again.dm_round().await;
    assert_eq!(messaged(&discord).len(), 2);
    assert_eq!(reports(&site).len(), 1);
}

#[tokio::test]
async fn a_test_builds_scheme_rides_on_the_match_link() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(delivered).await;
    let mut config = config("dms-scheme", &site, &discord);
    config.ember_scheme = Some("ember-test".into());
    let notifier = Notifier::new(config, Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    let first = discord
        .requests()
        .into_iter()
        .find(|request| request.path == format!("/channels/{ANN}/messages"))
        .unwrap();
    assert_eq!(
        first.body["components"][0]["components"][0]["url"],
        "https://embernetplay.link/m?scheme=ember-test#brg_test/emt_one"
    );
}

#[tokio::test]
async fn a_services_own_page_carries_the_match_link() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(delivered).await;
    let mut config = config("dms-page", &site, &discord);
    config.ember_link_page = Some("https://ember.example.test".into());
    let notifier = Notifier::new(config, Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    let first = discord
        .requests()
        .into_iter()
        .find(|request| request.path == format!("/channels/{ANN}/messages"))
        .unwrap();
    assert_eq!(
        first.body["components"][0]["components"][0]["url"],
        "https://ember.example.test/m#brg_test/emt_one"
    );
}

/// A report with its players in Discord ID order, as text.
fn sorted_report(report: &Value) -> Value {
    let mut sorted = report.clone();
    sorted["players"]
        .as_array_mut()
        .unwrap()
        .sort_by_key(|player| player["discord"].as_str().unwrap().to_owned());
    sorted
}

#[tokio::test]
async fn a_test_player_gets_no_message() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (TESTER, "Tess", true)],
    )]));
    let site = site(items).await;
    let discord = discord(delivered).await;
    let notifier = Notifier::new(config("dms-test", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN]);
    assert!(
        discord
            .requests()
            .iter()
            .all(|request| request.body["recipient_id"] != TESTER),
        "no DM channel is opened for a test player"
    );
    assert_eq!(
        reports(&site),
        [
            json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "delivered" }] })
        ]
    );
}

#[tokio::test]
async fn a_refusal_is_kept_once_never_retried_and_reported() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(|user| {
        if user == BOB {
            (
                403,
                json!({ "code": 50007, "message": "Cannot send messages to this user" })
                    .to_string(),
                vec![],
            )
        } else {
            delivered(user)
        }
    })
    .await;
    let config = config("dms-refused", &site, &discord);
    let clock = Clock::frozen(NOW);
    let notifier = Notifier::new(config.clone(), clock.clone()).unwrap();
    notifier.dm_round().await;
    clock.advance(120);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN, BOB], "Bob is tried once");
    assert_eq!(
        sorted_report(&reports(&site)[0]),
        json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "delivered" }, { "discord": BOB, "state": "refused" }] })
    );
    let db = rusqlite::Connection::open(&config.database).unwrap();
    let why: String = db
        .query_row("SELECT last_error FROM dms WHERE user = ?1", [BOB], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(why, "status 403, code 50007");
}

#[tokio::test]
async fn a_bot_token_discord_refuses_is_no_players_refusal() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let tries = Arc::new(AtomicUsize::new(0));
    let counted = tries.clone();
    let discord = discord(move |user| {
        if counted.fetch_add(1, Ordering::SeqCst) == 0 {
            (
                401,
                json!({ "code": 0, "message": "401: Unauthorized" }).to_string(),
                vec![],
            )
        } else {
            delivered(user)
        }
    })
    .await;
    let config = config("dms-401", &site, &discord);
    let clock = Clock::frozen(NOW);
    let notifier = Notifier::new(config.clone(), clock.clone()).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN], "the others wait too");
    assert!(reports(&site).is_empty(), "nobody refused");
    clock.advance(6);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN, ANN, BOB]);
    assert_eq!(
        sorted_report(&reports(&site)[0]),
        json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "delivered" }, { "discord": BOB, "state": "delivered" }] })
    );
    let db = rusqlite::Connection::open(&config.database).unwrap();
    let states: Vec<String> = db
        .prepare("SELECT state FROM dms ORDER BY user")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(states, ["delivered", "delivered"]);
}

#[tokio::test]
async fn a_report_the_site_refuses_as_unauthorized_is_sent_again() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site_refusing(items, 1).await;
    let discord = discord(delivered).await;
    let notifier = Notifier::new(
        config("dms-report-401", &site, &discord),
        Clock::frozen(NOW),
    )
    .unwrap();
    notifier.dm_round().await;
    assert_eq!(reports(&site).len(), 1, "refused once");
    notifier.dm_round().await;
    let sent = reports(&site);
    assert_eq!(sent.len(), 2, "the second round sends it again");
    assert_eq!(
        sorted_report(&sent[1]),
        json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "delivered" }, { "discord": BOB, "state": "delivered" }] })
    );
    notifier.dm_round().await;
    assert_eq!(reports(&site).len(), 2, "taken: not again");
    assert_eq!(messaged(&discord), [ANN, BOB]);
}

#[tokio::test]
async fn a_rate_limit_waits_its_retry_after() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let tries = Arc::new(AtomicUsize::new(0));
    let counted = tries.clone();
    let discord = discord(move |user| {
        if counted.fetch_add(1, Ordering::SeqCst) == 0 {
            (
                429,
                json!({ "retry_after": 30.0 }).to_string(),
                vec![("retry-after", "30".to_owned())],
            )
        } else {
            delivered(user)
        }
    })
    .await;
    let clock = Clock::frozen(NOW);
    let notifier = Notifier::new(config("dms-429", &site, &discord), clock.clone()).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN], "the others wait too");
    clock.advance(29);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN], "not before Retry-After");
    clock.advance(2);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN, ANN, BOB]);
}

#[tokio::test]
async fn a_retry_carries_the_same_nonce_so_discord_posts_it_once() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    // Discord posts the first message but its answer is a 502.
    let tries = Arc::new(AtomicUsize::new(0));
    let counted = tries.clone();
    let discord = discord(move |user| {
        if counted.fetch_add(1, Ordering::SeqCst) == 0 {
            (502, "{}".into(), vec![])
        } else {
            delivered(user)
        }
    })
    .await;
    let clock = Clock::frozen(NOW);
    let notifier = Notifier::new(config("dms-nonce", &site, &discord), clock.clone()).unwrap();
    notifier.dm_round().await;
    clock.advance(6);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN, ANN, BOB]);
    let sent: Vec<Value> = discord
        .requests()
        .into_iter()
        .filter(|request| request.path.ends_with("/messages"))
        .map(|request| request.body)
        .collect();
    assert!(sent.iter().all(|body| body["enforce_nonce"] == true));
    assert!(sent[0]["nonce"].is_string());
    assert_eq!(sent[0]["nonce"], sent[1]["nonce"], "the same message");
    assert_ne!(sent[0]["nonce"], sent[2]["nonce"], "another message");
}

#[tokio::test]
async fn a_message_not_sent_in_ten_minutes_is_dropped_as_stale() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(|_| (502, "{}".into(), vec![])).await;
    let clock = Clock::frozen(NOW);
    let notifier = Notifier::new(config("dms-stale", &site, &discord), clock.clone()).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN]);
    clock.advance(601);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord), [ANN], "too late to say you're up");
    assert_eq!(
        sorted_report(&reports(&site)[0]),
        json!({ "ember_match": "emt_one", "players": [{ "discord": ANN, "state": "stale" }, { "discord": BOB, "state": "stale" }] })
    );
}

#[tokio::test]
async fn a_call_sends_again_and_a_new_attempt_edits_the_message() {
    let both = [(ANN, "Ann", false), (BOB, "Bob", false)];
    let items = Arc::new(Mutex::new(vec![item(1, "set_live", "emt_one", &both)]));
    let site = site(items.clone()).await;
    let discord = discord(delivered).await;
    let notifier = Notifier::new(config("dms-again", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    assert_eq!(messaged(&discord).len(), 2);
    // An organizer calls the set again: a deliberate second message.
    items
        .lock()
        .unwrap()
        .push(item(2, "call", "emt_one", &both));
    notifier.dm_round().await;
    assert_eq!(messaged(&discord).len(), 4);
    // A new attempt's match edits the message each player has, then the
    // same item again under a new number: once.
    items
        .lock()
        .unwrap()
        .push(item(3, "rematch", "emt_two", &both));
    notifier.dm_round().await;
    assert_eq!(messaged(&discord).len(), 4, "edited, not sent again");
    assert_eq!(edits(&discord).len(), 2);
    items
        .lock()
        .unwrap()
        .push(item(4, "rematch", "emt_two", &both));
    notifier.dm_round().await;
    assert_eq!(edits(&discord).len(), 2, "keyed by its match");
    let last = discord
        .requests()
        .into_iter()
        .rev()
        .find(|request| request.method == Method::PATCH)
        .unwrap();
    assert_eq!(last.path, format!("/channels/{BOB}/messages/{MESSAGE}"));
    assert!(
        last.body["content"]
            .as_str()
            .unwrap()
            .starts_with("New match link:")
    );
    assert_eq!(
        last.body["components"][0]["components"][0]["url"],
        "https://embernetplay.link/m#brg_test/emt_two"
    );
    // An item read late is passed over.
    let mut late = item(5, "call", "emt_two", &both);
    late["at"] = json!("2026-12-05T17:40:00.000Z");
    items.lock().unwrap().push(late);
    notifier.dm_round().await;
    assert_eq!(messaged(&discord).len(), 4);
}

#[tokio::test]
async fn off_unless_configured() {
    let items = Arc::new(Mutex::new(vec![item(
        1,
        "set_live",
        "emt_one",
        &[(ANN, "Ann", false), (BOB, "Bob", false)],
    )]));
    let site = site(items).await;
    let discord = discord(delivered).await;
    let mut off = config("dms-off", &site, &discord);
    off.brackets.as_mut().unwrap().dms = false;
    let notifier = Notifier::new(off, Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (_, tasks) = notifier.start(listener).unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    assert!(discord.requests().is_empty());
    assert!(site.requests().is_empty());
    for task in tasks {
        task.abort();
    }

    // On, the notifier's own task sends them.
    let on = Notifier::new(config("dms-on", &site, &discord), Clock::frozen(NOW)).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let (_, tasks) = on.start(listener).unwrap();
    discord
        .wait_for(Method::POST, &format!("/channels/{BOB}/messages"))
        .await;
    for task in tasks {
        task.abort();
    }
}

#[tokio::test]
async fn dms_without_a_bot_token_or_a_bridge_is_refused_at_load() {
    let site = Mock::start(|_| (404, "{}".into())).await;
    let discord = discord(delivered).await;
    let mut no_bot = config("dms-no-bot", &site, &discord);
    no_bot
        .discord
        .as_mut()
        .unwrap()
        .interactions
        .as_mut()
        .unwrap()
        .bot_token = None;
    assert_eq!(
        Notifier::new(no_bot, Clock::default()).err().as_deref(),
        Some("brackets.dms needs discord.interactions.bot_token")
    );
    let mut unresolved = config("dms-env-bot", &site, &discord);
    unresolved
        .discord
        .as_mut()
        .unwrap()
        .interactions
        .as_mut()
        .unwrap()
        .bot_token = Some("env:EMBER_NOTIFIER_TEST_NO_SUCH_BOT_TOKEN".into());
    assert_eq!(
        Notifier::new(unresolved, Clock::default()).err().as_deref(),
        Some("environment variable EMBER_NOTIFIER_TEST_NO_SUCH_BOT_TOKEN is not set")
    );
    let mut no_bridge = config("dms-no-bridge", &site, &discord);
    no_bridge.brackets.as_mut().unwrap().bridge_id = None;
    assert_eq!(
        Notifier::new(no_bridge, Clock::default()).err().as_deref(),
        Some("brackets.dms needs brackets.bridge_id")
    );
}

#[tokio::test]
async fn a_finished_set_edits_each_message_and_drops_its_match_link() {
    let both = [(ANN, "Ann", false), (BOB, "Bob", false)];
    let items = Arc::new(Mutex::new(vec![item(1, "set_live", "emt_one", &both)]));
    let site = site(items.clone()).await;
    let discord = discord(delivered).await;
    let notifier = Notifier::new(config("dms-done", &site, &discord), Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    items.lock().unwrap().push(json!({
        "n": 2, "at": AT, "kind": "set_done", "set": "r1-1", "text": "Semifinals: Ann beats Bob 2-0.",
        "result": { "round_label": "Semifinals", "players": ["Ann", "Bob"], "winner": 0, "scores": [2, 0], "next": ["Final", null] },
    }));
    notifier.dm_round().await;
    let edited = edits(&discord);
    assert_eq!(
        edited
            .iter()
            .map(|edit| edit.path.clone())
            .collect::<Vec<_>>(),
        [ANN, BOB].map(|user| format!("/channels/{user}/messages/{MESSAGE}"))
    );
    for edit in &edited {
        assert!(edit.body["content"].as_str().unwrap().starts_with("Done:"));
        assert!(!edit.body.to_string().contains("emt_one"), "no dead link");
        assert_eq!(
            edit.body["components"][0]["components"][0]["url"],
            site.origin.clone() + "/t/cup"
        );
    }
    // Each from their own side.
    assert_eq!(
        edited[0].body["content"],
        "Done: you won 2 – 0 against Bob."
    );
    assert_eq!(edited[1].body["content"], "Done: Ann won 2 – 0.");
    assert_eq!(edited[0].body["embeds"][0]["fields"][1]["value"], "Final");
    assert_eq!(messaged(&discord).len(), 2, "no new message");
    // Only the set's first message is reported to the site.
    assert_eq!(reports(&site).len(), 1);
    notifier.dm_round().await;
    assert_eq!(edits(&discord).len(), 2, "once");
}

/// A site like `site` that serves set `r1-1`'s replays once `archived`.
async fn site_with_replays(items: Arc<Mutex<Vec<Value>>>, archived: Arc<Mutex<bool>>) -> Mock {
    Mock::start(move |request| {
        let items = items.lock().unwrap();
        match (request.method.as_str(), request.path.as_str()) {
            ("GET", "/live") => (
                200,
                json!({ "tournaments": [{ "id": "cup", "state": "live", "last": items.len() }] })
                    .to_string(),
            ),
            ("GET", "/tournaments/cup/feed") => (200, json!({ "items": *items }).to_string()),
            ("GET", "/tournaments/cup/replays/r1-1") if *archived.lock().unwrap() => (
                200,
                json!({ "set": "r1-1", "match": "emt_one", "games": [{ "crc": "0a0b0c0d" }] })
                    .to_string(),
            ),
            ("POST", "/tournaments/cup/sets/r1-1/dms") => (204, String::new()),
            _ => (
                404,
                json!({ "error": "no public replays of this set" }).to_string(),
            ),
        }
    })
    .await
}

#[tokio::test]
async fn a_finished_sets_message_gains_a_replay_button_once_archived() {
    let both = [(ANN, "Ann", false), (BOB, "Bob", false)];
    let items = Arc::new(Mutex::new(vec![item(1, "set_live", "emt_one", &both)]));
    let archived = Arc::new(Mutex::new(false));
    let site = site_with_replays(items.clone(), archived.clone()).await;
    let discord = discord(delivered).await;
    let mut config = config("dms-replay", &site, &discord);
    config.brackets.as_mut().unwrap().replays = Some("https://replays.example/".into());
    let notifier = Notifier::new(config, Clock::frozen(NOW)).unwrap();
    notifier.dm_round().await;
    items.lock().unwrap().push(json!({
        "n": 2, "at": AT, "kind": "set_done", "set": "r1-1", "text": "Semifinals: Ann beats Bob 2-0.",
        "result": { "round_label": "Semifinals", "players": ["Ann", "Bob"], "winner": 0, "scores": [2, 0], "next": ["Final", null] },
    }));
    notifier.dm_round().await;
    // Not archived yet: the set-over edit alone.
    notifier.dm_round().await;
    assert_eq!(edits(&discord).len(), 2);
    *archived.lock().unwrap() = true;
    notifier.dm_round().await;
    let edited = edits(&discord);
    assert_eq!(edited.len(), 4, "one more edit each");
    for edit in &edited[2..] {
        assert!(edit.body["content"].as_str().unwrap().starts_with("Done:"));
        let buttons = &edit.body["components"][0]["components"];
        assert_eq!(buttons[0]["label"], "Bracket");
        assert_eq!(buttons[1]["label"], "Replay");
        assert_eq!(buttons[1]["url"], "https://replays.example/?set=emt_one");
    }
    notifier.dm_round().await;
    assert_eq!(edits(&discord).len(), 4, "once");
}

#[tokio::test]
async fn a_finished_set_whose_message_was_refused_edits_nothing() {
    let both = [(ANN, "Ann", false), (BOB, "Bob", false)];
    let items = Arc::new(Mutex::new(vec![item(1, "set_live", "emt_one", &both)]));
    let site = site(items.clone()).await;
    let discord = discord(|user| {
        if user == BOB {
            (403, json!({ "code": 50007 }).to_string(), vec![])
        } else {
            delivered(user)
        }
    })
    .await;
    let notifier = Notifier::new(
        config("dms-done-refused", &site, &discord),
        Clock::frozen(NOW),
    )
    .unwrap();
    notifier.dm_round().await;
    items
        .lock()
        .unwrap()
        .push(json!({ "n": 2, "at": AT, "kind": "set_done", "set": "r1-1", "text": "x" }));
    notifier.dm_round().await;
    assert_eq!(
        edits(&discord)
            .iter()
            .map(|edit| edit.path.clone())
            .collect::<Vec<_>>(),
        [format!("/channels/{ANN}/messages/{MESSAGE}")]
    );
}
