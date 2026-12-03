//! The private message a player gets when their set is called, edited in
//! place through the set's life: called, a new match link, ready, done.
use serde_json::{Value, json};

use crate::{
    DONE, EMBER, SECONDARY, SUCCESS, button, escape_markdown, field, link_button, rows,
    text::{t, tf},
};

/// A called set as one of its players sees it.
pub struct SetCall<'a> {
    pub lang: &'a str,
    pub event: &'a str,
    pub round: &'a str,
    pub you: &'a str,
    pub opponent: &'a str,
    pub games_to_win: Option<u32>,
    /// `https://embernetplay.link/m#<bridge>/<match>`.
    pub play_url: &'a str,
    /// The tournament's page.
    pub page: Option<&'a str>,
    /// The `custom_id` of the Ready button, when the event asks for it.
    pub ready: Option<&'a str>,
    /// The `custom_id` of the Problem button, when there is one.
    pub problem: Option<&'a str>,
}

/// Where the set is.
pub enum Stage<'a> {
    Called,
    /// A new attempt: the same message with the new match's link.
    NewLink,
    /// The player pressed Ready.
    Ready,
    /// The set is over: its result when known.
    Done(Option<Outcome<'a>>),
}

/// A finished set from the player's side.
pub struct Outcome<'a> {
    pub won: bool,
    /// Games: the player's, then the opponent's.
    pub score: (u32, u32),
    /// Where the player goes next, in words.
    pub next: Option<&'a str>,
}

/// The message, as Discord's create or edit body.
pub fn set_dm(call: &SetCall, stage: &Stage) -> Value {
    let lang = call.lang;
    let round = escape_markdown(call.round);
    let opponent = escape_markdown(call.opponent);
    let event = escape_markdown(call.event);
    let join = t(lang, "discord.button.join");
    if let Stage::Done(outcome) = stage {
        return done(call, outcome.as_ref(), &round, &opponent);
    }
    let (line, body) = match stage {
        Stage::NewLink => (
            "discord.dm.new_link.line",
            tf(lang, "discord.dm.new_link.body", &[join]),
        ),
        Stage::Ready => (
            "discord.dm.called.line",
            tf(lang, "discord.dm.ready.body", &[join]),
        ),
        _ => (
            "discord.dm.called.line",
            tf(lang, "discord.dm.called.body", &[join]),
        ),
    };
    let mut fields = vec![field(
        t(lang, "discord.field.opponent"),
        &format!("**{opponent}**"),
        true,
    )];
    if let Some(games) = call.games_to_win {
        fields.push(field(
            t(lang, "discord.field.format"),
            &tf(lang, "discord.first_to", &[&games.to_string()]),
            true,
        ));
    }
    fields.push(field(t(lang, "discord.field.event"), &event, true));
    let mut buttons = vec![link_button(join, call.play_url)];
    if let Some(id) = call.ready {
        let ready = matches!(stage, Stage::Ready);
        let text = if ready {
            t(lang, "discord.button.ready_done")
        } else {
            t(lang, "discord.button.ready")
        };
        buttons.extend(button(text, SUCCESS, id, ready));
    }
    if let Some(id) = call.problem {
        buttons.extend(button(
            t(lang, "discord.button.problem"),
            SECONDARY,
            id,
            false,
        ));
    }
    if let Some(page) = call.page {
        buttons.push(link_button(t(lang, "discord.button.bracket"), page));
    }
    json!({
        "content": tf(lang, line, &[&round, &opponent, &event]),
        "embeds": [{
            "author": { "name": t(lang, "discord.dm.called.author") },
            "title": tf(lang, "discord.dm.called.title", &[&round, &escape_markdown(call.you), &opponent]),
            "description": body,
            "color": EMBER,
            "fields": fields,
        }],
        "components": rows(buttons),
        "allowed_mentions": { "parse": [] },
    })
}

fn done(call: &SetCall, outcome: Option<&Outcome>, round: &str, opponent: &str) -> Value {
    let lang = call.lang;
    let mut embed = json!({
        "author": { "name": t(lang, "discord.dm.done.author") },
        "title": tf(lang, "discord.dm.done.title", &[round]),
        "color": DONE,
    });
    let line = match outcome {
        Some(outcome) => {
            let (yours, theirs) = outcome.score;
            let score = if outcome.won {
                format!("{yours} – {theirs}")
            } else {
                format!("{theirs} – {yours}")
            };
            let mut fields = vec![field(
                t(lang, "discord.field.result"),
                &if outcome.won {
                    format!(
                        "**{}** {yours} – {theirs} {opponent}",
                        escape_markdown(call.you)
                    )
                } else {
                    format!(
                        "**{opponent}** {theirs} – {yours} {}",
                        escape_markdown(call.you)
                    )
                },
                true,
            )];
            if let Some(next) = outcome.next {
                fields.push(field(
                    t(lang, "discord.field.next"),
                    &escape_markdown(next),
                    true,
                ));
            }
            embed["fields"] = json!(fields);
            if outcome.won {
                tf(lang, "discord.dm.done.won", &[&score, opponent])
            } else {
                tf(lang, "discord.dm.done.lost", &[&score, opponent])
            }
        }
        None => {
            embed["description"] = json!(t(lang, "discord.dm.done.body"));
            tf(lang, "discord.dm.done.line", &[round, opponent])
        }
    };
    embed["footer"] = json!({ "text": call.event });
    let buttons = call
        .page
        .map(|page| vec![link_button(t(lang, "discord.button.bracket"), page)])
        .unwrap_or_default();
    json!({
        "content": line,
        "embeds": [embed],
        // An old message never offers a dead match link.
        "components": rows(buttons),
        "allowed_mentions": { "parse": [] },
    })
}

/// The Problem button's form: one free-text box, as an interaction's
/// `MODAL` answer.
pub fn problem_modal(lang: &str, custom_id: &str) -> Value {
    json!({
        "custom_id": custom_id,
        "title": t(lang, "discord.dm.problem.title"),
        "components": [{ "type": 1, "components": [{
            "type": 4, "custom_id": "text", "style": 2,
            "label": t(lang, "discord.dm.problem.label"),
            "placeholder": t(lang, "discord.dm.problem.placeholder"),
            "min_length": 1, "max_length": 300, "required": true,
        }] }],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call() -> SetCall<'static> {
        SetCall {
            lang: "en",
            event: "Friday *Cup*",
            round: "Winners semifinal",
            you: "Kaito",
            opponent: "Rook_1",
            games_to_win: Some(2),
            play_url: "https://embernetplay.link/m#brg_1/emt_1",
            page: Some("https://brackets.example/t/cup"),
            ready: Some("dm:ready:cup:r2-1"),
            problem: Some("dm:problem:cup:r2-1"),
        }
    }

    fn buttons(message: &Value) -> Vec<Value> {
        message["components"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|row| row["components"].as_array().unwrap().clone())
            .collect()
    }

    #[test]
    fn a_called_set_leads_with_a_plain_line_and_joins_by_button() {
        let message = set_dm(&call(), &Stage::Called);
        assert_eq!(
            message["content"],
            "You're up: Winners semifinal vs Rook\\_1 in Friday \\*Cup\\*."
        );
        // The raw link is only in the button now.
        assert!(!message.to_string().contains("Play in Ember: https"));
        let buttons = buttons(&message);
        assert_eq!(buttons[0]["style"], 5);
        assert_eq!(buttons[0]["url"], "https://embernetplay.link/m#brg_1/emt_1");
        assert_eq!(buttons[0]["label"], "Join in Ember");
        assert_eq!(buttons[1]["custom_id"], "dm:ready:cup:r2-1");
        assert_eq!(buttons[1]["disabled"], false);
        assert_eq!(buttons[2]["custom_id"], "dm:problem:cup:r2-1");
        let fields = &message["embeds"][0]["fields"];
        assert_eq!(fields[0]["value"], "**Rook\\_1**");
        assert_eq!(fields[1]["value"], "First to 2");
        assert_eq!(message["allowed_mentions"]["parse"], json!([]));
    }

    #[test]
    fn without_ready_or_problem_only_join_is_shown() {
        let mut plain = call();
        plain.ready = None;
        plain.problem = None;
        let shown = buttons(&set_dm(&plain, &Stage::Called));
        assert_eq!(shown.len(), 2);
        assert_eq!(shown[1]["url"], "https://brackets.example/t/cup");
    }

    #[test]
    fn ready_greys_its_button_and_keeps_join() {
        let buttons = buttons(&set_dm(&call(), &Stage::Ready));
        assert_eq!(buttons[0]["style"], 5);
        assert_eq!(buttons[1]["label"], "Ready");
        assert_eq!(buttons[1]["disabled"], true);
    }

    #[test]
    fn a_new_link_says_so_first() {
        let message = set_dm(&call(), &Stage::NewLink);
        assert!(
            message["content"]
                .as_str()
                .unwrap()
                .starts_with("New match link:")
        );
    }

    #[test]
    fn a_done_set_drops_the_match_link_and_says_who_won() {
        let won = set_dm(
            &call(),
            &Stage::Done(Some(Outcome {
                won: true,
                score: (2, 1),
                next: Some("Winners final"),
            })),
        );
        assert_eq!(won["content"], "Done: you won 2 – 1 against Rook\\_1.");
        let buttons = buttons(&won);
        assert_eq!(buttons.len(), 1);
        assert_eq!(buttons[0]["url"], "https://brackets.example/t/cup");
        assert!(!won.to_string().contains("emt_1"));
        let lost = set_dm(
            &call(),
            &Stage::Done(Some(Outcome {
                won: false,
                score: (0, 2),
                next: None,
            })),
        );
        assert_eq!(lost["content"], "Done: Rook\\_1 won 2 – 0.");
        let unknown = set_dm(&call(), &Stage::Done(None));
        assert_eq!(unknown["content"], "Done: Winners semifinal vs Rook\\_1.");
    }

    #[test]
    fn the_problem_form_has_one_text_box() {
        let modal = problem_modal("en", "dm:problem:cup:r2-1");
        assert_eq!(modal["custom_id"], "dm:problem:cup:r2-1");
        assert_eq!(modal["components"][0]["components"][0]["type"], 4);
    }
}
