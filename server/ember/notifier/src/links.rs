//! The "open in Ember" links the notifier writes: the match button of a
//! private message, and the page that connects Discord. A normal Ember opens
//! `ember:`; a test build registers `ember-test:` and the notifier is told so
//! by `ember_scheme` in its configuration. The pages (`/m`, `/start` on
//! embernetplay.link) take the scheme as `?scheme=ember-test` and open it.

pub(crate) const DEFAULT_SCHEME: &str = "ember";

/// The scheme of a test build, the only one besides `ember` the link page
/// and the launcher know.
pub(crate) const TEST_SCHEME: &str = "ember-test";

/// `ember` or `ember-test`.
pub(crate) fn check_scheme(scheme: &str) -> Result<(), String> {
    if scheme == DEFAULT_SCHEME || scheme == TEST_SCHEME {
        Ok(())
    } else {
        Err(format!(
            "ember_scheme is \"ember\" or \"ember-test\", not {scheme:?}"
        ))
    }
}

/// A page's link with the scheme the page should open: unchanged for `ember`.
fn with_scheme(page: &str, scheme: &str) -> String {
    if scheme == DEFAULT_SCHEME {
        return page.to_owned();
    }
    match page.split_once('#') {
        Some((path, fragment)) => format!("{path}?scheme={scheme}#{fragment}"),
        None => format!("{page}?scheme={scheme}"),
    }
}

/// A match's play link, as `ember_protocol::play::play_url`, for `scheme`.
pub(crate) fn play_url(scheme: &str, bridge_id: &str, match_id: &str) -> String {
    with_scheme(&ember_protocol::play::play_url(bridge_id, match_id), scheme)
}

/// The page that connects a Discord account to an Ember ID on `bridge_id`.
pub(crate) fn start_url(scheme: &str, bridge_id: &str) -> String {
    with_scheme(
        &format!("https://embernetplay.link/start#{bridge_id}"),
        scheme,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_unchanged_for_ember_and_name_the_scheme_for_a_test_build() {
        assert_eq!(
            play_url("ember", "brg_1", "emt_1"),
            "https://embernetplay.link/m#brg_1/emt_1"
        );
        assert_eq!(
            play_url("ember-test", "brg_1", "emt_1"),
            "https://embernetplay.link/m?scheme=ember-test#brg_1/emt_1"
        );
        assert_eq!(
            start_url("ember", "brg_1"),
            "https://embernetplay.link/start#brg_1"
        );
        assert_eq!(
            start_url("ember-test", "brg_1"),
            "https://embernetplay.link/start?scheme=ember-test#brg_1"
        );
    }

    #[test]
    fn only_ember_or_ember_test_is_a_scheme() {
        assert!(check_scheme("ember").is_ok());
        assert!(check_scheme("ember-test").is_ok());
        for bad in [
            "",
            "javascript",
            "ember-",
            "Ember",
            "ember:",
            "ember-x y",
            "ember-qa",
        ] {
            assert!(check_scheme(bad).is_err(), "{bad}");
        }
    }
}
