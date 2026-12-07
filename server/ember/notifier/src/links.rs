//! The "open in Ember" links the notifier writes: the match button of a
//! private message, and the page that connects Discord. A normal Ember opens
//! `ember:`; a test build registers `ember-test:` and the notifier is told so
//! by `ember_scheme` in its configuration. The pages (`/m`, `/start` on
//! embernetplay.link) take the scheme as `?scheme=ember-test` and open it. A
//! test service that serves its own copy of those pages names their origin in
//! `ember_link_page`.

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

/// The origin of the pages that open Ember links, unless a service serves its own.
pub(crate) const DEFAULT_PAGE: &str = "https://embernetplay.link";

/// A plain https origin: no `http`, path, query, credentials or trailing slash.
pub(crate) fn check_page(page: &str) -> Result<(), String> {
    let plain = reqwest::Url::parse(page)
        .is_ok_and(|url| url.scheme() == "https" && url.origin().ascii_serialization() == page);
    if plain {
        Ok(())
    } else {
        Err(format!(
            "ember_link_page is an https origin such as \"{DEFAULT_PAGE}\", not {page:?}"
        ))
    }
}

/// What the links are built from: the scheme the pages open and the pages' origin.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Links<'a> {
    pub scheme: &'a str,
    pub page: &'a str,
}

impl Default for Links<'_> {
    fn default() -> Self {
        Self {
            scheme: DEFAULT_SCHEME,
            page: DEFAULT_PAGE,
        }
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

/// A match's play link, as `ember_protocol::play::play_url` writes it, on
/// `links`' page and for its scheme.
pub(crate) fn play_url(links: Links, bridge_id: &str, match_id: &str) -> String {
    let url = ember_protocol::play::play_url(bridge_id, match_id);
    let path = url
        .strip_prefix(DEFAULT_PAGE)
        .expect("the protocol's play page is on the default page");
    with_scheme(&format!("{}{path}", links.page), links.scheme)
}

/// The page that connects a Discord account to an Ember ID on `bridge_id`.
pub(crate) fn start_url(links: Links, bridge_id: &str) -> String {
    with_scheme(&format!("{}/start#{bridge_id}", links.page), links.scheme)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test() -> Links<'static> {
        Links {
            scheme: "ember-test",
            ..Links::default()
        }
    }

    #[test]
    fn links_follow_the_page_setting() {
        let other = Links {
            scheme: "ember",
            page: "https://ember.example.test",
        };
        assert_eq!(
            play_url(other, "brg_1", "emt_1"),
            "https://ember.example.test/m#brg_1/emt_1"
        );
        assert_eq!(
            start_url(other, "brg_1"),
            "https://ember.example.test/start#brg_1"
        );
        let both = Links {
            scheme: "ember-test",
            ..other
        };
        assert_eq!(
            play_url(both, "brg_1", "emt_1"),
            "https://ember.example.test/m?scheme=ember-test#brg_1/emt_1"
        );
    }

    #[test]
    fn only_a_plain_https_origin_is_a_page() {
        for good in [
            DEFAULT_PAGE,
            "https://ember.fraccie.be",
            "https://x.test:8443",
        ] {
            assert!(check_page(good).is_ok(), "{good}");
        }
        for bad in [
            "",
            "http://ember.fraccie.be",
            "https://ember.fraccie.be/",
            "https://ember.fraccie.be/m",
            "https://ember.fraccie.be?a=1",
            "https://ember.fraccie.be#x",
            "https://u:p@ember.fraccie.be",
            "ember.fraccie.be",
        ] {
            assert!(check_page(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn links_are_unchanged_for_ember_and_name_the_scheme_for_a_test_build() {
        assert_eq!(
            play_url(Links::default(), "brg_1", "emt_1"),
            "https://embernetplay.link/m#brg_1/emt_1"
        );
        assert_eq!(
            play_url(test(), "brg_1", "emt_1"),
            "https://embernetplay.link/m?scheme=ember-test#brg_1/emt_1"
        );
        assert_eq!(
            start_url(Links::default(), "brg_1"),
            "https://embernetplay.link/start#brg_1"
        );
        assert_eq!(
            start_url(test(), "brg_1"),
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
