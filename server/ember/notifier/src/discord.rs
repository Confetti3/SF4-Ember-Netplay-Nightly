//! Posting an announcement to a Discord channel webhook.
use ember_protocol::event::Event;
use serde_json::json;

use crate::{
    Notifier,
    config::resolve,
    format::{Message, escape_markdown},
    sent::{Reset, Sent, classify},
};

impl Notifier {
    pub(crate) async fn discord(&self, message: &Message, event: &Event) -> Sent {
        let (Some(config), Some(url)) = (&self.0.config.discord, &self.0.discord_url) else {
            return Sent::Done;
        };
        let body = json!({
            "username": config.username,
            // Event text never pings anyone.
            "allowed_mentions": { "parse": [] },
            "embeds": [{
                "title": escape_markdown(&message.title),
                "description": escape_markdown(&message.text),
                "color": message.color,
                "timestamp": event.time,
            }],
        });
        let separator = if url.contains('?') { '&' } else { '?' };
        let request = self
            .0
            .http
            .post(format!("{}{separator}wait=true", url.as_str()))
            .header("content-type", "application/json")
            .body(serde_json::to_vec(&body).unwrap_or_default());
        classify(
            request.send().await,
            Reset::After("x-ratelimit-reset-after"),
            self.0.clock.now(),
        )
        .await
    }
}

impl Notifier {
    /// A request to Discord's API as the bot (`discord.interactions`).
    pub(crate) fn bot_request(
        &self,
        method: reqwest::Method,
        path: &str,
    ) -> Result<reqwest::RequestBuilder, String> {
        let interactions = self
            .0
            .config
            .discord
            .as_ref()
            .and_then(|discord| discord.interactions.as_ref())
            .ok_or("discord.interactions is not configured")?;
        let token = resolve(
            interactions
                .bot_token
                .as_deref()
                .ok_or("discord.interactions.bot_token is not configured")?,
        )?;
        Ok(self
            .0
            .http
            .request(
                method,
                format!("{}{path}", interactions.api_base.trim_end_matches('/')),
            )
            .header("authorization", format!("Bot {}", token.as_str())))
    }
}
