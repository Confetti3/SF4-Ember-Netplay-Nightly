// The link scheme of every "open in Ember" link the site emits. Ember's own
// is `ember:`; a test build registers `ember-test:` so it never takes the
// scheme from a player's normal Ember. The setting is read once in main.ts
// (`EMBER_LINK_SCHEME`); nothing else names a scheme.

/** The scheme of a normal Ember. */
export const DEFAULT_SCHEME = "ember";
const ALLOWED = /^ember(-test)?$/;
let scheme = DEFAULT_SCHEME;

/** Sets the scheme links carry; throws on anything but `ember` or `ember-test`, the only two the link page and the launcher know. */
export function setEmberScheme(value: string): void {
  if (!ALLOWED.test(value)) throw new Error(`EMBER_LINK_SCHEME is ember or ember-test, not ${JSON.stringify(value)}`);
  scheme = value;
}

export const emberScheme = () => scheme;

/** `ember_protocol::play::PLAY_PAGE`, and the /m page's `?scheme=` for a test build (that page opens the scheme it is given). */
export function matchPage(): string {
  return scheme === DEFAULT_SCHEME ? "https://embernetplay.link/m#" : `https://embernetplay.link/m?scheme=${scheme}#`;
}

/** A link the game opens itself, such as `ember://replay?...`. */
export const gameUrl = (rest: string) => `${scheme}://${rest}`;
