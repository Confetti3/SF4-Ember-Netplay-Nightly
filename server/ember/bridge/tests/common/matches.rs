//! A provider's match between two linked players, as the match and event
//! tests create it (matches_events.rs, matches_expiry.rs).
use reqwest::StatusCode;
use serde_json::{Value, json};

use super::{Bridge, Player};

pub const DAY: i64 = 24 * 60 * 60;

pub struct Fixture {
    pub bridge: Bridge,
    pub provider: String,
    pub organizer: String,
    pub a: Player,
    pub b: Player,
    pub links: [Value; 2],
}

pub async fn fixture() -> Fixture {
    let bridge = Bridge::start().await;
    let provider = bridge.provider("mock-a").await;
    let organizer = bridge.organizer("t1").await;
    let mut a = bridge.player(21);
    let mut b = bridge.player(22);
    bridge.open_session(&mut a).await;
    bridge.open_session(&mut b).await;
    let link_a = bridge.link(&provider, &a, "mock-a", "player-a").await;
    let link_b = bridge.link(&provider, &b, "mock-a", "player-b").await;
    Fixture {
        bridge,
        provider,
        organizer,
        a,
        b,
        links: [link_a, link_b],
    }
}

pub fn create_body(f: &Fixture, external: &str, profile: &str) -> Value {
    json!({
        "external_match_id": external,
        "game": "usf4",
        "participants": [
            { "participant_id": f.links[0]["participant_id"], "ember_id": f.a.id(), "slot": 0 },
            { "participant_id": f.links[1]["participant_id"], "ember_id": f.b.id(), "slot": 1 },
        ],
        "rules": {
            "games_to_win": 2,
            "draw_policy": "replay_no_score",
            "native_rules_profile": profile,
            "edition_policy": "ultra_only",
            "character_policy": "unrestricted_between_games",
            "stage_policy": "p1_selects",
            "input_delay_policy": "ember_existing_ready_policy",
        },
        "observer_policy": "authorized_only",
        "result_policy": "two_player_agreement_or_review",
        "required_build_id": "test-build",
        "metadata": { "round_label": "Winners round 1", "event_name": "Weekly", "organizer_name": "Taelman", "entry_name_0": "Kurogane" },
    })
}

pub async fn create_match(f: &Fixture) -> (String, Value) {
    let (status, created) = f
        .bridge
        .post_keyed(
            &f.provider,
            "/v1/matches",
            create_body(f, "set-1", "organizer-reported-v1"),
            Some("create-1"),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    (created["match_id"].as_str().unwrap().to_owned(), created)
}

pub async fn adjudicate(f: &Fixture, id: &str, key: &str, body: Value) -> (StatusCode, Value) {
    f.bridge
        .post_keyed(
            &f.organizer,
            &format!("/v1/matches/{id}/adjudications"),
            body,
            Some(key),
        )
        .await
}
