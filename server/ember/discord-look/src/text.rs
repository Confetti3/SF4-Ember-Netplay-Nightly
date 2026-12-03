//! The words of every message, by catalog key (`bot.*`), with positional
//! placeholders `{0}`, `{1}` as in the game's catalogs. The keys live in
//! the game's 14 catalogs (`locales/*.po`), after its own, and are read
//! from there at build time.
use std::{collections::HashMap, sync::OnceLock};

/// The catalogs by tag, as `locales/locales.json` names them.
const CATALOGS: &[(&str, &str)] = &[
    ("en", include_str!("../../../../locales/en.po")),
    ("cs", include_str!("../../../../locales/cs.po")),
    ("de", include_str!("../../../../locales/de.po")),
    ("es-419", include_str!("../../../../locales/es-419.po")),
    ("es-ES", include_str!("../../../../locales/es-ES.po")),
    ("fr", include_str!("../../../../locales/fr.po")),
    ("it", include_str!("../../../../locales/it.po")),
    ("ja", include_str!("../../../../locales/ja.po")),
    ("ko", include_str!("../../../../locales/ko.po")),
    ("nl", include_str!("../../../../locales/nl.po")),
    ("pl", include_str!("../../../../locales/pl.po")),
    ("pt-BR", include_str!("../../../../locales/pt-BR.po")),
    ("ru", include_str!("../../../../locales/ru.po")),
    ("zh-Hans", include_str!("../../../../locales/zh-Hans.po")),
];

type Catalog = HashMap<&'static str, String>;

/// The bot's entries of each catalog, parsed once.
fn catalogs() -> &'static Vec<(&'static str, Catalog)> {
    static PARSED: OnceLock<Vec<(&'static str, Catalog)>> = OnceLock::new();
    PARSED.get_or_init(|| {
        CATALOGS
            .iter()
            .map(|(tag, text)| (*tag, parse(text)))
            .collect()
    })
}

/// A catalog's `bot.*` entries: one-line `msgid` and `msgstr`, with `\n`,
/// `\"` and `\\` decoded.
fn parse(text: &'static str) -> Catalog {
    let mut out = Catalog::new();
    let mut key: Option<&'static str> = None;
    for line in text.lines() {
        if let Some(id) = line
            .strip_prefix("msgid \"")
            .and_then(|rest| rest.strip_suffix('"'))
        {
            key = id.starts_with("bot.").then_some(id);
        } else if let (Some(id), Some(value)) = (
            key.take(),
            line.strip_prefix("msgstr \"")
                .and_then(|rest| rest.strip_suffix('"')),
        ) {
            out.insert(id, unescape(value));
        }
    }
    out
}

fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        match (c, c == '\\') {
            (_, true) => match chars.next() {
                Some('n') => out.push('\n'),
                Some(other) => out.push(other),
                None => {}
            },
            (c, false) => out.push(c),
        }
    }
    out
}

/// The catalog tag for a Discord locale (`en-US`, `zh-CN`, `es-ES`...):
/// the same tag, its language, or English.
pub fn catalog_for(locale: &str) -> &'static str {
    let wanted = match locale {
        "zh-CN" | "zh-TW" => "zh-Hans",
        "es-419" | "es-ES" | "pt-BR" => locale,
        other => other.split('-').next().unwrap_or("en"),
    };
    CATALOGS
        .iter()
        .find(|(tag, _)| *tag == wanted)
        .map_or("en", |(tag, _)| tag)
}

/// The text of `key` in `lang` (a catalog tag or a Discord locale), else in
/// English; empty when no catalog has it (a test catches that).
pub fn t(lang: &str, key: &str) -> &'static str {
    let lang = catalog_for(lang);
    let all = catalogs();
    let find = |tag: &str| {
        all.iter()
            .find(|(each, _)| *each == tag)
            .and_then(|(_, catalog)| catalog.get(key))
            .map(String::as_str)
    };
    find(lang).or_else(|| find("en")).unwrap_or("")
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholders_fill_in_order_once() {
        assert_eq!(fill("{1} vs {0}", &["Ann", "{0}"]), "{0} vs Ann");
        assert_eq!(fill("a {x} {9} b", &["z"]), "a {x} {9} b");
    }

    #[test]
    fn every_catalog_has_every_key_with_the_same_placeholders() {
        let all = catalogs();
        let english = &all[0].1;
        assert!(english.len() > 70);
        let marks = |text: &str| {
            let mut found: Vec<String> = (0..10)
                .map(|n| format!("{{{n}}}"))
                .filter(|mark| text.contains(mark.as_str()))
                .collect();
            found.sort();
            found
        };
        for (tag, catalog) in all {
            assert_eq!(catalog.len(), english.len(), "{tag}");
            for (key, text) in english {
                let theirs = catalog
                    .get(key)
                    .unwrap_or_else(|| panic!("{tag} lacks {key}"));
                assert!(!theirs.is_empty(), "{tag} {key}");
                assert_eq!(marks(text), marks(theirs), "{tag} {key}");
            }
        }
    }

    #[test]
    fn every_key_the_code_asks_for_is_in_english() {
        let sources = [
            include_str!("alert.rs"),
            include_str!("board.rs"),
            include_str!("dm.rs"),
            include_str!("result.rs"),
            include_str!("../../notifier/src/alerts.rs"),
            include_str!("../../notifier/src/dm_press.rs"),
            include_str!("../../notifier/src/dms.rs"),
        ]
        .concat();
        let mut asked = 0;
        for piece in sources.split('"').skip(1).step_by(2) {
            if piece.starts_with("bot.") && !piece.contains(' ') {
                asked += 1;
                assert!(!t("en", piece).is_empty(), "{piece}");
            }
        }
        assert!(asked > 70, "{asked}");
    }

    #[test]
    fn a_players_discord_language_picks_the_catalog() {
        assert_eq!(catalog_for("de"), "de");
        assert_eq!(catalog_for("en-GB"), "en");
        assert_eq!(catalog_for("zh-CN"), "zh-Hans");
        assert_eq!(catalog_for("pt-BR"), "pt-BR");
        assert_eq!(catalog_for("sv-SE"), "en");
        assert_eq!(t("ja", "bot.button.hold"), "保留");
        assert_eq!(t("sv-SE", "bot.button.hold"), "Hold");
        assert_eq!(
            t("de", "bot.dm.called.body").lines().count(),
            2,
            "a line break in a catalog is one"
        );
    }
}
