//! The sign-up and check-in panels: one bot message each in an event's
//! channel, with buttons that act on the bracket site as the presser, edited
//! in place while sign-ups or check-in are open and a last time when they
//! close. Only the bot can post them: a channel webhook no application owns
//! cannot carry buttons that act.
use serde_json::{Value, json};

use crate::{
    DONE, PENDING, PRIMARY, SECONDARY, SUCCESS, button, escape_markdown, field, is_link,
    link_button, rows,
    text::{t, tf},
    timestamp,
};

/// Discord's longest field value.
const MAX_FIELD: usize = 1024;

/// An event while sign-ups are open, or once they closed.
#[derive(Clone, Debug, Default)]
pub struct SignUps {
    pub lang: String,
    pub title: String,
    /// `single`, `double`, `swiss`, `round_robin`.
    pub format: String,
    pub games_to_win: u32,
    pub starts_at: Option<u64>,
    /// The names signed up, in order.
    pub entrants: Vec<String>,
    pub cap: Option<u32>,
    /// Whether check-in follows sign-ups.
    pub check_in: bool,
    pub open: bool,
    pub page: String,
    /// The buttons' `custom_id`s.
    pub sign_up: String,
    pub leave: String,
}

/// An event while check-in is open, or once it closed.
#[derive(Clone, Debug, Default)]
pub struct CheckIn {
    pub lang: String,
    pub title: String,
    pub starts_at: Option<u64>,
    pub checked_in: u32,
    pub total: u32,
    /// Who has not checked in: still missing while open, dropped once closed.
    pub missing: Vec<String>,
    pub open: bool,
    pub page: String,
    pub check_in: String,
}

/// The sign-up panel, as a message body.
pub fn sign_up_panel(panel: &SignUps) -> Value {
    let lang = panel.lang.as_str();
    let title = escape_markdown(&panel.title);
    let count = panel.entrants.len() as u32;
    let format = match panel.format.as_str() {
        "double" => t(lang, "discord.format.double"),
        "swiss" => t(lang, "discord.format.swiss"),
        "round_robin" => t(lang, "discord.format.round_robin"),
        _ => t(lang, "discord.format.single"),
    };
    let mut about = format!(
        "{format} · {}",
        tf(lang, "discord.first_to", &[&panel.games_to_win.to_string()])
    );
    if let Some(at) = panel.starts_at {
        about.push('\n');
        about.push_str(&tf(
            lang,
            "discord.news.starts",
            &[&timestamp(at, 'F'), &timestamp(at, 'R')],
        ));
    }
    let players = match panel.cap {
        Some(cap) if count >= cap => tf(
            lang,
            "discord.panel.players_full",
            &[&count.to_string(), &cap.to_string()],
        ),
        Some(cap) => tf(
            lang,
            "discord.panel.players_of",
            &[
                &count.to_string(),
                &cap.to_string(),
                &(cap - count).to_string(),
            ],
        ),
        None => format!("**{count}**"),
    };
    let mut fields = vec![field(t(lang, "discord.panel.players"), &players, true)];
    if panel.open {
        let closes = match (panel.check_in, panel.starts_at) {
            (true, _) => t(lang, "discord.panel.closes_check_in").to_owned(),
            (false, Some(at)) => tf(
                lang,
                "discord.panel.closes_at",
                &[&timestamp(at, 'F'), &timestamp(at, 'R')],
            ),
            (false, None) => t(lang, "discord.panel.closes_start").to_owned(),
        };
        fields.push(field(t(lang, "discord.panel.closes"), &closes, true));
    }
    if !panel.entrants.is_empty() {
        fields.push(field(
            t(lang, "discord.panel.signed_up"),
            &names(lang, &panel.entrants),
            false,
        ));
    }
    let state = if panel.open {
        "discord.panel.sign_ups_open"
    } else {
        "discord.panel.sign_ups_closed"
    };
    let mut buttons: Vec<Value> = Vec::new();
    buttons.extend(button(
        t(lang, "discord.button.sign_up"),
        PRIMARY,
        &panel.sign_up,
        !panel.open,
    ));
    if panel.open {
        buttons.extend(button(
            t(lang, "discord.button.leave"),
            SECONDARY,
            &panel.leave,
            false,
        ));
    }
    if is_link(&panel.page) {
        buttons.push(link_button(
            t(lang, "discord.button.event_page"),
            &panel.page,
        ));
    }
    json!({
        "embeds": [{
            "author": { "name": t(lang, "discord.panel.sign_up_author") },
            "title": tf(lang, state, &[&title]),
            "description": about,
            "color": if panel.open { PENDING } else { crate::EMBER },
            "fields": fields,
        }],
        "components": rows(buttons),
        "allowed_mentions": { "parse": [] },
    })
}

/// The check-in panel, as a message body. Its first post's text pings the
/// players still missing (`check_in_pings`); an edit keeps that text.
pub fn check_in_panel(panel: &CheckIn) -> Value {
    let lang = panel.lang.as_str();
    let title = escape_markdown(&panel.title);
    let mut embed = json!({
        "author": { "name": t(lang, "discord.panel.check_in_author") },
        "color": if panel.open { PENDING } else { DONE },
    });
    let checked = tf(
        lang,
        "discord.panel.checked_in_of",
        &[&panel.checked_in.to_string(), &panel.total.to_string()],
    );
    let mut fields = vec![field(t(lang, "discord.panel.checked_in"), &checked, true)];
    if panel.open {
        embed["title"] = json!(tf(lang, "discord.panel.check_in_open", &[&title]));
        embed["description"] = json!(match panel.starts_at {
            Some(at) => tf(
                lang,
                "discord.panel.check_in_closes",
                &[&timestamp(at, 't'), &timestamp(at, 'R')]
            ),
            None => t(lang, "discord.panel.check_in_closes_start").to_owned(),
        });
        if !panel.missing.is_empty() {
            fields.push(field(
                &tf(
                    lang,
                    "discord.panel.missing",
                    &[&panel.missing.len().to_string()],
                ),
                &names(lang, &panel.missing),
                true,
            ));
        }
    } else {
        embed["title"] = json!(tf(lang, "discord.panel.check_in_closed", &[&title]));
        if !panel.missing.is_empty() {
            fields.push(field(
                &tf(
                    lang,
                    "discord.panel.dropped",
                    &[&panel.missing.len().to_string()],
                ),
                &names(lang, &panel.missing),
                true,
            ));
        }
    }
    embed["fields"] = json!(fields);
    let mut buttons: Vec<Value> = Vec::new();
    buttons.extend(button(
        t(lang, "discord.button.check_in"),
        SUCCESS,
        &panel.check_in,
        !panel.open,
    ));
    if is_link(&panel.page) {
        buttons.push(link_button(
            t(lang, "discord.button.event_page"),
            &panel.page,
        ));
    }
    json!({
        "embeds": [embed],
        "components": rows(buttons),
        "allowed_mentions": { "parse": [] },
    })
}

/// The first check-in post's text: it pings the players still missing.
pub fn check_in_pings(lang: &str, open: bool, missing: &[String]) -> Value {
    let mut text = if open {
        t(lang, "discord.panel.check_in_line").to_owned()
    } else {
        t(lang, "discord.panel.check_in_closed_line").to_owned()
    };
    let users: Vec<&String> = if open {
        missing.iter().take(50).collect()
    } else {
        Vec::new()
    };
    for user in &users {
        text.push_str(&format!(" <@{user}>"));
    }
    json!({ "content": text, "allowed_mentions": { "parse": [], "users": users } })
}

/// Names in one field, cut to Discord's length with "and N more".
fn names(lang: &str, all: &[String]) -> String {
    let mut out = String::new();
    for (n, name) in all.iter().enumerate() {
        let name = escape_markdown(name);
        let tail = tf(lang, "discord.board.more", &[&(all.len() - n).to_string()]);
        if out.len() + name.len() + 2 + tail.len() + 2 > MAX_FIELD {
            out.push_str(&tail);
            return out;
        }
        if n > 0 {
            out.push_str(", ");
        }
        out.push_str(&name);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open() -> SignUps {
        SignUps {
            lang: "en".into(),
            title: "Friday *Cup*".into(),
            format: "double".into(),
            games_to_win: 2,
            starts_at: Some(1_796_493_600),
            entrants: vec!["Kaito".into(), "Rook_1".into()],
            cap: Some(16),
            check_in: true,
            open: true,
            page: "https://brackets.example/t/cup".into(),
            sign_up: "tournament:signup:cup".into(),
            leave: "tournament:leave:cup".into(),
        }
    }

    #[test]
    fn an_open_sign_up_panel_counts_against_the_cap_and_says_when_it_closes() {
        let body = sign_up_panel(&open());
        let embed = &body["embeds"][0];
        assert_eq!(embed["title"], "Friday \\*Cup\\* · Sign-ups open");
        assert!(
            embed["description"]
                .as_str()
                .unwrap()
                .starts_with("Double elimination · First to 2\nStarts <t:1796493600:F>")
        );
        assert_eq!(embed["fields"][0]["value"], "**2** of 16 · 14 places left");
        assert_eq!(embed["fields"][1]["value"], "When check-in opens");
        assert_eq!(embed["fields"][2]["value"], "Kaito, Rook\\_1");
        let buttons = &body["components"][0]["components"];
        assert_eq!(buttons[0]["custom_id"], "tournament:signup:cup");
        assert_eq!(buttons[0]["disabled"], false);
        assert_eq!(buttons[1]["label"], "Leave");
        assert_eq!(buttons[2]["url"], "https://brackets.example/t/cup");
        assert_eq!(body["allowed_mentions"]["parse"], json!([]));
    }

    #[test]
    fn a_closed_sign_up_panel_greys_out_its_button() {
        let mut closed = open();
        closed.open = false;
        closed.cap = Some(2);
        let body = sign_up_panel(&closed);
        assert_eq!(
            body["embeds"][0]["title"],
            "Friday \\*Cup\\* · Sign-ups closed"
        );
        assert_eq!(body["embeds"][0]["fields"][0]["value"], "**2** of 2 · full");
        let buttons = body["components"][0]["components"].as_array().unwrap();
        assert_eq!(buttons[0]["disabled"], true);
        assert_eq!(buttons.len(), 2, "no Leave once closed");
    }

    #[test]
    fn a_check_in_panel_lists_who_is_missing_and_pings_only_them() {
        let panel = CheckIn {
            lang: "en".into(),
            title: "Cup".into(),
            starts_at: Some(1_796_493_600),
            checked_in: 12,
            total: 16,
            missing: vec!["Juno".into(), "Pix".into()],
            open: true,
            page: "https://brackets.example/t/cup".into(),
            check_in: "tournament:checkin:cup".into(),
        };
        let body = check_in_panel(&panel);
        let embed = &body["embeds"][0];
        assert_eq!(embed["title"], "Cup · Check in now");
        assert_eq!(
            embed["description"],
            "Check-in closes at the start, <t:1796493600:t> (<t:1796493600:R>). Players who have not checked in are dropped."
        );
        assert_eq!(embed["fields"][1]["name"], "Still missing · 2");
        assert_eq!(embed["fields"][1]["value"], "Juno, Pix");
        let pings = check_in_pings("en", true, &["300000000000000001".into()]);
        assert_eq!(pings["content"], "Check-in is open. <@300000000000000001>");
        assert_eq!(
            pings["allowed_mentions"]["users"],
            json!(["300000000000000001"])
        );
        let closed = check_in_panel(&CheckIn {
            open: false,
            ..panel
        });
        assert_eq!(closed["embeds"][0]["title"], "Cup · Check-in closed");
        assert_eq!(closed["embeds"][0]["fields"][1]["name"], "Dropped · 2");
        assert_eq!(closed["components"][0]["components"][0]["disabled"], true);
    }

    #[test]
    fn a_long_list_of_names_is_cut() {
        let many: Vec<String> = (0..300).map(|n| format!("player{n}")).collect();
        let text = names("en", &many);
        assert!(text.len() <= MAX_FIELD);
        assert!(text.ends_with("more"), "{text}");
    }
}
