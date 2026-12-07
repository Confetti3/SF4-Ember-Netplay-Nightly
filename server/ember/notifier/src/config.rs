//! The notifier's configuration file.
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

use ember_protocol::{json, rooms::RoomCreator};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub(crate) const MAX_BODY: usize = 64 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub listen: String,
    /// The bridge origin whose events are accepted (`source`).
    pub bridge_origin: String,
    /// Subscription secrets (`whsec_...`); several during a rotation. A value
    /// `env:NAME` reads the environment variable `NAME`.
    pub secrets: Vec<String>,
    pub database: PathBuf,
    #[serde(default)]
    pub discord: Option<Discord>,
    #[serde(default)]
    pub twitch: Option<Twitch>,
    /// The bridge connection the room commands act through.
    #[serde(default)]
    pub bot: Option<Bot>,
    /// Display names for Ember IDs; others show their short fingerprint.
    #[serde(default)]
    pub names: BTreeMap<String, String>,
    /// The bracket site the `/tournament` command signs players up on.
    #[serde(default)]
    pub brackets: Option<Brackets>,
    /// The link scheme of the "open in Ember" links the notifier writes:
    /// `ember` (the default), or `ember-test` for a test build, which
    /// registers its own scheme so it never takes `ember:` from a normal
    /// Ember. See `links.rs`.
    #[serde(default)]
    pub ember_scheme: Option<String>,
    /// The origin of the pages those links open (`/m`, `/start`): a plain
    /// https origin, `https://embernetplay.link` when absent. A test service
    /// that serves its own copy of the pages names it.
    #[serde(default)]
    pub ember_link_page: Option<String>,
}

/// The bracket site (docs/design/BRACKET_SITE.md) and its bot token, which
/// lets the notifier act for the Discord user who pressed a button.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Brackets {
    /// Its base URL, such as `https://brackets.ember.fraccie.be`.
    pub base: String,
    /// The site's bot token, or `env:NAME`.
    pub token: String,
    /// Post each live tournament's news (the site's feed) to the Discord
    /// channel webhook, at most one message every `feed_secs`.
    #[serde(default)]
    pub feed: bool,
    #[serde(default = "default_feed_secs")]
    pub feed_secs: u64,
    /// Where a tournament's own Discord channel (its organizers' webhook,
    /// which the site lists to the bot) is posted: the webhook's ID and token
    /// under this base. Discord's own, but for tests.
    #[serde(default = "default_webhooks")]
    pub webhooks: String,
    /// Discord roles for awards in one server; none unless set.
    #[serde(default)]
    pub roles: Option<Roles>,
    /// Send each player of a set the site calls with its Ember match a
    /// private message with the match link (`dms.rs`). Needs
    /// `discord.interactions.bot_token` and `bridge_id`.
    #[serde(default)]
    pub dms: bool,
    /// The bridge the site's matches are on (`brg_…`), for their play links.
    #[serde(default)]
    pub bridge_id: Option<String>,
    /// Keep one board message per tournament in each channel its news goes
    /// to, edited in place (`board.rs`); the news then leaves out results,
    /// upsets and streaks, which the board shows.
    #[serde(default)]
    pub board: bool,
    /// The public replay archive's page (`https://replays.…/`): a finished
    /// set's result post, board line and player messages get a Replay link
    /// to it once the site has the set's replays (`replays.rs`).
    #[serde(default)]
    pub replays: Option<String>,
    /// A page that shows how to link an Ember ID to Discord: the Sign up
    /// button's private answer to a player without one links it.
    #[serde(default)]
    pub link_help: Option<String>,
}

/// Award roles in a server whose admins asked for them. The bot needs
/// Manage Roles there and `discord.interactions.bot_token`; it creates one
/// role per award kind, gives it to each award's player, and never touches
/// a role it did not create.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Roles {
    pub guild_id: String,
    /// The awards that get a role, by kind (`champion`, `season_champion`).
    #[serde(default = "default_role_kinds")]
    pub kinds: Vec<String>,
    /// Put before each award's title in its role's name.
    #[serde(default = "default_role_prefix")]
    pub prefix: String,
}

fn default_role_kinds() -> Vec<String> {
    ["champion", "runner_up", "top_3", "season_champion"]
        .map(str::to_owned)
        .into()
}

fn default_role_prefix() -> String {
    "Ember".into()
}

fn default_webhooks() -> String {
    "https://discord.com/api/webhooks".into()
}

fn default_feed_secs() -> u64 {
    60
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Discord {
    /// The channel webhook URL, or `env:NAME`. Without one nothing is posted
    /// to a channel; the `/room` command can still be served.
    #[serde(default)]
    pub webhook_url: Option<String>,
    #[serde(default = "default_username")]
    pub username: String,
    /// The `/room` slash command, answered over Discord's HTTP interactions.
    #[serde(default)]
    pub interactions: Option<Interactions>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Interactions {
    pub application_id: String,
    /// The application's public key, as 64 hex characters.
    pub public_key: String,
    #[serde(default = "default_discord_api")]
    pub api_base: String,
    /// A bot token, or `env:NAME`. Only `discord-register` uses it.
    #[serde(default)]
    pub bot_token: Option<String>,
    /// Register the command for one server instead of every server.
    #[serde(default)]
    pub guild_id: Option<String>,
}

fn default_discord_api() -> String {
    "https://discord.com/api/v10".into()
}

fn default_username() -> String {
    "Ember".into()
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Twitch {
    #[serde(default = "default_twitch_api")]
    pub api_base: String,
    pub client_id: String,
    /// A user access token with `user:write:chat`, or `env:NAME`.
    pub token: String,
    pub broadcaster_id: String,
    pub sender_id: String,
    /// The streamer's linked player. With it, `!room` from the broadcaster or
    /// a moderator opens a room for them.
    #[serde(default)]
    pub room_creator: Option<RoomCreator>,
    #[serde(default = "default_eventsub_url")]
    pub eventsub_url: String,
}

fn default_twitch_api() -> String {
    "https://api.twitch.tv".into()
}

fn default_eventsub_url() -> String {
    "wss://eventsub.wss.twitch.tv/ws".into()
}

/// The provider credential of a bridge connection with `rooms` (and
/// `discord_lookup` for the Discord command).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bot {
    pub bridge_api: String,
    /// The provider credential, or `env:NAME`.
    pub credential: String,
    /// The build rooms are created for.
    pub build_id: String,
    #[serde(default = "default_capacity")]
    pub capacity: u8,
    /// The name of a room when the command gives none.
    #[serde(default)]
    pub room_name: Option<String>,
}

fn default_capacity() -> u8 {
    8
}

/// Resolves `env:NAME` to the variable's value.
pub(crate) fn resolve(value: &str) -> Result<Zeroizing<String>, String> {
    match value.strip_prefix("env:") {
        Some(name) => std::env::var(name)
            .map(Zeroizing::new)
            .map_err(|_| format!("environment variable {name} is not set")),
        None => Ok(Zeroizing::new(value.to_owned())),
    }
}

impl Config {
    /// The scheme and page of the notifier's "open in Ember" links.
    pub(crate) fn links(&self) -> crate::links::Links<'_> {
        crate::links::Links {
            scheme: self
                .ember_scheme
                .as_deref()
                .unwrap_or(crate::links::DEFAULT_SCHEME),
            page: self
                .ember_link_page
                .as_deref()
                .unwrap_or(crate::links::DEFAULT_PAGE),
        }
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let bytes = std::fs::read(path)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
        let mut config: Self = json::parse_as(&bytes, MAX_BODY)
            .map_err(|error| format!("invalid configuration: {error}"))?;
        if let Some(scheme) = &config.ember_scheme {
            crate::links::check_scheme(scheme)?;
        }
        if let Some(page) = &config.ember_link_page {
            crate::links::check_page(page)?;
        }
        if config.database.is_relative() {
            config.database = path
                .parent()
                .unwrap_or(Path::new("."))
                .join(&config.database);
        }
        Ok(config)
    }
}
