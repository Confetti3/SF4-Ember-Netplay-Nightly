//! A fighter who leaves during a game loses it, and may come back and play
//! on from the new score; one who leaves between games loses nothing (the
//! organizer test of 3 December).
mod common;

use common::play::{
    BUILD, Fixture, bound, claim, claim_from, create, endpoint, fixture, permit, report,
    report_broke, state,
};
use ember_protocol::report::Outcome;
use reqwest::StatusCode;
use serde_json::{Value as Json, json};

const RESTARTED: &str = "ins_6f1c0d2a-6a9c-4f30-9c5e-0d8f4f0b9a02";

/// Runs the bridge's upkeep `secs` from now, fighter A claiming every 10 s
/// meanwhile (B as well when `both`).
async fn wait(f: &Fixture, id: &str, secs: i64, both: bool) {
    for _ in 0..secs / 10 {
        f.bridge.clock.advance(10);
        claim(f, &f.a, id, &endpoint(&f.a), BUILD).await;
        if both {
            claim(f, &f.b, id, &endpoint(&f.b), BUILD).await;
        }
        ember_bridge::maintain(f.bridge.state()).await;
    }
    f.bridge.clock.advance(secs % 10);
    ember_bridge::maintain(f.bridge.state()).await;
}

/// The binding A's next claim is answered with.
async fn binding_now(f: &Fixture, id: &str) -> Json {
    let (status, answer) = claim(f, &f.a, id, &endpoint(&f.a), BUILD).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    answer["binding"]["binding"].clone()
}

#[tokio::test]
async fn a_fighter_who_closes_the_game_mid_battle_loses_it_and_can_play_on() {
    let f = fixture().await;
    let id = create(&f, "left-1", "ember-room-v1", 2).await;
    let binding = bound(&f, &id).await;
    let game = permit(&f, &id, &binding, 11).await;
    // B's game closed during the battle: only A's game reports the break.
    report_broke(&f, &f.a, &id, &game, 1).await;
    wait(&f, &id, 20, false).await;
    // Still waiting for a fighter who left to show it, not sent to review.
    assert_eq!(state(&f, &id).await["state"], "awaiting_reports");
    wait(&f, &id, 30, false).await;
    let after = state(&f, &id).await;
    assert_eq!(after["state"], "between_games", "{after}");
    assert_eq!(after["attempts"][0]["state"], "accepted");
    assert_eq!(after["scores"][0]["wins"], 1);
    assert_eq!(after["scores"][1]["wins"], 0);
    // The room learns the score from a newer binding, and the set goes on
    // from it once B is back.
    let next = binding_now(&f, &id).await;
    assert_eq!(next["starting_wins"], json!([1, 0]), "{next}");
    assert_ne!(next["binding_revision"], binding["binding_revision"]);
    claim_from(&f, &f.b, &id, RESTARTED).await;
    let game = permit(&f, &id, &next, 12).await;
    report(&f, &f.a, &f.a, &id, &game, 3, Outcome::P1Win).await;
    report(&f, &f.b, &f.b, &id, &game, 4, Outcome::P1Win).await;
    assert_eq!(state(&f, &id).await["state"], "completed");
}

#[tokio::test]
async fn a_fighter_who_restarts_mid_battle_loses_the_game() {
    let f = fixture().await;
    let id = create(&f, "left-2", "ember-room-v1", 2).await;
    let binding = bound(&f, &id).await;
    let game = permit(&f, &id, &binding, 11).await;
    // Both games saw the break; then A closed theirs and came straight back.
    report_broke(&f, &f.a, &id, &game, 1).await;
    report_broke(&f, &f.b, &id, &game, 2).await;
    assert_eq!(state(&f, &id).await["state"], "awaiting_reports");
    claim_from(&f, &f.a, &id, RESTARTED).await;
    for _ in 0..4 {
        f.bridge.clock.advance(10);
        claim_from(&f, &f.a, &id, RESTARTED).await;
        claim(&f, &f.b, &id, &endpoint(&f.b), BUILD).await;
        ember_bridge::maintain(f.bridge.state()).await;
    }
    let after = state(&f, &id).await;
    assert_eq!(after["attempts"][0]["state"], "accepted", "{after}");
    assert_eq!(after["scores"][0]["wins"], 0);
    assert_eq!(after["scores"][1]["wins"], 1);
}

#[tokio::test]
async fn a_broken_game_both_fighters_stayed_for_is_played_again() {
    let f = fixture().await;
    let id = create(&f, "left-3", "ember-room-v1", 2).await;
    let binding = bound(&f, &id).await;
    let game = permit(&f, &id, &binding, 11).await;
    report_broke(&f, &f.a, &id, &game, 1).await;
    report_broke(&f, &f.b, &id, &game, 2).await;
    wait(&f, &id, 40, true).await;
    let after = state(&f, &id).await;
    assert_eq!(after["state"], "between_games", "{after}");
    assert_eq!(after["attempts"][0]["state"], "aborted");
    assert_eq!(after["scores"][0]["wins"], 0);
    assert_eq!(after["scores"][1]["wins"], 0);
}

#[tokio::test]
async fn leaving_before_the_battle_costs_nothing() {
    // Game 2 of 3 December: the link never formed, so nobody had played.
    let f = fixture().await;
    let id = create(&f, "left-4", "ember-room-v1", 2).await;
    let binding = bound(&f, &id).await;
    let game = permit(&f, &id, &binding, 11).await;
    report(&f, &f.a, &f.a, &id, &game, 1, Outcome::Abort).await;
    let (status, body) = report(&f, &f.b, &f.b, &id, &game, 2, Outcome::Abort).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert_eq!(body["attempt_state"], "aborted");
    // B closes the game between games and comes back: nothing is counted.
    wait(&f, &id, 40, false).await;
    claim_from(&f, &f.b, &id, RESTARTED).await;
    let after = state(&f, &id).await;
    assert_eq!(after["state"], "between_games", "{after}");
    assert_eq!(after["scores"][1]["wins"], 0);
    assert_eq!(after["scores"][0]["wins"], 0);
}

#[tokio::test]
async fn a_left_check_on_a_match_sent_to_review_holds_the_game() {
    let f = fixture().await;
    let id = create(&f, "left-5", "ember-room-v1", 2).await;
    let binding = bound(&f, &id).await;
    let game = permit(&f, &id, &binding, 11).await;
    report_broke(&f, &f.a, &id, &game, 1).await;
    // The match goes to review (an unlinked identity does this) while the
    // left check waits.
    let match_id = id.clone();
    f.bridge
        .state()
        .db
        .write(move |tx| {
            tx.execute(
                "UPDATE matches SET state = 'needs_review' WHERE id = ?1",
                [&match_id],
            )?;
            Ok(())
        })
        .await
        .unwrap();
    wait(&f, &id, 60, false).await;
    let after = state(&f, &id).await;
    assert_eq!(after["state"], "needs_review", "{after}");
    assert_eq!(after["attempts"][0]["state"], "review", "{after}");
    let match_id = id.clone();
    let pending: i64 = f
        .bridge
        .state()
        .db
        .read(move |tx| {
            Ok(tx.query_row(
                "SELECT COUNT(*) FROM attempts WHERE match_id = ?1 AND left_check_at IS NOT NULL",
                [&match_id],
                |row| row.get(0),
            )?)
        })
        .await
        .unwrap();
    assert_eq!(pending, 0, "the left check stayed due");
}
