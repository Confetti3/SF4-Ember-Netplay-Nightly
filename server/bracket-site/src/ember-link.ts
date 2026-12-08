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

/** The origin of the page that opens Ember links (/m, /start, ...): embernetplay.link, or a test service's own. */
export const DEFAULT_LINK_PAGE = "https://embernetplay.link";
let linkPage = DEFAULT_LINK_PAGE;

/** `value` when it is a plain https origin (no path, query, credentials or trailing slash); throws naming the `setting` otherwise. */
function httpsOrigin(setting: string, value: string): string {
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {
    /* refused below */
  }
  if (!url || url.protocol !== "https:" || url.origin !== value) throw new Error(`${setting} is an https origin such as ${DEFAULT_LINK_PAGE}, not ${JSON.stringify(value)}`);
  return value;
}

/** Sets the link page's origin; throws on anything but a plain https origin. */
export function setLinkPage(value: string): void {
  linkPage = httpsOrigin("EMBER_LINK_PAGE", value);
}

export const emberLinkPage = () => linkPage;

/** The website the header and the footer link back to (`EMBER_WEBSITE`): embernetplay.link, or a test service's own copy. */
export const DEFAULT_WEBSITE = "https://embernetplay.link";
let website = DEFAULT_WEBSITE;

/** Sets the website's origin; throws on anything but a plain https origin. */
export function setWebsite(value: string): void {
  website = httpsOrigin("EMBER_WEBSITE", value);
}

export const emberWebsite = () => website;

/** `ember_protocol::play::PLAY_PAGE`, and the /m page's `?scheme=` for a test build (that page opens the scheme it is given). */
export function matchPage(): string {
  return scheme === DEFAULT_SCHEME ? `${linkPage}/m#` : `${linkPage}/m?scheme=${scheme}#`;
}

/** A link the game opens itself, such as `ember://replay?...`. */
export const gameUrl = (rest: string) => `${scheme}://${rest}`;
