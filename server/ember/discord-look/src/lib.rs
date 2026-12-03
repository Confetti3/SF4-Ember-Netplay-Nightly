//! How SF4 Ember shows tournaments in Discord (mockups in the discord-look
//! report): the messages the notifier and the bridge send, as Discord's
//! message JSON, so both look the same.
//!
//! Every message says its state in words; the embed's colour only repeats
//! it. A message a phone notifies about starts with one plain sentence,
//! because a notification for an embed alone shows no text. Names and
//! titles are escaped, mentions never ping unless a caller allows them.
pub mod alert;
pub mod board;
pub mod dm;
pub mod news;
pub mod panel;
pub mod result;
pub mod text;

use serde_json::{Value, json};

/// Ember orange: a set called or being played.
pub const EMBER: u32 = 0xFF8738;
/// Done, decided.
pub const DONE: u32 = 0xA4CEA0;
/// Waiting for an organizer.
pub const PENDING: u32 = 0xF1C477;
/// Disputed or failed.
pub const BAD: u32 = 0xFFAAA0;

/// Discord's button styles.
pub const PRIMARY: u8 = 1;
pub const SECONDARY: u8 = 2;
pub const SUCCESS: u8 = 3;
pub const DANGER: u8 = 4;
const LINK: u8 = 5;

/// Discord's longest `custom_id`.
pub const MAX_CUSTOM_ID: usize = 100;
/// Discord's longest button label.
const MAX_LABEL: usize = 80;

/// Keeps names and labels from being read as Discord formatting.
pub fn escape_markdown(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if matches!(
            ch,
            '\\' | '*' | '_' | '~' | '`' | '|' | '>' | '[' | ']' | '(' | ')' | '#' | '@' | '<'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn label(text: &str) -> String {
    text.chars().take(MAX_LABEL).collect()
}

/// A button that opens `url`. Plain channel webhooks may send these with
/// `with_components=true`; they need no interactions endpoint.
pub fn link_button(text: &str, url: &str) -> Value {
    json!({ "type": 2, "style": LINK, "label": label(text), "url": url })
}

/// A button whose press comes to the application as `custom_id`, or none
/// when the ID is too long for Discord.
pub fn button(text: &str, style: u8, custom_id: &str, disabled: bool) -> Option<Value> {
    (custom_id.len() <= MAX_CUSTOM_ID).then(|| {
        json!({ "type": 2, "style": style, "label": label(text), "custom_id": custom_id, "disabled": disabled })
    })
}

/// One row of buttons, or no rows when there are none.
pub fn rows(buttons: Vec<Value>) -> Value {
    if buttons.is_empty() {
        json!([])
    } else {
        json!([{ "type": 1, "components": buttons }])
    }
}

/// An embed field; `inline` ones sit side by side, three on a desktop and
/// two on a phone.
/// Discord's most buttons in a message: five rows of five.
const MAX_ROWS: usize = 5;
const PER_ROW: usize = 5;

/// A link Discord takes for a button or a masked link: a web address,
/// short, and nothing that ends the link early.
pub fn is_link(url: &str) -> bool {
    url.len() <= 512
        && (url.starts_with("https://") || url.starts_with("http://"))
        && !url
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '(' | ')' | '|' | '`' | '"'))
}

/// Adds a link button to a message body's buttons, unless it has one to
/// `url` already, it is no link, or the message is full. Whether it is
/// there now.
pub fn add_link(body: &mut Value, text: &str, url: &str) -> bool {
    if !is_link(url) {
        return false;
    }
    if !body["components"].is_array() {
        body["components"] = json!([]);
    }
    let rows = body["components"].as_array_mut().expect("an array");
    let has = |row: &Value| {
        row["components"]
            .as_array()
            .is_some_and(|buttons| buttons.iter().any(|b| b["url"] == url))
    };
    if rows.iter().any(has) {
        return true;
    }
    let button = link_button(text, url);
    if let Some(row) = rows.iter_mut().find(|row| {
        row["components"]
            .as_array()
            .is_some_and(|buttons| buttons.len() < PER_ROW)
    }) {
        row["components"]
            .as_array_mut()
            .expect("an array")
            .push(button);
        return true;
    }
    if rows.len() >= MAX_ROWS {
        return false;
    }
    rows.push(json!({ "type": 1, "components": [button] }));
    true
}

pub fn field(name: &str, value: &str, inline: bool) -> Value {
    json!({ "name": name, "value": value, "inline": inline })
}

/// A Discord timestamp, shown in each reader's own time zone: `t` short
/// time, `R` relative, `F` long date and time.
pub fn timestamp(unix: u64, style: char) -> String {
    format!("<t:{unix}:{style}>")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_and_mentions_are_escaped() {
        assert_eq!(
            escape_markdown("**Player 1** @everyone <@42>"),
            "\\*\\*Player 1\\*\\* \\@everyone \\<\\@42\\>"
        );
    }

    #[test]
    fn a_custom_id_too_long_for_discord_makes_no_button() {
        assert!(button("Ready", SUCCESS, &"x".repeat(100), false).is_some());
        assert!(button("Ready", SUCCESS, &"x".repeat(101), false).is_none());
    }

    #[test]
    fn a_link_joins_the_buttons_once_and_never_past_discords_limit() {
        let mut body = json!({ "content": "x" });
        assert!(add_link(&mut body, "Bracket", "https://e/t/cup"));
        assert!(add_link(&mut body, "Bracket", "https://e/t/cup"));
        assert_eq!(
            body["components"][0]["components"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(!add_link(&mut body, "Bad", "https://e/a b"));
        assert!(!add_link(&mut body, "Bad", "javascript:alert(1)"));
        for n in 1..25 {
            assert!(add_link(&mut body, "Replay", &format!("https://e/{n}")));
        }
        assert!(
            !add_link(&mut body, "Replay", "https://e/26"),
            "25 is Discord's limit"
        );
        let rows = body["components"].as_array().unwrap();
        assert_eq!(rows.len(), 5);
        assert!(
            rows.iter()
                .all(|row| row["components"].as_array().unwrap().len() == 5)
        );
    }

    #[test]
    fn a_label_is_cut_to_discords_length() {
        let long = "é".repeat(90);
        assert_eq!(
            link_button(&long, "https://e")["label"]
                .as_str()
                .unwrap()
                .chars()
                .count(),
            80
        );
    }
}
