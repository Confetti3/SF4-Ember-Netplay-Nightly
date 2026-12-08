// Runs the bracket site from the environment (README.md).
import { readFileSync } from "node:fs";

import { BridgeClient } from "../../../sdk/typescript/src/index.ts";
import { Admin } from "./admin.ts";
import { READY_CHECK_MS, readyWatch } from "./both-ready.ts";
import { setEmberScheme, setLinkPage, setWebsite } from "./ember-link.ts";
import { EmberSignIn } from "./ember.ts";
import { seriesClock } from "./league-routes.ts";
import { remind } from "./live.ts";
import { setZip } from "./qa/landing.ts";
import { OAuth } from "./oauth.ts";
import { bracketSite } from "./server.ts";
import { Store } from "./store.ts";

// Settings may also come from a JSON file of the same names; the
// environment wins. Secrets stay in their own files (the `_FILE` names).
if (process.env.BRACKET_SITE_CONFIG) {
  const file = JSON.parse(readFileSync(process.env.BRACKET_SITE_CONFIG, "utf8")) as Record<string, string>;
  for (const [name, value] of Object.entries(file)) process.env[name] ??= String(value);
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** The first line of the file the variable names, so no secret is in the environment. */
function secret(name: string): string {
  const value = readFileSync(env(name), "utf8").split(/\r?\n/)[0]!.trim();
  if (!value) throw new Error(`the file ${name} names is empty`);
  return value;
}

// The scheme of the "open in Ember" links; a test build uses ember-test (README).
if (process.env.EMBER_LINK_SCHEME) setEmberScheme(process.env.EMBER_LINK_SCHEME);
// The origin of the page those links open (EMBER_LINK_PAGE): embernetplay.link unless a test service serves its own.
if (process.env.EMBER_LINK_PAGE) setLinkPage(process.env.EMBER_LINK_PAGE);
if (process.env.EMBER_WEBSITE) setWebsite(process.env.EMBER_WEBSITE); // The website the header and footer link to.
// The test build's download on the tester landing page (/desk/qa): the link is a setting, never in the source.
if (process.env.QA_ZIP_URL) setZip(process.env.QA_ZIP_URL, process.env.QA_ZIP_SHA256 ?? "", process.env.QA_ZIP_SIZE ?? "");
const [host, port] = (process.env.BRACKET_SITE_LISTEN ?? "127.0.0.1:8790").split(/:(?=\d+$)/);
const store = new Store(process.env.BRACKET_SITE_DATABASE ?? "bracket-site.sqlite3");
const origin = process.env.BRACKET_SITE_ORIGIN;
// Sign-in, once the site has its public origin and the Ember bot's Discord application.
const oauth =
  origin && process.env.DISCORD_CLIENT_ID
    ? new OAuth({
        db: store.db,
        origin,
        discord: {
          clientId: env("DISCORD_CLIENT_ID"),
          clientSecret: secret("DISCORD_CLIENT_SECRET_FILE"),
          // Elsewhere only for tests.
          ...(process.env.DISCORD_API_BASE ? { apiBase: process.env.DISCORD_API_BASE } : {}),
          ...(process.env.DISCORD_AUTHORIZE_URL ? { authorizeUrl: process.env.DISCORD_AUTHORIZE_URL } : {}),
        },
        clients: [{ id: env("BRACKET_SITE_BRIDGE_CLIENT_ID"), secret: secret("BRACKET_SITE_BRIDGE_CLIENT_SECRET_FILE"), redirect_uri: env("BRACKET_SITE_BRIDGE_REDIRECT_URI") }],
      })
    : undefined;
const bridge = new BridgeClient({ origin: env("EMBER_BRIDGE_ORIGIN"), credential: secret("EMBER_BRIDGE_CREDENTIAL_FILE") });
// Sign-in from the game, once the site has its public origin and knows its bridge's ID.
const ember = origin && process.env.EMBER_BRIDGE_ID ? new EmberSignIn({ db: store.db, origin, bridgeId: env("EMBER_BRIDGE_ID"), bridge, isAdmin: (discord) => !!admin?.isAdmin(discord) }) : undefined;
// The admins: Discord user IDs, comma separated. None: no admin desk.
const admins = (process.env.BRACKET_SITE_ADMINS ?? "").split(",").map((id) => id.trim()).filter(Boolean);
const admin = admins.length ? new Admin({ db: store.db, store, admins, now: () => new Date().toISOString() }) : undefined;
const server = bracketSite({
  store,
  ...(admin ? { admin } : {}),
  ...(ember ? { ember } : {}),
  ...(oauth ? { oauth, origin } : {}),
  bridgeOrigin: env("EMBER_BRIDGE_ORIGIN"),
  operatorToken: secret("BRACKET_SITE_OPERATOR_TOKEN_FILE"),
  connectorToken: secret("BRACKET_SITE_CONNECTOR_TOKEN_FILE"),
  ...(process.env.BRACKET_SITE_BOT_TOKEN_FILE ? { botToken: secret("BRACKET_SITE_BOT_TOKEN_FILE") } : {}),
  bridge,
  // Staging only: players without an Ember link play as test players (README, "Test players").
  ...(process.env.BRACKET_SITE_TEST_PLAYERS === "1" ? { testPlayers: true } : {}),
  // The Join buttons' match links name the bridge; Watch only once its connection lets link holders watch.
  ...(process.env.EMBER_BRIDGE_ID ? { bridgeId: process.env.EMBER_BRIDGE_ID } : {}),
  ...(process.env.BRACKET_SITE_WATCH_LINKS === "1" ? { watchLinks: true } : {}),
});
if (process.env.BRACKET_SITE_TEST_PLAYERS === "1") console.log("test players are on: unlinked players join brackets and their sets are reported by hand");
// The series clock: each series' next event, and its sign-ups and check-in on time.
setInterval(() => {
  try {
    for (const line of seriesClock(store, new Date())) console.log(`series: ${line}`);
    // Each tournament's reminder before its start, which the notifier posts.
    const at = new Date().toISOString();
    for (const tournament of store.all()) if (remind(tournament, at)) store.save(tournament);
  } catch (error) {
    console.error(`series clock: ${error instanceof Error ? error.message : error}`);
  }
}, 60_000).unref();
// Each open set's match, for the moment both its players are ready (both-ready.ts).
const checkReady = readyWatch(store, bridge, () => new Date().toISOString());
setInterval(() => void checkReady().catch((error: unknown) => console.error(`ready check: ${error instanceof Error ? error.message : error}`)), READY_CHECK_MS).unref();
server.listen(Number(port), host, () => console.log(`ember-bracket-site listening on http://${host}:${port}`));
