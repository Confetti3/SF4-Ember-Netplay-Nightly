//! A tournament's board: one channel message, edited in place, that always
//! shows where the event is. It pings no one (an edit never notifies), so
//! set calls stay posts of their own.
use serde_json::{Value, json};

use crate::{
    DONE, EMBER, PENDING, escape_markdown, field, is_link, link_button, rows,
    text::{t, tf},
    timestamp,
};

/// Discord's longest field value.
const MAX_FIELD: usize = 1024;
/// Lines a list shows at most before "and N more".
const MAX_LINES: usize = 8;

/// One set as the board shows it.
#[derive(Clone, Debug, Default)]
pub struct SetLine {
    pub round: String,
    pub players: [String; 2],
    pub scores: [u32; 2],
    /// The winner's slot, once done.
    pub winner: Option<usize>,
    /// A game of it waits for an organizer.
    pub review: bool,
    /// Where its replays are, once archived.
    pub replay: Option<String>,
}

/// The event at one moment.
#[derive(Clone, Debug, Default)]
pub struct Board {
    pub lang: String,
    pub title: String,
    /// The site's state: `planned`, `sign_ups`, `check_in`, `live`,
    /// `finished`, `cancelled`.
    pub state: String,
    /// The site's format: `single`, `double`, `swiss`, `round_robin`.
    pub format: String,
    pub games_to_win: u32,
    pub entrants: u32,
    pub starts_at: Option<u64>,
    pub stream: Option<SetLine>,
    pub playing: Vec<SetLine>,
    pub next: Vec<SetLine>,
    pub results: Vec<SetLine>,
    /// Places 1 to 3, once finished.
    pub podium: Vec<(u32, String)>,
    /// The tournament's page.
    pub page: String,
    /// When this was read, for "Updated".
    pub updated: u64,
}

/// The board as a webhook message body.
pub fn board(board: &Board) -> Value {
    let lang = board.lang.as_str();
    let state = match board.state.as_str() {
        "planned" => t(lang, "discord.board.state.planned"),
        "sign_ups" => t(lang, "discord.board.state.sign_ups"),
        "check_in" => t(lang, "discord.board.state.check_in"),
        "live" => t(lang, "discord.board.state.live"),
        "cancelled" => t(lang, "discord.board.state.cancelled"),
        _ => t(lang, "discord.board.state.finished"),
    };
    let format = match board.format.as_str() {
        "double" => t(lang, "discord.format.double"),
        "swiss" => t(lang, "discord.format.swiss"),
        "round_robin" => t(lang, "discord.format.round_robin"),
        _ => t(lang, "discord.format.single"),
    };
    let mut about = [
        format.to_owned(),
        tf(
            lang,
            "discord.board.players",
            &[&board.entrants.to_string()],
        ),
        tf(lang, "discord.first_to", &[&board.games_to_win.to_string()]),
    ]
    .join(" · ");
    if let Some(at) = board.starts_at.filter(|_| board.state != "live") {
        about.push('\n');
        about.push_str(&tf(
            lang,
            "discord.board.starts",
            &[&timestamp(at, 'F'), &timestamp(at, 'R')],
        ));
    }
    about.push('\n');
    about.push_str(&tf(
        lang,
        "discord.board.updated",
        &[&timestamp(board.updated, 'R')],
    ));
    let mut fields = Vec::new();
    if let Some(set) = &board.stream {
        fields.push(field(
            t(lang, "discord.board.on_stream"),
            &format!("{}\n{}", score_line(lang, set), escape_markdown(&set.round)),
            false,
        ));
    }
    let list = |name: &str, sets: &[SetLine], line: &dyn Fn(&SetLine) -> String| {
        (!sets.is_empty()).then(|| {
            field(
                &format!("{name} · {}", sets.len()),
                &lines(lang, sets.iter().map(line).collect()),
                false,
            )
        })
    };
    let with_round = |set: &SetLine| {
        format!(
            "{} · {}",
            score_line(lang, set),
            escape_markdown(&set.round)
        )
    };
    let pairing = |set: &SetLine| {
        format!(
            "{} vs {} · {}",
            escape_markdown(&set.players[0]),
            escape_markdown(&set.players[1]),
            escape_markdown(&set.round)
        )
    };
    fields.extend(list(
        t(lang, "discord.board.playing"),
        &board.playing,
        &with_round,
    ));
    fields.extend(list(t(lang, "discord.board.next"), &board.next, &pairing));
    let with_replay = |set: &SetLine| {
        let mut line = with_round(set);
        if let Some(url) = set.replay.as_deref().filter(|url| is_link(url)) {
            line.push_str(&format!(" · [{}]({url})", t(lang, "discord.board.replay")));
        }
        line
    };
    fields.extend(list(
        t(lang, "discord.board.results"),
        &board.results,
        &with_replay,
    ));
    for (place, name) in &board.podium {
        let label = match place {
            1 => t(lang, "discord.place.1"),
            2 => t(lang, "discord.place.2"),
            _ => t(lang, "discord.place.3"),
        };
        fields.push(field(label, &escape_markdown(name), true));
    }
    let color = match board.state.as_str() {
        "live" => EMBER,
        "finished" => DONE,
        _ => PENDING,
    };
    json!({
        "content": "",
        "embeds": [{
            "author": { "name": t(lang, "discord.board.author") },
            "title": format!("{} · {state}", escape_markdown(&board.title)),
            "url": board.page,
            "description": about,
            "color": color,
            "fields": fields,
        }],
        "components": rows(vec![link_button(t(lang, "discord.button.bracket"), &board.page)]),
        "allowed_mentions": { "parse": [] },
    })
}

/// "**Ann** 2 – 1 Bob": the winner in bold once there is one; a set in
/// review says so in words.
pub fn score_line(lang: &str, set: &SetLine) -> String {
    let name = |slot: usize| {
        let name = escape_markdown(&set.players[slot]);
        if set.winner == Some(slot) {
            format!("**{name}**")
        } else {
            name
        }
    };
    let mut line = format!(
        "{} {} – {} {}",
        name(0),
        set.scores[0],
        set.scores[1],
        name(1)
    );
    if set.review {
        line.push_str(" · ");
        line.push_str(t(lang, "discord.board.review"));
    }
    line
}

/// Lines in one field, cut to Discord's length with "and N more".
fn lines(lang: &str, all: Vec<String>) -> String {
    let mut out = String::new();
    for (n, line) in all.iter().enumerate() {
        let more = all.len() - n;
        let tail = tf(lang, "discord.board.more", &[&more.to_string()]);
        let fits = out.len() + line.len() + 1 + tail.len() < MAX_FIELD;
        if n == MAX_LINES || !fits {
            out.push_str(&tail);
            return out;
        }
        out.push_str(line);
        out.push('\n');
    }
    out.trim_end().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(round: &str, a: &str, b: &str, scores: [u32; 2], winner: Option<usize>) -> SetLine {
        SetLine {
            round: round.into(),
            players: [a.into(), b.into()],
            scores,
            winner,
            review: false,
            replay: None,
        }
    }

    fn live() -> Board {
        Board {
            lang: "en".into(),
            title: "Friday *Cup*".into(),
            state: "live".into(),
            format: "double".into(),
            games_to_win: 2,
            entrants: 16,
            starts_at: Some(1_796_493_600),
            stream: Some(set("Winners semifinal", "Kaito", "Rook", [1, 0], None)),
            playing: vec![set("Winners semifinal", "Mira", "Dee", [0, 1], None)],
            next: vec![set("Losers round 3", "Tess", "Sol", [0, 0], None)],
            results: vec![set(
                "Winners quarterfinal",
                "Rook",
                "Sol_1",
                [2, 1],
                Some(0),
            )],
            podium: vec![],
            page: "https://brackets.example/t/cup".into(),
            updated: 1_796_500_000,
        }
    }

    #[test]
    fn a_live_board_lists_stream_playing_next_and_results_in_words() {
        let message = board(&live());
        let embed = &message["embeds"][0];
        assert_eq!(embed["title"], "Friday \\*Cup\\* · Live");
        assert_eq!(embed["color"], EMBER);
        let description = embed["description"].as_str().unwrap();
        assert!(description.starts_with("Double elimination · 16 players · First to 2"));
        assert!(description.contains("<t:1796500000:R>"));
        assert!(
            !description.contains("1796493600"),
            "no start time once live"
        );
        let fields: Vec<(String, String)> = embed["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| {
                (
                    f["name"].as_str().unwrap().into(),
                    f["value"].as_str().unwrap().into(),
                )
            })
            .collect();
        assert_eq!(
            fields[0],
            (
                "On stream".into(),
                "Kaito 1 – 0 Rook\nWinners semifinal".into()
            )
        );
        assert_eq!(fields[1].0, "Playing now · 1");
        assert_eq!(
            fields[2],
            ("Up next · 1".into(), "Tess vs Sol · Losers round 3".into())
        );
        assert_eq!(fields[3].1, "**Rook** 2 – 1 Sol\\_1 · Winners quarterfinal");
        assert_eq!(
            message["components"][0]["components"][0]["url"],
            "https://brackets.example/t/cup"
        );
        assert_eq!(message["allowed_mentions"]["parse"], json!([]));
    }

    #[test]
    fn before_the_start_it_shows_when_and_after_the_end_the_podium() {
        let mut planned = live();
        planned.state = "sign_ups".into();
        planned.stream = None;
        planned.playing.clear();
        let embed = &board(&planned)["embeds"][0];
        assert_eq!(embed["title"], "Friday \\*Cup\\* · Sign-ups open");
        assert!(
            embed["description"]
                .as_str()
                .unwrap()
                .contains("Starts <t:1796493600:F> (<t:1796493600:R>)")
        );
        let mut over = live();
        over.state = "finished".into();
        over.podium = vec![(1, "Kaito".into()), (2, "Mira".into()), (3, "Rook".into())];
        let embed = &board(&over)["embeds"][0];
        assert_eq!(embed["color"], DONE);
        let names: Vec<&str> = embed["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["name"].as_str().unwrap())
            .collect();
        assert!(names.ends_with(&["1st", "2nd", "3rd"]));
    }

    #[test]
    fn a_long_list_is_cut_with_how_many_more() {
        let many: Vec<String> = (0..40).map(|n| format!("set {n}")).collect();
        let text = lines("en", many);
        assert!(text.ends_with("and 32 more"), "{text}");
        let wide: Vec<String> = (0..8).map(|_| "x".repeat(300)).collect();
        let text = lines("en", wide);
        assert!(text.len() <= MAX_FIELD);
        assert!(text.ends_with("more"));
    }

    #[test]
    fn a_result_links_its_replay_once_archived() {
        let mut shown = live();
        shown.results[0].replay = Some("https://replays.example/?set=emt_1".into());
        shown
            .results
            .push(set("Winners quarterfinal", "A", "B", [0, 2], Some(1)));
        shown.results[1].replay = Some("https://replays.example/?set=x) [y](z".into());
        let embed = &board(&shown)["embeds"][0];
        let results = embed["fields"][3]["value"].as_str().unwrap();
        assert_eq!(
            results,
            "**Rook** 2 – 1 Sol\\_1 · Winners quarterfinal · [Replay](https://replays.example/?set=emt_1)\nA 0 – 2 **B** · Winners quarterfinal"
        );
    }

    #[test]
    fn a_set_in_review_says_so() {
        let mut held = set("Final", "A", "B", [1, 1], None);
        held.review = true;
        assert_eq!(score_line("en", &held), "A 1 – 1 B · needs an organizer");
    }
}
