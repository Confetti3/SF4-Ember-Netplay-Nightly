//! The bracket site's news in a Discord channel: every `feed_secs` the
//! notifier reads each live tournament's feed past what it already posted
//! and posts what is new as one message, so a busy bracket costs one
//! message a minute. A league's news (a closed season's awards) is listed
//! the same way, with its own feed path. What was posted is kept in its
//! database, so a restart posts nothing twice.
//!
//! An item may name the players it is for (`mentions`, Discord user IDs),
//! who are pinged and no one else; a start time (`starts_at`), shown in each
//! reader's own time zone; and `link`, its tournament's page. News more than
//! an hour old when the notifier first sees it (after a long stop, or the
//! first run on an old site) is passed over, not posted late.
use std::time::Duration;

use ember_discord_look::{
    add_link,
    news::{News, news_embed, news_links},
    result::{SetResult, result_embed},
    text::{t, tf},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    Notifier,
    config::resolve,
    format::escape_markdown,
    sent::{Reset, Sent, classify},
};

/// Discord takes 2000 characters a message.
const MAX_MESSAGE: usize = 1900;
/// A stream page the call-out may link: https, short, nothing that would
/// break out of the line.
fn watchable(url: &str) -> bool {
    url.len() <= 200
        && url.starts_with("https://")
        && !url
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '|' | '`'))
}

/// Discord takes 10 embeds a message.
const MAX_EMBEDS: usize = 10;
/// Discord pings at most 100 users a message.
const MAX_MENTIONS: usize = 100;
/// News older than this is not posted.
const STALE_SECS: i64 = 3600;

/// The site's `/live`: what it lists now, read by the news and the private
/// match messages (`dms.rs`).
#[derive(Deserialize)]
pub(crate) struct Live {
    pub(crate) tournaments: Vec<Listed>,
}

#[derive(Deserialize)]
pub(crate) struct Listed {
    pub(crate) id: String,
    #[serde(default)]
    pub(crate) title: String,
    /// `planned`, `sign_ups`, `check_in`, `live`, ...
    #[serde(default)]
    pub(crate) state: String,
    pub(crate) last: u64,
    /// Where its feed is, when not a tournament's (a league's news).
    #[serde(default)]
    pub(crate) feed: Option<String>,
    /// Its organizers' own Discord channel, which gets its news too.
    #[serde(default)]
    pub(crate) webhook: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct Feed {
    pub(crate) items: Vec<Item>,
}

#[derive(Deserialize)]
pub(crate) struct Item {
    pub(crate) n: u64,
    #[serde(default)]
    pub(crate) kind: String,
    /// The set it is about, if any.
    #[serde(default)]
    pub(crate) set: Option<String>,
    text: String,
    #[serde(default)]
    pub(crate) at: Option<String>,
    #[serde(default)]
    mentions: Vec<String>,
    #[serde(default)]
    starts_at: Option<String>,
    #[serde(default)]
    link: bool,
    /// `stream`: where to watch, which the call-out links.
    #[serde(default)]
    watch: Option<String>,
    /// `alert`: what its organizers hear of privately (`alerts.rs`). Only
    /// the bot token reads it.
    #[serde(default)]
    pub(crate) alert: Option<crate::alerts::SiteAlert>,
    /// A set called with its match: its players' private messages. Only
    /// the bot token reads it.
    #[serde(default)]
    pub(crate) dm: Option<crate::dms::Dm>,
    /// `set_done`: the set's result, for its result post.
    #[serde(default)]
    pub(crate) result: Option<SiteResult>,
}

/// A finished set as the site gives it (names only).
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct SiteResult {
    pub(crate) round_label: String,
    pub(crate) players: [String; 2],
    pub(crate) winner: usize,
    #[serde(default)]
    pub(crate) scores: Option<[u32; 2]>,
    #[serde(default)]
    pub(crate) forfeit: Option<String>,
    #[serde(default)]
    pub(crate) games: Vec<usize>,
    #[serde(default)]
    pub(crate) characters: Vec<[String; 2]>,
    #[serde(default)]
    pub(crate) next: [Option<String>; 2],
}

impl SiteResult {
    pub(crate) fn post(&self, event: &str, page: Option<&str>) -> SetResult {
        SetResult {
            lang: "en".into(),
            event: event.to_owned(),
            round: self.round_label.clone(),
            players: self.players.clone(),
            winner: self.winner.min(1),
            scores: self.scores,
            forfeit: self.forfeit.clone(),
            games: self.games.clone(),
            characters: self.characters.clone(),
            next: self.next.clone(),
            page: page.map(str::to_owned),
            corrected: false,
        }
    }
}

/// One item as a card: its embed and the link buttons it brings.
struct Card {
    embed: Value,
    links: Vec<(String, String)>,
    /// The tournament it is from.
    tournament: String,
    /// A finished set's ID and round, which gets a Replay button once
    /// its replays are archived (`replays.rs`).
    result: Option<(String, String)>,
}

/// What a round posts to one channel: its lines and the players it pings.
#[derive(Default)]
struct Post {
    lines: Vec<String>,
    users: Vec<String>,
    /// The channel has a board, which shows results, upsets and streaks;
    /// each finished set is then a result post of its own, and every other
    /// item a card of its own.
    board: bool,
    /// The cards, with a board.
    cards: Vec<Card>,
    /// The tournament whose items are being added, and its title.
    tournament: String,
    event: String,
}

impl Post {
    fn is_empty(&self) -> bool {
        self.lines.is_empty() && self.cards.is_empty()
    }

    /// The players an item calls, pinged by the message.
    fn ping(&mut self, item: &Item) {
        for user in item.mentions.iter().filter(|user| is_user(user)) {
            if !self.users.contains(user) && self.users.len() < MAX_MENTIONS {
                self.users.push(user.clone());
            }
        }
    }

    /// An item as a line: its text, its start time in the reader's own
    /// time zone, its page, and the players it calls. Old news is left out.
    fn add(&mut self, item: &Item, page: Option<&str>, now: i64) {
        // A set's new attempt is for its players' private messages alone,
        // an alert for its organizers'.
        if item.kind == "rematch" || item.kind == "alert" {
            return;
        }
        if self.board && matches!(item.kind.as_str(), "set_done" | "upset" | "streak") {
            if let Some(result) = item.result.as_ref().filter(|_| item.kind == "set_done") {
                self.cards.push(Card {
                    embed: result_embed(&result.post(&self.event, page)),
                    links: bracket(page),
                    tournament: self.tournament.clone(),
                    result: item
                        .set
                        .clone()
                        .map(|set| (set, result.round_label.clone())),
                });
            } else if let Some(card) = self.cards.last_mut().filter(|card| {
                item.kind != "set_done"
                    && matches!((&card.result, &item.set), (Some((set, _)), Some(of)) if set == of)
            }) {
                // An upset or a streak is a line of its set's result post.
                let said = card.embed["description"].as_str().unwrap_or_default();
                card.embed["description"] =
                    json!(format!("{said}\n{}", escape_markdown(&item.text)));
            }
            return;
        }
        if item
            .at
            .as_deref()
            .and_then(unix)
            .is_some_and(|at| at < now - STALE_SECS)
        {
            return;
        }
        if self.board {
            let news = News {
                lang: "en".into(),
                kind: item.kind.clone(),
                text: item.text.clone(),
                event: self.event.clone(),
                about_a_set: item.set.is_some(),
                starts_at: item.starts_at.as_deref().and_then(unix).map(|at| at as u64),
                page: page.map(str::to_owned),
                watch: item.watch.clone().filter(|url| watchable(url)),
            };
            let mut links: Vec<(String, String)> = news_links(&news)
                .into_iter()
                .map(|(text, url)| (text.to_owned(), url))
                .collect();
            links.extend(bracket(page));
            self.cards.push(Card {
                embed: news_embed(&news),
                links,
                tournament: self.tournament.clone(),
                result: None,
            });
            self.ping(item);
            return;
        }
        let mut line = escape_markdown(&item.text);
        if let Some(at) = item.starts_at.as_deref().and_then(unix) {
            line.push_str(&format!(" Starts <t:{at}:F> (<t:{at}:R>)."));
        }
        if let (true, Some(page)) = (item.link, page) {
            line.push_str(&format!(" <{page}>"));
        }
        // Linked bare, so Discord shows the stream's preview.
        if let Some(watch) = item.watch.as_deref().filter(|url| watchable(url)) {
            line.push_str(&format!(" Watch: {watch}"));
        }
        for user in item.mentions.iter().filter(|user| is_user(user)) {
            line.push_str(&format!(" <@{user}>"));
        }
        self.ping(item);
        self.lines.push(line);
    }
}

/// The tournament's page as a Bracket button.
fn bracket(page: Option<&str>) -> Vec<(String, String)> {
    page.map(|page| {
        (
            t("en", "discord.button.bracket").to_owned(),
            page.to_owned(),
        )
    })
    .into_iter()
    .collect()
}

/// A Discord webhook's ID in its URL.
pub(crate) fn webhook_id(url: &str) -> Option<&str> {
    let (_, rest) = url.split_once("/webhooks/")?;
    let id = rest.split('/').next()?;
    ((17..=20).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())).then_some(id)
}

/// Whether a tournament's own channel is the shared one: its news and
/// board then go there once.
pub(crate) fn is_shared(listed: &str, shared: Option<&str>) -> bool {
    matches!((webhook_id(listed), shared.and_then(webhook_id)), (Some(a), Some(b)) if a == b)
}

impl Notifier {
    pub(crate) fn follows_feeds(&self) -> bool {
        // The shared channel or a tournament's own: either is somewhere to post.
        self.0
            .config
            .brackets
            .as_ref()
            .is_some_and(|brackets| brackets.feed)
    }

    pub(crate) async fn follow_feeds(self) {
        let secs = self
            .0
            .config
            .brackets
            .as_ref()
            .map_or(60, |brackets| brackets.feed_secs.max(10));
        loop {
            self.post_news().await;
            tokio::time::sleep(Duration::from_secs(secs)).await;
        }
    }

    /// One round of channel news (and boards, with `brackets.board`), as the
    /// news task runs it every `feed_secs`.
    pub async fn news_round(&self) {
        self.post_news().await;
    }

    /// One round: what is new in every live tournament, as one post.
    pub(crate) async fn post_news(&self) {
        let Some(brackets) = &self.0.config.brackets else {
            return;
        };
        let base = brackets.base.trim_end_matches('/');
        let Ok(token) = resolve(&brackets.token) else {
            return;
        };
        let get = |url: String| self.0.http.get(url).bearer_auth(token.as_str()).send();
        let Some(live) = self.live(base, &token).await else {
            return;
        };
        self.check_replays(base, &live).await;
        if brackets.board {
            self.update_boards(base, &live).await;
            self.update_panels(base, &live).await;
        }
        let now = self.0.clock.now() as i64;
        // Each tournament with a channel of its own gets its news there too,
        // kept apart from what the shared channel was sent.
        let shared = self.0.discord_url.as_deref().map(|url| url.as_str());
        for tournament in &live.tournaments {
            let Some(url) = tournament
                .webhook
                .as_deref()
                .filter(|url| !is_shared(url, shared))
                .and_then(|url| own_channel(&brackets.webhooks, url))
            else {
                continue;
            };
            let key = format!("hook:{}", tournament.id);
            let after = self.posted(&key);
            if tournament.last <= after {
                continue;
            }
            let Ok(response) = get(format!(
                "{base}/tournaments/{}/feed?after={after}",
                tournament.id
            ))
            .await
            else {
                continue;
            };
            let Ok(feed) = response.json::<Feed>().await else {
                continue;
            };
            let Some(last) = feed.items.last().map(|item| item.n) else {
                continue;
            };
            let page = format!("{base}/t/{}", tournament.id);
            let mut post = Post {
                board: brackets.board,
                tournament: tournament.id.clone(),
                event: tournament.title.clone(),
                ..Post::default()
            };
            for item in &feed.items {
                post.add(item, Some(&page), now);
            }
            if post.is_empty() || matches!(self.post_to(&url, &key, &post).await, Sent::Done) {
                self.set_posted(&key, last);
            }
        }
        let mut post = Post {
            board: brackets.board,
            ..Post::default()
        };
        let mut seen = Vec::new();
        for tournament in live.tournaments {
            let after = self.posted(&tournament.id);
            if tournament.last <= after {
                continue;
            }
            let path = match &tournament.feed {
                Some(path)
                    if path.starts_with('/') && !path.contains("..") && !path.contains("//") =>
                {
                    path.clone()
                }
                Some(_) => continue,
                None => format!("/tournaments/{}/feed", tournament.id),
            };
            let Ok(response) = get(format!("{base}{path}?after={after}")).await else {
                continue;
            };
            let Ok(feed) = response.json::<Feed>().await else {
                continue;
            };
            if let Some(last) = feed.items.last() {
                seen.push((tournament.id.clone(), last.n));
            }
            let page = (tournament.feed.is_none()).then(|| format!("{base}/t/{}", tournament.id));
            post.event = tournament.title.clone();
            post.tournament = tournament.id.clone();
            for item in &feed.items {
                post.add(item, page.as_deref(), now);
            }
        }
        let Some(url) = self.0.discord_url.clone() else {
            return;
        };
        if post.is_empty() || matches!(self.post_to(url.as_str(), "main", &post).await, Sent::Done)
        {
            for (id, n) in seen {
                self.set_posted(&id, n);
            }
        }
    }

    /// What the site lists now, read with its bot token.
    pub(crate) async fn live(&self, base: &str, token: &str) -> Option<Live> {
        match self
            .0
            .http
            .get(format!("{base}/live"))
            .bearer_auth(token)
            .send()
            .await
        {
            Ok(response) if response.status().is_success() => response.json::<Live>().await.ok(),
            _ => None,
        }
    }

    /// A round's post to one channel (`channel`: `main` or `hook:<id>`).
    async fn post_to(&self, url: &str, channel: &str, post: &Post) -> Sent {
        let username = self
            .0
            .config
            .discord
            .as_ref()
            .map_or("Ember", |config| config.username.as_str());
        if !post.board {
            let body = json!({
                "username": username,
                "content": message(&post.lines),
                "allowed_mentions": allowed(&post.users),
            });
            return self.send_hook(url, &body).await;
        }
        // Ten cards a message; only the first pings, by its text.
        let mut sent = Sent::Done;
        for (n, cards) in post.cards.chunks(MAX_EMBEDS).enumerate() {
            let embeds: Vec<&Value> = cards.iter().map(|card| &card.embed).collect();
            let mut body = json!({ "username": username, "embeds": embeds, "components": [] });
            if n == 0 && !post.users.is_empty() {
                let pings: Vec<String> =
                    post.users.iter().map(|user| format!("<@{user}>")).collect();
                body["content"] = json!(pings.join(" "));
                body["allowed_mentions"] = allowed(&post.users);
            } else {
                body["allowed_mentions"] = json!({ "parse": [] });
            }
            let several = cards
                .iter()
                .any(|card| card.tournament != cards[0].tournament);
            let results = cards.iter().filter(|card| card.result.is_some()).count();
            for card in cards {
                for (text, link) in &card.links {
                    // Two events' Bracket buttons are told apart by title.
                    let text = match card.embed["footer"]["text"].as_str() {
                        Some(event) if several && card.result.is_some() => {
                            format!("{text}: {event}")
                        }
                        _ => text.clone(),
                    };
                    add_link(&mut body, &text, link);
                }
                if let Some((set, round)) = &card.result
                    && let Some(replay) = self.replay_link(&card.tournament, set)
                {
                    add_link(&mut body, &replay_label(results, round), &replay);
                }
            }
            let (outcome, answer) = self
                .send_hook_answer(
                    &crate::board::at(url, "", "wait=true&with_components=true"),
                    &body,
                )
                .await;
            sent = outcome;
            if !matches!(sent, Sent::Done) {
                break;
            }
            let sets: Vec<[&str; 3]> = cards
                .iter()
                .filter_map(|card| {
                    let (set, round) = card.result.as_ref()?;
                    Some([card.tournament.as_str(), set.as_str(), round.as_str()])
                })
                .collect();
            if let Some(id) = answer.as_ref().and_then(|answer| answer["id"].as_str())
                && !sets.is_empty()
                && is_user(id)
            {
                self.keep_post(channel, id, &body, &sets);
            }
        }
        sent
    }

    /// A webhook post's outcome and, when it went, Discord's answer.
    async fn send_hook_answer(&self, url: &str, body: &Value) -> (Sent, Option<Value>) {
        match self.0.http.post(url).json(body).send().await {
            Ok(response) if response.status().is_success() => {
                (Sent::Done, response.json().await.ok())
            }
            other => (
                classify(
                    other,
                    Reset::After("x-ratelimit-reset-after"),
                    self.0.clock.now(),
                )
                .await,
                None,
            ),
        }
    }

    async fn send_hook(&self, url: &str, body: &Value) -> Sent {
        classify(
            self.0.http.post(url).json(body).send().await,
            Reset::After("x-ratelimit-reset-after"),
            self.0.clock.now(),
        )
        .await
    }

    pub(crate) fn posted(&self, id: &str) -> u64 {
        self.0
            .db
            .lock()
            .ok()
            .and_then(|db| {
                db.query_row(
                    "SELECT posted FROM feeds WHERE tournament = ?1",
                    [id],
                    |row| row.get(0),
                )
                .ok()
            })
            .unwrap_or(0)
    }

    pub(crate) fn set_posted(&self, id: &str, n: u64) {
        if let Ok(db) = self.0.db.lock() {
            let _ = db.execute(
                "INSERT INTO feeds (tournament, posted) VALUES (?1, ?2)
                 ON CONFLICT (tournament) DO UPDATE SET posted = MAX(posted, excluded.posted)",
                rusqlite::params![id, n],
            );
        }
    }
}

/// The lines as one message, cut where Discord would refuse it.
fn message(lines: &[String]) -> String {
    let mut text = String::new();
    for line in lines {
        if text.len() + line.len() + 1 > MAX_MESSAGE {
            text.push('…');
            break;
        }
        text.push_str(line);
        text.push('\n');
    }
    text.trim_end().to_owned()
}

/// A Replay button's words: the round when the message has several results.
pub(crate) fn replay_label(results: usize, round: &str) -> String {
    if results > 1 {
        tf("en", "discord.button.replay_of", &[round])
    } else {
        t("en", "discord.button.replay").to_owned()
    }
}

/// News pings only the players its items name, never roles or everyone.
fn allowed(users: &[String]) -> serde_json::Value {
    if users.is_empty() {
        json!({ "parse": [] })
    } else {
        json!({ "parse": [], "users": users })
    }
}

/// A Discord user ID: 17 to 20 digits.
pub(crate) fn is_user(id: &str) -> bool {
    (17..=20).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_digit())
}

/// Unix seconds of a UTC time as the site writes it (`2026-12-05T18:00:00.000Z`).
pub(crate) fn unix(iso: &str) -> Option<i64> {
    let b = iso.as_bytes();
    if b.len() < 20
        || b[4] != b'-'
        || b[7] != b'-'
        || b[10] != b'T'
        || b[13] != b':'
        || b[16] != b':'
        || !iso.ends_with('Z')
    {
        return None;
    }
    let n = |from: usize, to: usize| iso.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let (hour, minute, second) = (n(11, 13)?, n(14, 16)?, n(17, 19)?);
    if !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || hour > 23
        || minute > 59
        || second > 60
    {
        return None;
    }
    // Days from 1970-01-01 to the date (Howard Hinnant's days_from_civil).
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146_097 + doe - 719_468) * 86_400 + hour * 3600 + minute * 60 + second)
}

/// A tournament's own channel, posted to under `base`: only a Discord
/// webhook's ID and token are taken from what the site lists, so no other
/// address is ever called.
pub(crate) fn own_channel(base: &str, url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("https://discord.com/api/webhooks/")
        .or_else(|| url.strip_prefix("https://discordapp.com/api/webhooks/"))?;
    let (id, token) = rest.split_once('/')?;
    let id_ok = (17..=20).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_digit());
    let token_ok = (1..=100).contains(&token.len())
        && token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-');
    (id_ok && token_ok).then(|| format!("{}/{id}/{token}", base.trim_end_matches('/')))
}

#[cfg(test)]
mod tests {
    use super::own_channel;

    #[test]
    fn only_a_discord_webhook_is_a_channel() {
        let base = "https://discord.com/api/webhooks";
        assert_eq!(
            own_channel(
                base,
                "https://discord.com/api/webhooks/123456789012345678/abc_DEF-1"
            )
            .as_deref(),
            Some("https://discord.com/api/webhooks/123456789012345678/abc_DEF-1")
        );
        for url in [
            "https://example.com/api/webhooks/123456789012345678/abc",
            "https://discord.com/api/webhooks/123/abc",
            "https://discord.com/api/webhooks/123456789012345678/a/../b",
            "https://discord.com/api/webhooks/123456789012345678/",
        ] {
            assert_eq!(own_channel(base, url), None, "{url}");
        }
    }
}

#[test]
fn a_site_time_is_unix_seconds() {
    assert_eq!(unix("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(unix("2026-12-05T18:00:00.000Z"), Some(1_796_493_600));
    assert_eq!(unix("2024-02-29T12:30:15Z"), Some(1_709_209_815));
    assert_eq!(unix("2026-12-05 18:00"), None);
    assert_eq!(unix("2026-13-05T18:00:00Z"), None);
}

#[test]
fn an_item_shows_its_time_page_and_players_and_old_news_is_left_out() {
    let item = |at: &str| Item {
        n: 1,
        set: None,
        result: None,
        watch: None,
        alert: None,
        text: "Weekly: check-in is open.".into(),
        at: Some(at.into()),
        mentions: vec!["340636398203961346".into(), "@everyone".into()],
        starts_at: Some("2026-12-05T18:00:00.000Z".into()),
        link: true,
        kind: "state".into(),
        dm: None,
    };
    let now = unix("2026-12-05T17:30:00Z").unwrap();
    let mut post = Post::default();
    post.add(
        &item("2026-12-05T17:29:00Z"),
        Some("https://brackets.example/t/weekly"),
        now,
    );
    post.add(
        &item("2026-12-05T16:00:00Z"),
        Some("https://brackets.example/t/weekly"),
        now,
    );
    assert_eq!(
        post.lines,
        [
            "Weekly: check-in is open. Starts <t:1796493600:F> (<t:1796493600:R>). <https://brackets.example/t/weekly> <@340636398203961346>"
        ]
    );
    assert_eq!(post.users, ["340636398203961346"]);
}

#[test]
fn a_new_attempt_is_not_channel_news() {
    let item = |kind: &str| Item {
        n: 1,
        set: None,
        result: None,
        watch: None,
        alert: None,
        text: "Semifinals: Ann and Bob, your new match is ready.".into(),
        at: None,
        mentions: vec!["340636398203961346".into()],
        starts_at: None,
        link: false,
        kind: kind.into(),
        dm: None,
    };
    let mut post = Post::default();
    post.add(&item("rematch"), None, 0);
    assert!(post.lines.is_empty() && post.users.is_empty());
    post.add(&item("call"), None, 0);
    assert_eq!(post.lines.len(), 1, "an organizer's call is");
}

#[test]
fn a_stream_call_out_pings_its_players_and_links_the_stream_bare() {
    let item = |watch: &str| Item {
        n: 1,
        set: Some("r1-1".into()),
        result: None,
        watch: Some(watch.into()),
        alert: None,
        text: "On stream: Semifinals, Ann vs Bob. Casters: Kai.".into(),
        at: None,
        mentions: vec!["340636398203961346".into()],
        starts_at: None,
        link: false,
        kind: "stream".into(),
        dm: None,
    };
    // Without a board: one line, the stream linked bare for its preview.
    let mut post = Post::default();
    post.add(&item("https://twitch.tv/ember"), None, 0);
    post.add(&item("https://twitch.tv/x> @everyone"), None, 0);
    assert_eq!(
        post.lines,
        [
            "On stream: Semifinals, Ann vs Bob. Casters: Kai. Watch: https://twitch.tv/ember <@340636398203961346>",
            "On stream: Semifinals, Ann vs Bob. Casters: Kai. <@340636398203961346>",
        ]
    );
    // With a board: a card with a Watch button, and the players pinged once.
    let mut post = Post {
        board: true,
        tournament: "cup".into(),
        event: "Cup".into(),
        ..Post::default()
    };
    post.add(
        &item("https://twitch.tv/ember"),
        Some("https://brackets.example/t/cup"),
        0,
    );
    post.add(&item("https://twitch.tv/x> @everyone"), None, 0);
    assert!(post.lines.is_empty());
    assert_eq!(post.users, ["340636398203961346"]);
    assert_eq!(
        post.cards[0].embed["title"],
        "On stream: Semifinals, Ann vs Bob. Casters: Kai."
    );
    assert_eq!(post.cards[0].embed["footer"]["text"], "Cup");
    assert_eq!(
        post.cards[0].links,
        [
            ("Watch".to_owned(), "https://twitch.tv/ember".to_owned()),
            (
                "Bracket".to_owned(),
                "https://brackets.example/t/cup".to_owned()
            ),
        ]
    );
    assert!(post.cards[1].links.is_empty(), "no unsafe stream link");
}

#[test]
fn a_shared_webhook_listed_as_an_events_own_channel_is_posted_to_once() {
    let shared = "https://discord.com/api/webhooks/1561855602722873415/abc";
    assert!(is_shared(
        "https://discord.com/api/webhooks/1561855602722873415/abc",
        Some(shared)
    ));
    assert!(is_shared(
        "https://discordapp.com/api/webhooks/1561855602722873415/other",
        Some(shared)
    ));
    assert!(!is_shared(
        "https://discord.com/api/webhooks/1561855602722873416/abc",
        Some(shared)
    ));
    assert!(!is_shared(
        "https://discord.com/api/webhooks/1561855602722873415/abc",
        None
    ));
}

#[test]
fn only_the_named_players_may_be_pinged() {
    assert_eq!(allowed(&[]), json!({ "parse": [] }));
    assert_eq!(
        allowed(&["340636398203961346".to_owned()]),
        json!({ "parse": [], "users": ["340636398203961346"] })
    );
}
