//! The organizer of an event run under a shared connection watches one of its
//! sets by a grant for that match alone, and holds a set's next game for the
//! stream until they let it go (gap 16, 3 December).
mod common;

use common::{
    play::{BUILD, bound_as, claim_as, endpoint, prepare},
    watch::*,
};
use reqwest::StatusCode;
use serde_json::json;

async fn grant(f: &Match, id: &str, who: &common::Player) -> StatusCode {
    let path = format!("/v1/matches/{id}/watch/grants/{}", who.id());
    f.bridge.put(&f.organizer, &path, json!({})).await.0
}

async fn hold(f: &Match, held: bool) -> (StatusCode, serde_json::Value) {
    let path = format!("/v1/matches/{}/start-hold", f.id);
    f.bridge
        .post(&f.organizer, &path, json!({ "held": held }))
        .await
}

#[tokio::test]
async fn a_grant_lets_one_organizer_watch_one_match() {
    let f = fixture().await;
    bound_as(&f, &f.id, true).await;
    let organizer = viewer(&f.bridge, 40).await;
    let (status, _) = ask(&f, &f.id, &organizer).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(grant(&f, &f.id, &organizer).await, StatusCode::OK);
    admitted(&f, &f.id, &organizer).await;
    let binding = binding_for(&f, &f.id, &f.a).await;
    assert_eq!(watchers(&binding), vec![organizer.id().to_string()]);
    // A denial still wins over a grant.
    assert_eq!(deny(&f, &organizer).await, StatusCode::OK);
    let (status, _) = ask(&f, &f.id, &organizer).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    // Taking the grant back closes the match to them again.
    assert_eq!(clear_denial(&f, &organizer).await, StatusCode::NO_CONTENT);
    let path = format!("/v1/matches/{}/watch/grants/{}", f.id, organizer.id());
    assert_eq!(
        f.bridge.delete(&f.organizer, &path).await.0,
        StatusCode::NO_CONTENT
    );
    let (status, _) = ask(&f, &f.id, &organizer).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn a_held_start_reaches_the_room_and_starts_no_game_until_released() {
    let f = fixture().await;
    let before = bound_as(&f, &f.id, true).await;
    assert!(before.get("start_held").is_none(), "{before}");
    let (status, answer) = hold(&f, true).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    let held = binding_for(&f, &f.id, &f.a).await;
    assert_eq!(held["start_held"], true);
    assert_eq!(revision(&held), revision(&before) + 1);
    // Holding again changes nothing.
    hold(&f, true).await;
    assert_eq!(
        revision(&binding_for(&f, &f.id, &f.a).await),
        revision(&held)
    );
    // No permit while held, whoever asks.
    let (_, first) = prepare(&f, &f.a, &f.id, &held, 11).await;
    let (_, second) = prepare(&f, &f.b, &f.id, &held, 11).await;
    assert_eq!(first["state"], "pending", "{first}");
    assert_eq!(second["state"], "pending", "{second}");
    // Let go: the next binding is the unheld bytes again, and the game starts.
    hold(&f, false).await;
    let released = binding_for(&f, &f.id, &f.a).await;
    assert!(released.get("start_held").is_none(), "{released}");
    claim_as(&f, &f.b, &f.id, &endpoint(&f.b), BUILD, true).await;
    prepare(&f, &f.a, &f.id, &released, 12).await;
    let (_, permitted) = prepare(&f, &f.b, &f.id, &released, 12).await;
    assert_eq!(permitted["state"], "permitted", "{permitted}");
    // Only an organizer holds a set.
    let path = format!("/v1/matches/{}/start-hold", f.id);
    let (status, _) = f
        .bridge
        .post(&f.provider, &path, json!({ "held": true }))
        .await;
    assert_ne!(status, StatusCode::OK);
}

#[tokio::test]
async fn a_held_start_with_a_release_time_lets_go_by_itself() {
    let f = fixture().await;
    let before = bound_as(&f, &f.id, true).await;
    let release_at = f.bridge.clock.now() + 60;
    let path = format!("/v1/matches/{}/start-hold", f.id);
    let (status, answer) = f
        .bridge
        .post(
            &f.organizer,
            &path,
            json!({ "held": true, "release_at": release_at }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(binding_for(&f, &f.id, &f.a).await["start_held"], true);
    f.bridge.clock.advance(59);
    assert_eq!(binding_for(&f, &f.id, &f.a).await["start_held"], true);
    f.bridge.clock.advance(1);
    let released = binding_for(&f, &f.id, &f.a).await;
    assert!(released.get("start_held").is_none(), "{released}");
    assert_eq!(revision(&released), revision(&before) + 2);
}
