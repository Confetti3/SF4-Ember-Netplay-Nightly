//! A private message to each organizer of an event when a set needs one (a
//! player's problem report): what happened and buttons to act. Once one
//! organizer acts, every organizer's message is edited to say who did what,
//! without buttons, so two people never handle the same thing.
use serde_json::{Value, json};

use crate::{
    BAD, DONE, PRIMARY, SECONDARY, SUCCESS, button, escape_markdown, field, link_button, rows,
    text::{t, tf},
};

/// What an organizer's alert is about.
#[derive(Clone, Debug, Default)]
pub struct Alert<'a> {
    pub lang: &'a str,
    pub event: &'a str,
    pub round: &'a str,
    pub players: [&'a str; 2],
    /// The player who reported it.
    pub from: Option<&'a str>,
    /// What they wrote.
    pub text: Option<&'a str>,
    /// The organizers' desk.
    pub desk: &'a str,
}

/// What an organizer may do from the message.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Call the set's players again.
    Call,
    /// Hold the set.
    Hold,
    /// Nothing to do on the site: it is dealt with.
    Done,
}

impl Action {
    pub const ALL: [Action; 3] = [Action::Call, Action::Hold, Action::Done];

    /// Its word in a button's `custom_id`.
    pub fn id(self) -> &'static str {
        match self {
            Action::Call => "call",
            Action::Hold => "hold",
            Action::Done => "done",
        }
    }

    pub fn from_id(id: &str) -> Option<Action> {
        Action::ALL.into_iter().find(|action| action.id() == id)
    }
}

/// Where the alert stands.
pub enum State<'a> {
    /// Open, with each action's `custom_id`.
    Open(&'a dyn Fn(Action) -> String),
    /// Someone handled it.
    Handled { by: &'a str, action: Action },
}

/// The message body for one organizer.
pub fn alert_dm(alert: &Alert, state: &State) -> Value {
    let lang = alert.lang;
    let [a, b] = alert.players.map(escape_markdown);
    let round = escape_markdown(alert.round);
    let mut fields = Vec::new();
    if let Some(from) = alert.from {
        fields.push(field(
            t(lang, "discord.alert.from"),
            &escape_markdown(from),
            true,
        ));
    }
    if let Some(text) = alert.text {
        fields.push(field(
            t(lang, "discord.alert.said"),
            &escape_markdown(text),
            false,
        ));
    }
    let mut embed = json!({
        "author": { "name": t(lang, "discord.alert.author") },
        "title": tf(lang, "discord.alert.title", &[&round, &a, &b]),
        "fields": fields,
        "footer": { "text": alert.event },
    });
    let desk = link_button(t(lang, "discord.button.desk"), alert.desk);
    let (line, buttons) = match state {
        State::Open(id) => {
            embed["color"] = json!(BAD);
            let mut buttons: Vec<Value> = [
                (Action::Call, "discord.button.call", PRIMARY),
                (Action::Hold, "discord.button.hold", SECONDARY),
                (Action::Done, "discord.button.handled", SUCCESS),
            ]
            .into_iter()
            .filter_map(|(action, key, style)| button(t(lang, key), style, &id(action), false))
            .collect();
            buttons.push(desk);
            (tf(lang, "discord.alert.line", &[&round, &a, &b]), buttons)
        }
        State::Handled { by, action } => {
            embed["color"] = json!(DONE);
            let did = match action {
                Action::Call => t(lang, "discord.alert.did.call"),
                Action::Hold => t(lang, "discord.alert.did.hold"),
                Action::Done => t(lang, "discord.alert.did.done"),
            };
            embed["description"] = json!(tf(
                lang,
                "discord.alert.handled",
                &[&escape_markdown(by), did]
            ));
            (
                tf(lang, "discord.alert.handled_line", &[&round, &a, &b]),
                vec![desk],
            )
        }
    };
    json!({
        "content": line,
        "embeds": [embed],
        "components": rows(buttons),
        "allowed_mentions": { "parse": [] },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alert() -> Alert<'static> {
        Alert {
            lang: "en",
            event: "Friday Cup",
            round: "Semifinals",
            players: ["Ann", "Bob_1"],
            from: Some("Ann"),
            text: Some("Cannot connect, *lag*"),
            desk: "https://brackets.example/desk",
        }
    }

    #[test]
    fn an_open_alert_says_what_and_offers_each_action() {
        let id = |action: Action| format!("al:{}:cup:problem-r1-1-1", action.id());
        let message = alert_dm(&alert(), &State::Open(&id));
        assert_eq!(message["content"], "Problem in Semifinals: Ann vs Bob\\_1.");
        let embed = &message["embeds"][0];
        assert_eq!(embed["color"], BAD);
        assert_eq!(embed["fields"][1]["value"], "Cannot connect, \\*lag\\*");
        let buttons = message["components"][0]["components"].as_array().unwrap();
        let ids: Vec<&str> = buttons
            .iter()
            .filter_map(|b| b["custom_id"].as_str())
            .collect();
        assert_eq!(
            ids,
            [
                "al:call:cup:problem-r1-1-1",
                "al:hold:cup:problem-r1-1-1",
                "al:done:cup:problem-r1-1-1"
            ]
        );
        assert_eq!(buttons[3]["url"], "https://brackets.example/desk");
    }

    #[test]
    fn a_handled_alert_names_who_and_drops_the_actions() {
        let message = alert_dm(
            &alert(),
            &State::Handled {
                by: "Kai",
                action: Action::Hold,
            },
        );
        assert_eq!(message["embeds"][0]["description"], "Kai held the set.");
        assert_eq!(message["embeds"][0]["color"], DONE);
        let buttons = message["components"][0]["components"].as_array().unwrap();
        assert_eq!(buttons.len(), 1, "the desk link alone");
        assert_eq!(Action::from_id("hold"), Some(Action::Hold));
        assert_eq!(Action::from_id("ban"), None);
    }
}
