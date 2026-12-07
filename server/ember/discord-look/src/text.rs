//! The words of every Discord message the notifier and the bridge desk
//! send, in one place: English for now, by key, with positional
//! placeholders `{0}`, `{1}` as in the game's catalogs, so translating them
//! later is moving this table into `locales/*.po` and reading it from there.
//! The game's catalogs already use `discord.*` for its own Discord settings,
//! so these keys would need their own prefix there.

/// The text of `key` in `lang`, or the key itself when no catalog has it
/// (a test catches that).
pub fn t(_lang: &str, key: &str) -> &'static str {
    EN.iter()
        .find(|(each, _)| *each == key)
        .map_or("", |(_, text)| text)
}

/// `key` with its placeholders filled in order.
pub fn tf(lang: &str, key: &str, args: &[&str]) -> String {
    fill(t(lang, key), args)
}

/// Fills `{0}`, `{1}`, ... in one pass, so an argument holding `{1}` stays
/// as it is.
pub fn fill(text: &str, args: &[&str]) -> String {
    let mut out = String::with_capacity(text.len() + 32);
    let mut rest = text;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        match after.find('}').and_then(|close| {
            after[..close]
                .parse::<usize>()
                .ok()
                .and_then(|n| args.get(n))
                .map(|arg| (close, arg))
        }) {
            Some((close, arg)) => {
                out.push_str(arg);
                rest = &after[close + 1..];
            }
            None => {
                out.push('{');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

pub(crate) const EN: &[(&str, &str)] = &[
    ("discord.button.join", "Join in Ember"),
    ("discord.button.ready", "I'm ready"),
    ("discord.button.ready_done", "Ready"),
    ("discord.button.problem", "Problem"),
    ("discord.button.bracket", "Bracket"),
    ("discord.button.replay", "Replay"),
    ("discord.button.replay_of", "Replay: {0}"),
    ("discord.button.watch", "Watch"),
    ("discord.board.replay", "Replay"),
    ("discord.news.starts", "Starts {0} ({1})"),
    ("discord.button.sign_up", "Sign up"),
    ("discord.button.leave", "Leave"),
    ("discord.button.check_in", "Check in"),
    ("discord.button.event_page", "Event page"),
    ("discord.button.how_to_link", "How to link"),
    ("discord.panel.sign_up_author", "Sign up"),
    ("discord.panel.check_in_author", "Check-in"),
    ("discord.panel.sign_ups_open", "{0} · Sign-ups open"),
    ("discord.panel.sign_ups_closed", "{0} · Sign-ups closed"),
    ("discord.panel.players", "Players"),
    (
        "discord.panel.players_of",
        "**{0}** of {1} · {2} places left",
    ),
    ("discord.panel.players_full", "**{0}** of {1} · full"),
    ("discord.panel.closes", "Closes"),
    ("discord.panel.closes_check_in", "When check-in opens"),
    ("discord.panel.closes_at", "At the start, {0} ({1})"),
    ("discord.panel.closes_start", "At the start"),
    ("discord.panel.signed_up", "Signed up"),
    ("discord.panel.check_in_open", "{0} · Check in now"),
    ("discord.panel.check_in_closed", "{0} · Check-in closed"),
    (
        "discord.panel.check_in_closes",
        "Check-in closes at the start, {0} ({1}). Players who have not checked in are dropped.",
    ),
    (
        "discord.panel.check_in_closes_start",
        "Check-in closes at the start. Players who have not checked in are dropped.",
    ),
    ("discord.panel.checked_in", "Checked in"),
    ("discord.panel.checked_in_of", "**{0}** of {1}"),
    ("discord.panel.missing", "Still missing · {0}"),
    ("discord.panel.dropped", "Dropped · {0}"),
    ("discord.panel.check_in_line", "Check-in is open."),
    ("discord.panel.check_in_closed_line", "Check-in is closed."),
    (
        "discord.panel.signed_up_reply",
        "You are signed up for **{0}**.",
    ),
    ("discord.panel.left_reply", "You left **{0}**."),
    (
        "discord.panel.checked_in_reply",
        "You are checked in for **{0}**.",
    ),
    (
        "discord.panel.link_first",
        "Link your Ember ID first: sign-up needs it, so your matches open in Ember. In Ember: Online play, Tournaments, Setup, Discord. Then press Sign up again.",
    ),
    ("discord.field.opponent", "Opponent"),
    ("discord.field.format", "Format"),
    ("discord.field.event", "Event"),
    ("discord.field.result", "Result"),
    ("discord.field.next", "Next"),
    ("discord.first_to", "First to {0}"),
    ("discord.dm.called.line", "You're up: {0} vs {1} in {2}."),
    ("discord.dm.called.author", "Your set is called"),
    ("discord.dm.called.title", "{0}: {1} vs {2}"),
    (
        "discord.dm.called.body",
        "Press **{0}** to open the match. Ember must be running.\nNo button? In Ember: Tournaments, My matches, Play.",
    ),
    (
        "discord.dm.new_link.line",
        "New match link: {0} vs {1} in {2}.",
    ),
    (
        "discord.dm.new_link.body",
        "Your set has a new match. Press **{0}** to open it; the old link no longer works.",
    ),
    (
        "discord.dm.ready.body",
        "You are ready. The organizers can see it.\nPress **{0}** once your opponent is there.",
    ),
    ("discord.dm.done.author", "Set done"),
    ("discord.dm.done.line", "Done: {0} vs {1}."),
    ("discord.dm.done.won", "Done: you won {0} against {1}."),
    ("discord.dm.done.lost", "Done: {1} won {0}."),
    ("discord.dm.done.title", "{0}: set over"),
    (
        "discord.dm.done.body",
        "This set is over. The bracket has the result.",
    ),
    ("discord.dm.problem.title", "What is wrong?"),
    ("discord.dm.problem.label", "Tell the organizers"),
    (
        "discord.dm.problem.placeholder",
        "Opponent not here, cannot connect, wrong result...",
    ),
    ("discord.dm.problem.sent", "Sent to the organizers."),
    ("discord.dm.failed", "That did not work: {0}."),
    ("discord.busy", "Ember is busy. Try again in a moment."),
    ("discord.board.author", "Ember tournament"),
    ("discord.board.state.planned", "Announced"),
    ("discord.board.state.sign_ups", "Sign-ups open"),
    ("discord.board.state.check_in", "Check-in open"),
    ("discord.board.state.live", "Live"),
    ("discord.board.state.finished", "Finished"),
    ("discord.board.state.cancelled", "Cancelled"),
    ("discord.format.single", "Single elimination"),
    ("discord.format.double", "Double elimination"),
    ("discord.format.swiss", "Swiss"),
    ("discord.format.round_robin", "Round robin"),
    ("discord.board.players", "{0} players"),
    ("discord.board.starts", "Starts {0} ({1})"),
    ("discord.board.updated", "Updated {0}"),
    ("discord.board.on_stream", "On stream"),
    ("discord.board.playing", "Playing now"),
    ("discord.board.next", "Up next"),
    ("discord.board.results", "Latest results"),
    ("discord.board.review", "needs an organizer"),
    ("discord.board.more", "and {0} more"),
    ("discord.place.1", "1st"),
    ("discord.place.2", "2nd"),
    ("discord.place.3", "3rd"),
    ("discord.result.title", "{0} · {1} wins"),
    ("discord.result.corrected", "{0} · corrected: {1} wins"),
    ("discord.result.no_show", "{0} goes on: {1} did not show."),
    ("discord.result.dq", "{0} goes on: {1} is disqualified."),
    ("discord.result.withdrew", "{0} goes on: {1} withdrew."),
    (
        "discord.result.conceded",
        "{0} goes on: {1} forfeited the set.",
    ),
    ("discord.result.next", "{0} plays {1} next"),
    ("discord.result.out", "{0} is out"),
    ("discord.field.characters", "Characters"),
    ("discord.field.games", "Games"),
    ("discord.versus", "{0} vs {1}"),
    ("discord.alert.author", "Needs an organizer"),
    ("discord.alert.line", "Problem in {0}: {1} vs {2}."),
    ("discord.alert.title", "{0}: {1} vs {2}"),
    ("discord.alert.from", "Reported by"),
    ("discord.alert.said", "What they wrote"),
    ("discord.alert.handled_line", "Handled: {0}, {1} vs {2}."),
    ("discord.alert.handled", "{0} {1}."),
    ("discord.alert.did.call", "called the players again"),
    ("discord.alert.did.hold", "held the set"),
    ("discord.alert.did.done", "marked it handled"),
    ("discord.alert.already", "Already handled by {0}."),
    (
        "discord.alert.not_yours",
        "Only this event's organizers can do that.",
    ),
    ("discord.button.call", "Call again"),
    ("discord.button.hold", "Hold"),
    ("discord.button.handled", "Handled"),
    ("discord.button.desk", "Open desk"),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholders_fill_in_order_once() {
        assert_eq!(fill("{1} vs {0}", &["Ann", "{0}"]), "{0} vs Ann");
        assert_eq!(fill("a {x} {9} b", &["z"]), "a {x} {9} b");
    }

    #[test]
    fn every_key_the_code_asks_for_has_its_text() {
        let sources = [
            include_str!("alert.rs"),
            include_str!("board.rs"),
            include_str!("dm.rs"),
            include_str!("news.rs"),
            include_str!("panel.rs"),
            include_str!("../../notifier/src/panels.rs"),
            include_str!("../../notifier/src/tournament.rs"),
            include_str!("../../notifier/src/feed.rs"),
            include_str!("../../notifier/src/replays.rs"),
            include_str!("result.rs"),
            include_str!("../../notifier/src/alerts.rs"),
            include_str!("../../notifier/src/dm_press.rs"),
            include_str!("../../notifier/src/dms.rs"),
        ]
        .concat();
        let mut asked = 0;
        for piece in sources.split('"').skip(1).step_by(2) {
            if piece.starts_with("discord.") && !piece.contains([' ', '/']) {
                asked += 1;
                assert!(!t("en", piece).is_empty(), "{piece}");
            }
        }
        assert!(asked > 70, "{asked}");
    }

    #[test]
    fn every_key_is_unique() {
        for (n, (key, _)) in EN.iter().enumerate() {
            assert!(key.starts_with("discord."), "{key}");
            assert!(EN[n + 1..].iter().all(|(other, _)| other != key), "{key}");
        }
    }

    #[test]
    fn the_link_first_reply_gives_the_games_real_menu_path() {
        let text = t("en", "discord.panel.link_first");
        assert!(
            text.contains("Online play, Tournaments, Setup, Discord"),
            "{text}"
        );
        assert!(!text.contains("Ember ID, Discord"), "{text}");
    }
}
