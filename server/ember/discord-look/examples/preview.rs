//! Every message kind with sample data, as Discord message bodies, for a
//! person to look at: `cargo run --example preview > preview.json` writes a
//! list of `{ "kind", "body" }`. Each body starts with "Preview: <kind>",
//! and every action button is disabled with a `preview:` custom_id, which no
//! handler takes, so nothing in it acts. Sending is left to the caller.
use ember_discord_look::{
    add_link,
    alert::{Action, Alert, State, alert_dm},
    board::{Board, SetLine, board},
    dm::{Outcome, SetCall, Stage, set_dm},
    news::{News, news_embed, news_links},
    panel::{CheckIn, SignUps, check_in_panel, check_in_pings, sign_up_panel},
    result::{SetResult, result_embed},
};
use serde_json::{Value, json};

const PAGE: &str = "https://brackets.ember.fraccie.be/t/preview-cup";
const PLAY: &str = "https://embernetplay.link/m#brg_preview/emt_preview";
const REPLAY: &str = "https://replays.ember.fraccie.be/?set=emt_preview";
const DESK: &str = "https://brackets.ember.fraccie.be/desk";

/// Marks a body as an example and makes its buttons inert.
fn preview(kind: &str, mut body: Value) -> Value {
    let said = body["content"].as_str().unwrap_or_default().to_owned();
    body["content"] = json!(if said.is_empty() {
        format!("Preview: {kind}")
    } else {
        format!("Preview: {kind}\n{said}")
    });
    // Nobody is pinged by an example.
    body["allowed_mentions"] = json!({ "parse": [] });
    let mut n = 0;
    if let Some(rows) = body["components"].as_array_mut() {
        for row in rows {
            for button in row["components"].as_array_mut().into_iter().flatten() {
                if button.get("custom_id").is_some() {
                    n += 1;
                    button["custom_id"] = json!(format!("preview:{n}"));
                    button["disabled"] = json!(true);
                }
            }
        }
    }
    if body["components"].is_null() {
        body.as_object_mut().map(|body| body.remove("components"));
    }
    json!({ "kind": kind, "body": body })
}

fn call(stage: &Stage) -> Value {
    set_dm(
        &SetCall {
            lang: "en",
            event: "Preview Cup",
            round: "Winners semifinal",
            you: "FRaccie",
            opponent: "Rook",
            games_to_win: Some(2),
            play_url: PLAY,
            page: Some(PAGE),
            ready: Some("dm:ready:preview-cup:r2-1"),
            problem: Some("dm:problem:preview-cup:r2-1"),
        },
        stage,
    )
}

fn line(round: &str, a: &str, b: &str, scores: [u32; 2], winner: Option<usize>) -> SetLine {
    SetLine {
        round: round.into(),
        players: [a.into(), b.into()],
        scores,
        winner,
        review: false,
        replay: None,
    }
}

fn result(replay: bool) -> Value {
    let set = SetResult {
        lang: "en".into(),
        event: "Preview Cup".into(),
        round: "Winners semifinal".into(),
        players: ["FRaccie".into(), "Rook".into()],
        winner: 0,
        scores: Some([2, 1]),
        forfeit: None,
        games: vec![0, 1, 0],
        characters: vec![
            ["RYU".into(), "CMY".into()],
            ["RYU".into(), "CMY".into()],
            ["RYU".into(), "BLR".into()],
        ],
        next: [Some("Winners final".into()), Some("Losers round 3".into())],
        page: Some(PAGE.into()),
        corrected: false,
    };
    let mut body = json!({ "embeds": [result_embed(&set)], "components": [] });
    add_link(&mut body, "Bracket", PAGE);
    if replay {
        add_link(&mut body, "Replay", REPLAY);
    }
    body
}

fn main() {
    let mut all = Vec::new();
    all.push(preview("set-called DM, called", call(&Stage::Called)));
    all.push(preview(
        "set-called DM, after I'm ready",
        call(&Stage::Ready),
    ));
    all.push(preview(
        "set-called DM, new match link (there is no separate playing state)",
        call(&Stage::NewLink),
    ));
    let won = Outcome {
        won: true,
        score: (2, 1),
        next: Some("Winners final"),
    };
    all.push(preview(
        "set-called DM, done",
        call(&Stage::Done(Some(Outcome { ..won }))),
    ));
    let mut done = call(&Stage::Done(Some(won)));
    add_link(&mut done, "Replay", REPLAY);
    all.push(preview("set-called DM, done with the replay link", done));

    let mut results = vec![line("Winners quarterfinal", "Rook", "Sol", [2, 1], Some(0))];
    results[0].replay = Some(REPLAY.into());
    all.push(preview(
        "event board",
        board(&Board {
            lang: "en".into(),
            title: "Preview Cup".into(),
            state: "live".into(),
            format: "double".into(),
            games_to_win: 2,
            entrants: 8,
            starts_at: None,
            stream: Some(line("Winners semifinal", "FRaccie", "Rook", [1, 0], None)),
            playing: vec![line("Losers round 2", "Mira", "Dee", [0, 1], None)],
            next: vec![line("Losers round 3", "Tess", "Juno", [0, 0], None)],
            results,
            podium: vec![],
            page: PAGE.into(),
            updated: 1_796_300_000,
        }),
    ));
    all.push(preview(
        "result post, replay not archived yet",
        result(false),
    ));
    all.push(preview("result post, with the replay link", result(true)));

    let stream = News {
        lang: "en".into(),
        kind: "stream".into(),
        text: "On stream: Winners semifinal, FRaccie vs Rook. Casters: Kai.".into(),
        event: "Preview Cup".into(),
        about_a_set: true,
        starts_at: None,
        page: Some(PAGE.into()),
        watch: Some("https://twitch.tv/embernetplay".into()),
    };
    let mut body = json!({ "embeds": [news_embed(&stream)], "components": [] });
    for (text, url) in news_links(&stream) {
        add_link(&mut body, text, &url);
    }
    add_link(&mut body, "Bracket", PAGE);
    all.push(preview("stream call-out", body));

    let live = News {
        kind: "set_live".into(),
        text: "Winners semifinal: FRaccie vs Rook is live.".into(),
        watch: None,
        ..stream
    };
    let mut body = json!({ "embeds": [news_embed(&live)], "components": [] });
    add_link(&mut body, "Bracket", PAGE);
    all.push(preview("set going live (channel card)", body));

    let alert = Alert {
        lang: "en",
        event: "Preview Cup",
        round: "Losers round 2",
        players: ["Sol", "Abe"],
        from: Some("Sol"),
        text: Some("stuck on connecting, tried twice"),
        desk: DESK,
    };
    let ids = |action: Action| format!("alert:{}:preview", action.id());
    all.push(preview(
        "organizer alert, open",
        alert_dm(&alert, &State::Open(&ids)),
    ));
    all.push(preview(
        "organizer alert, after Handled",
        alert_dm(
            &alert,
            &State::Handled {
                by: "Lin",
                action: Action::Done,
            },
        ),
    ));

    // The bridge desk's channel call, as `delivery::calls::call` builds it
    // (still plain text), and its DM, the set DM without Ready and Problem.
    all.push(preview(
        "bridge desk call (channel post, still plain text)",
        json!({ "content": "**Winners semifinal · First to 2**\nFRaccie vs Rook\nPlay in Ember: https://embernetplay.link/m#brg_preview/emt_preview" }),
    ));
    all.push(preview(
        "bridge desk call (player DM)",
        set_dm(
            &SetCall {
                lang: "en",
                event: "Preview Weekly",
                round: "Winners semifinal",
                you: "FRaccie",
                opponent: "Rook",
                games_to_win: Some(2),
                play_url: PLAY,
                page: None,
                ready: None,
                problem: None,
            },
            &Stage::Called,
        ),
    ));

    let names: Vec<String> = [
        "Kaito", "Rook", "Mira", "Dee", "Sol", "Abe", "Juno", "Pix", "Tess", "Lin", "Bo",
    ]
    .map(str::to_owned)
    .to_vec();
    let sign_ups = SignUps {
        lang: "en".into(),
        title: "Preview Cup".into(),
        format: "double".into(),
        games_to_win: 2,
        starts_at: Some(1_796_493_600),
        entrants: names.clone(),
        cap: Some(16),
        check_in: true,
        open: true,
        page: PAGE.into(),
        sign_up: "tournament:signup:preview-cup".into(),
        leave: "tournament:leave:preview-cup".into(),
    };
    all.push(preview("sign-up panel, open", sign_up_panel(&sign_ups)));
    all.push(preview(
        "sign-up panel, closed",
        sign_up_panel(&SignUps {
            open: false,
            ..sign_ups
        }),
    ));
    let check_in = CheckIn {
        lang: "en".into(),
        title: "Preview Cup".into(),
        starts_at: Some(1_796_493_600),
        checked_in: 12,
        total: 16,
        missing: vec!["Juno".into(), "Pix".into(), "Tess".into(), "Bo".into()],
        open: true,
        page: PAGE.into(),
        check_in: "tournament:checkin:preview-cup".into(),
    };
    let mut body = check_in_panel(&check_in);
    body["content"] = check_in_pings("en", true, &[])["content"].clone();
    all.push(preview(
        "check-in panel, open (pings the missing players)",
        body,
    ));
    let mut body = check_in_panel(&CheckIn {
        open: false,
        missing: vec!["Bo".into()],
        checked_in: 15,
        ..check_in
    });
    body["content"] = check_in_pings("en", false, &[])["content"].clone();
    all.push(preview("check-in panel, closed", body));

    println!("{}", serde_json::to_string_pretty(&all).expect("json"));
}
