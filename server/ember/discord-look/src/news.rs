//! A channel's news beside the board: one card per site feed item (an event
//! opening sign-ups, a set going live, an organizer's call, a set going on
//! stream), in place of a plain line. The players an item calls are pinged
//! by the message's text, never by the card.
use serde_json::{Value, json};

use crate::{
    EMBER, PENDING, escape_markdown, is_link,
    text::{t, tf},
    timestamp,
};

/// One feed item.
#[derive(Clone, Debug, Default)]
pub struct News {
    pub lang: String,
    /// The site's kind: `state`, `reminder`, `set_live`, `call`, `stream`, ...
    pub kind: String,
    /// The site's own sentence, as plain text.
    pub text: String,
    /// The tournament's title, shown under a set's card.
    pub event: String,
    /// Whether the item is about one set.
    pub about_a_set: bool,
    pub starts_at: Option<u64>,
    /// The tournament's page.
    pub page: Option<String>,
    /// Where to watch, for `stream`.
    pub watch: Option<String>,
}

/// The item as one embed; up to ten share a message.
pub fn news_embed(news: &News) -> Value {
    let lang = news.lang.as_str();
    let mut embed = json!({
        "title": cut(&escape_markdown(&news.text), 256),
        "color": if matches!(news.kind.as_str(), "state" | "reminder") { PENDING } else { EMBER },
    });
    if let Some(at) = news.starts_at {
        embed["description"] = json!(tf(
            lang,
            "discord.news.starts",
            &[&timestamp(at, 'F'), &timestamp(at, 'R')]
        ));
    }
    if let Some(page) = news.page.as_deref().filter(|page| is_link(page)) {
        embed["url"] = json!(page);
    }
    if news.about_a_set && !news.event.is_empty() {
        embed["footer"] = json!({ "text": cut(&news.event, 2048) });
    }
    embed
}

/// The buttons the item adds to its message: where to watch.
pub fn news_links(news: &News) -> Vec<(&'static str, String)> {
    news.watch
        .iter()
        .filter(|url| is_link(url))
        .map(|url| (t(&news.lang, "discord.button.watch"), url.clone()))
        .collect()
}

fn cut(text: &str, most: usize) -> String {
    if text.chars().count() <= most {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(most - 1).collect();
    out.push('…');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn live() -> News {
        News {
            lang: "en".into(),
            kind: "set_live".into(),
            text: "Semifinals: Sir_Larps vs FRaccie is live.".into(),
            event: "LarpsCup".into(),
            about_a_set: true,
            starts_at: None,
            page: Some("https://brackets.example/t/larpscup".into()),
            watch: None,
        }
    }

    #[test]
    fn a_set_going_live_is_a_card_with_its_event_and_page() {
        let embed = news_embed(&live());
        assert_eq!(
            embed["title"],
            "Semifinals: Sir\\_Larps vs FRaccie is live."
        );
        assert_eq!(embed["color"], EMBER);
        assert_eq!(embed["url"], "https://brackets.example/t/larpscup");
        assert_eq!(embed["footer"]["text"], "LarpsCup");
        assert!(news_links(&live()).is_empty());
    }

    #[test]
    fn an_event_opening_shows_its_start_in_the_readers_time() {
        let news = News {
            kind: "state".into(),
            text: "LarpsCup: Sign-ups are open.".into(),
            about_a_set: false,
            starts_at: Some(1_796_292_000),
            ..live()
        };
        let embed = news_embed(&news);
        assert_eq!(embed["color"], PENDING);
        assert_eq!(
            embed["description"],
            "Starts <t:1796292000:F> (<t:1796292000:R>)"
        );
        assert!(embed.get("footer").is_none(), "the title names the event");
    }

    #[test]
    fn a_stream_call_out_offers_watch_and_only_for_a_real_link() {
        let mut news = live();
        news.kind = "stream".into();
        news.watch = Some("https://twitch.tv/ember".into());
        assert_eq!(
            news_links(&news),
            [("Watch", "https://twitch.tv/ember".to_owned())]
        );
        news.watch = Some("https://twitch.tv/x> @everyone".into());
        assert!(news_links(&news).is_empty());
    }
}
