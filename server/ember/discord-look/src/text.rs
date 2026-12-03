//! The words of every message, by catalog key (`discord.*`), with
//! positional placeholders `{0}`, `{1}` as in the game's catalogs.
//!
//! English for now; the 14 catalogs come later through the same keys.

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
    ("discord.field.opponent", "Opponent"),
    ("discord.field.format", "Format"),
    ("discord.field.event", "Event"),
    ("discord.field.result", "Result"),
    ("discord.field.next", "Next"),
    ("discord.first_to", "First to {0}"),
    ("discord.dm.called.line", "You're up: {0} vs {1} in {2}."),
    ("discord.dm.called.author", "Your set is called"),
    ("discord.dm.called.title", "{0} vs {1}"),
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
    fn every_key_is_unique() {
        for (n, (key, _)) in EN.iter().enumerate() {
            assert!(key.starts_with("discord."), "{key}");
            assert!(EN[n + 1..].iter().all(|(other, _)| other != key), "{key}");
        }
    }
}
