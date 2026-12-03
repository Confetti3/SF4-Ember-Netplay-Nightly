//! One post per finished set: who won, the score, the fighters and where
//! each player goes. It replaces the several posts a set made before
//! (created, every score, completed, where the players go).
use serde_json::{Value, json};

use crate::{
    DONE, escape_markdown, field,
    text::{t, tf},
};

/// USF4's fighter codes and the names players know them by (as the bracket
/// site's `fighters.ts` has them). Several codes do not look like the name:
/// BLR is Vega, VEG is M. Bison.
const FIGHTERS: &[(&str, &str)] = &[
    ("RYU", "Ryu"),
    ("KEN", "Ken"),
    ("CNL", "Chun-Li"),
    ("HND", "E. Honda"),
    ("BLK", "Blanka"),
    ("ZGF", "Zangief"),
    ("GUL", "Guile"),
    ("DSM", "Dhalsim"),
    ("BSN", "Balrog"),
    ("BLR", "Vega"),
    ("SGT", "Sagat"),
    ("VEG", "M. Bison"),
    ("AGL", "C. Viper"),
    ("CHB", "Rufus"),
    ("RIC", "El Fuerte"),
    ("JHA", "Abel"),
    ("BOS", "Seth"),
    ("GKI", "Akuma"),
    ("GKN", "Gouken"),
    ("HWK", "T. Hawk"),
    ("CMY", "Cammy"),
    ("FLN", "Fei Long"),
    ("DJY", "Dee Jay"),
    ("SKR", "Sakura"),
    ("ROS", "Rose"),
    ("GEN", "Gen"),
    ("DAN", "Dan"),
    ("GUY", "Guy"),
    ("CDY", "Cody"),
    ("IBK", "Ibuki"),
    ("MKT", "Makoto"),
    ("DDL", "Dudley"),
    ("ADN", "Adon"),
    ("HKN", "Hakan"),
    ("JRI", "Juri"),
    ("YUN", "Yun"),
    ("YAN", "Yang"),
    ("RYX", "Evil Ryu"),
    ("GKX", "Oni"),
    ("RLN", "Rolento"),
    ("ELN", "Elena"),
    ("PSN", "Poison"),
    ("HUG", "Hugo"),
    ("DCP", "Decapre"),
];

/// A fighter's name from its code; an unknown code as it is.
pub fn fighter(code: &str) -> &str {
    FIGHTERS
        .iter()
        .find(|(each, _)| *each == code)
        .map_or(code, |(_, name)| name)
}

/// A finished set.
#[derive(Clone, Debug, Default)]
pub struct SetResult {
    pub lang: String,
    pub event: String,
    pub round: String,
    /// In the set's own order.
    pub players: [String; 2],
    pub winner: usize,
    /// Games won; none when given away unplayed.
    pub scores: Option<[u32; 2]>,
    /// `no_show`, `dq` or `withdrew` when given away.
    pub forfeit: Option<String>,
    /// Each game's winner, by slot.
    pub games: Vec<usize>,
    /// Each game's fighter codes, by slot.
    pub characters: Vec<[String; 2]>,
    /// The round each player plays next, by slot.
    pub next: [Option<String>; 2],
    /// The tournament's page.
    pub page: Option<String>,
    /// A correction by an organizer.
    pub corrected: bool,
}

/// The set as one embed; several fit in one message.
pub fn result_embed(set: &SetResult) -> Value {
    let lang = set.lang.as_str();
    let (w, l) = (set.winner.min(1), 1 - set.winner.min(1));
    let name = |slot: usize| escape_markdown(&set.players[slot]);
    let title_key = if set.corrected {
        "discord.result.corrected"
    } else {
        "discord.result.title"
    };
    let description = match (&set.scores, set.forfeit.as_deref()) {
        (_, Some(why)) => {
            let key = match why {
                "dq" => "discord.result.dq",
                "withdrew" => "discord.result.withdrew",
                "conceded" => "discord.result.conceded",
                _ => "discord.result.no_show",
            };
            tf(lang, key, &[&format!("**{}**", name(w)), &name(l)])
        }
        (Some(scores), None) => {
            format!("**{}** {} – {} {}", name(w), scores[w], scores[l], name(l))
        }
        (None, None) => format!("**{}**", name(w)),
    };
    let mut fields = Vec::new();
    if !set.characters.is_empty() {
        let mains = |slot: usize| {
            let mut seen: Vec<&str> = Vec::new();
            for game in &set.characters {
                let name = fighter(&game[slot]);
                if !seen.contains(&name) {
                    seen.push(name);
                }
            }
            seen.join(", ")
        };
        fields.push(field(
            t(lang, "discord.field.characters"),
            &tf(lang, "discord.versus", &[&mains(w), &mains(l)]),
            true,
        ));
    }
    if !set.games.is_empty() {
        let games: Vec<String> = set.games.iter().map(|slot| name((*slot).min(1))).collect();
        fields.push(field(
            t(lang, "discord.field.games"),
            &games.join(", "),
            true,
        ));
    }
    let mut next = Vec::new();
    if let Some(round) = &set.next[w] {
        next.push(tf(
            lang,
            "discord.result.next",
            &[&name(w), &escape_markdown(round)],
        ));
    }
    match &set.next[l] {
        Some(round) => next.push(tf(
            lang,
            "discord.result.next",
            &[&name(l), &escape_markdown(round)],
        )),
        None if !set.corrected => next.push(tf(lang, "discord.result.out", &[&name(l)])),
        None => {}
    }
    if !next.is_empty() {
        fields.push(field(
            t(lang, "discord.field.next"),
            &next.join("\n"),
            false,
        ));
    }
    let mut embed = json!({
        "title": tf(lang, title_key, &[&escape_markdown(&set.round), &name(w)]),
        "description": description,
        "color": DONE,
        "fields": fields,
        "footer": { "text": set.event },
    });
    if let Some(page) = &set.page {
        embed["url"] = json!(page);
    }
    embed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set() -> SetResult {
        SetResult {
            lang: "en".into(),
            event: "Friday Cup".into(),
            round: "Winners semifinal".into(),
            players: ["Rook_1".into(), "Kaito".into()],
            winner: 1,
            scores: Some([1, 2]),
            forfeit: None,
            games: vec![1, 0, 1],
            characters: vec![
                ["CMY".into(), "RYU".into()],
                ["CMY".into(), "RYU".into()],
                ["BLR".into(), "RYU".into()],
            ],
            next: [Some("Losers round 3".into()), Some("Winners final".into())],
            page: Some("https://brackets.example/t/cup".into()),
            corrected: false,
        }
    }

    #[test]
    fn the_winner_is_said_in_words_and_bold_first() {
        let embed = result_embed(&set());
        assert_eq!(embed["title"], "Winners semifinal · Kaito wins");
        assert_eq!(embed["description"], "**Kaito** 2 – 1 Rook\\_1");
        assert_eq!(embed["color"], DONE);
        assert_eq!(embed["url"], "https://brackets.example/t/cup");
        let fields = embed["fields"].as_array().unwrap();
        assert_eq!(fields[0]["value"], "Ryu vs Cammy, Vega");
        assert_eq!(fields[1]["value"], "Kaito, Rook\\_1, Kaito");
        assert_eq!(
            fields[2]["value"],
            "Kaito plays Winners final next\nRook\\_1 plays Losers round 3 next"
        );
    }

    #[test]
    fn a_player_with_no_next_set_is_out_and_unknown_parts_are_left_out() {
        let mut out = set();
        out.next = [None, None];
        out.games.clear();
        out.characters.clear();
        let embed = result_embed(&out);
        let fields = embed["fields"].as_array().unwrap();
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0]["value"], "Rook\\_1 is out");
    }

    #[test]
    fn a_set_given_away_says_why() {
        let mut gone = set();
        gone.scores = None;
        gone.forfeit = Some("no_show".into());
        assert_eq!(
            result_embed(&gone)["description"],
            "**Kaito** goes on: Rook\\_1 did not show."
        );
    }

    #[test]
    fn a_set_its_player_forfeited_says_so() {
        let mut gone = set();
        gone.scores = None;
        gone.forfeit = Some("conceded".into());
        assert_eq!(
            result_embed(&gone)["description"],
            "**Kaito** goes on: Rook\\_1 forfeited the set."
        );
    }

    #[test]
    fn every_fighter_code_has_a_name() {
        assert_eq!(FIGHTERS.len(), 44);
        assert_eq!(fighter("VEG"), "M. Bison");
        assert_eq!(fighter("XYZ"), "XYZ");
    }
}
