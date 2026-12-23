# ember-bracket-site

A small bracket site of Ember's own, for events that need no Challonge or
start.gg: single or double elimination (losers rounds numbered -1, -2, ...; grand final and its reset after the winners final), first to N, players known by their Ember IDs.
The bracket connector (`server/ember/brackets`) plays it like any organizer's
own service, through its `http` adapter (ADAPTERS.md, "The `http` adapter").

A player is their Discord account. The site asks the bridge, with the Ember
API SDK (`sdk/typescript`, `lookupPlayers`), which Ember ID each one has
connected. A player may sign up before connecting Discord in Ember: the entry
waits for the link, is looked up again at the start, and is dropped from the
bracket if still not linked. The design is docs/design/BRACKET_SITE.md.

## Running it

Node 22.18 or later with TypeScript support (`node -p process.features.typescript`
is not `false`). No packages to install: it uses `node:http`, `node:sqlite` and
the SDK's sources.

```sh
BRACKET_SITE_LISTEN=127.0.0.1:8790 \
BRACKET_SITE_DATABASE=/var/lib/ember-bracket-site/site.sqlite3 \
BRACKET_SITE_OPERATOR_TOKEN_FILE=/etc/ember-bracket-site/operator.token \
BRACKET_SITE_BOT_TOKEN_FILE=/etc/ember-bracket-site/bot.token \
BRACKET_SITE_CONNECTOR_TOKEN_FILE=/etc/ember-bracket-site/connector.token \
EMBER_BRIDGE_ORIGIN=https://bridge.example \
EMBER_BRIDGE_CREDENTIAL_FILE=/etc/ember-bracket-site/provider.token \
BRACKET_SITE_ADMINS=<discord id>,<discord id> \
node src/main.ts
```

With `BRACKET_SITE_ORIGIN` (its public https origin) and the Ember bot's
Discord application, the site also signs people in (below):

```sh
BRACKET_SITE_ORIGIN=https://brackets.ember.fraccie.be \
DISCORD_CLIENT_ID=<the bot's application ID> \
DISCORD_CLIENT_SECRET_FILE=/etc/ember-bracket-site/discord.secret \
BRACKET_SITE_BRIDGE_CLIENT_ID=ember-bridge \
BRACKET_SITE_BRIDGE_CLIENT_SECRET_FILE=/etc/ember-bracket-site/bridge-client.secret \
BRACKET_SITE_BRIDGE_REDIRECT_URI=https://<bridge>/v1/sites/ember-bracket-site/callback \
```

`BRACKET_SITE_CONFIG` names a JSON file of these same names, for those not
in the environment (the environment wins). Under Docker,
`docker/compose.yml` runs the site with its data, `site.json` and secret
files in one folder; its header lists them.

The Discord application's redirects must hold
`<BRACKET_SITE_ORIGIN>/oauth/discord/callback`. Each `_FILE` holds one secret on its first line. The bridge credential is a
provider credential of a connection with `discord_lookup`: the connector's
own connection, so the players it finds are the ones the connector looks up.
Put the site behind an https proxy; the connector takes only https (or
loopback http with `allow_loopback_http`).

With `BRACKET_SITE_ORIGIN` and `EMBER_BRIDGE_ID` (the bridge's `brg_` ID), the
game signs in too (`src/ember.ts`): the bridge's config names this site in
`tournaments` (its origin, and the connection of the bridge credential), so
the bridge tells the site who signed its challenges.

## API

Every write takes a bearer token: the operator's (who may do anything, and
acts as the user named in `X-Discord-User` when given), the Discord bot's
(always with `X-Discord-User`, the player who pressed its button), or a
signed-in user's. Only organizers create tournaments, and an organizer
manages the tournaments that name them in `organizers`. Organizers are the
site's: the operator makes single-use invites, and a signed-in user who
redeems one organizes from then on.

The game signs in with `POST /v1/auth/challenges`, as on the bridge (`public_key`, and `tournament.act` at `POST /v1/sessions`),
which answers a `tournament.act` challenge for `POST /v1/sessions`, then
`POST /v1/sessions` `{ "command": {}, "proof" }`. The answer's
`access_token` (an hour) is the player's Discord account on every route; a
player who has not connected Discord in Ember gets 409.
A challenge lives 60 seconds; one Ember ID may hold 10 at once and the site
10,000 in all, and a request past either is answered 429.

| Request | Who | |
|---|---|---|
| `POST /organizer-invites` | the operator | `{ "code" }`, used once |
| `POST /organizer-invites/redeem` | signed in | `{ "code" }`: they organize from now on (again, if an admin removed them) |
| `POST /organizer-requests` | signed in, not an organizer | `{ "message" }`: asks the admins to make them one |

| Request | Who | |
|---|---|---|
| `POST /tournaments` | organizer | `{ "title", "format" ("single", "double", "swiss" or "round_robin"), "group_rule" ({ rounds, pools, cut, cut_format: "double" (default) or "single" }), "games_to_win", "check_in", "cap", "starts_at", "season", "id" }`, all but `title` optional |
| `GET /tournaments` | signed in | the tournaments they manage |
| `GET /tournaments/{id}` | anyone | the tournament, with the `actions` its state allows |
| `PATCH /tournaments/{id}` | its organizers | settings, and `organizers`, before it is live; while it is live `organizers` may only gain names |
| `PATCH /tournaments/{id}` `{ "description" }` | its organizers | its rules, up to 4000 characters of plain text shown on its page, or null; fixed once it is live |
| `PATCH /tournaments/{id}` `{ "discord_webhook" }` | its organizers | its own Discord channel (a Discord webhook, or null), changeable while live too; never shown back (`discord`: true or false), only listed in `/live` to the bot, whose notifier posts the feed there too |
| `PUT /tournaments/{id}/state` | its organizers | `{ "action": "<action>" }`; `start` takes `"seeding": "join"` (the entrants' order, which organizers may change), `"random"` or `"points"` (its season's standings); entrants left out at the start are named in the feed |
| `POST /tournaments/{id}/entrants` | a player, or its organizers for anyone | `{ "name" }`; an organizer adds `"discord"` |
| `DELETE /tournaments/{id}/entrants/{discord}` | that player, or its organizers | before it is live. Once it is live, leaving is withdrawing: every set left to them is a walkover |
| `POST /tournaments/{id}/check-in` | a player, or its organizers | while checking in. `{}` checks the caller in; organizers send `{ "discord", "checked_in" }` to check anyone in or out |
| `POST /tournaments/{id}/sets/{set}/result` | its organizers | `{ "winner": "<ember id>", "scores": { "<ember id>": 2, "<ember id>": 1 } }` |
| `POST /tournaments/{id}/sets/{set}/hold` | its organizers | `{ "held" }`: a held set waits for the connector (shown to it as `pending`); not once its match is made |
| `POST /tournaments/{id}/sets/{set}/forfeit` | its organizers | `{ "winner", "why", "reason"? }` for an open set: `no_show` gives this set to `winner`; `dq` disqualifies the other player from the event. Its `scores` stay null and `forfeit` says why |
| `POST /tournaments/{id}/sets/{set}/concede` | that set's player | gives up their own open set in a singles event: the other goes on, the bracket shows FF, standings count it as a full win (first to 2: 2-0), and the player stays in. Discord pings the opponent; the connector ends the Ember match, telling the players a player forfeited it; the desk lists it under Needs you for 30 minutes, as does a player leaving with `DELETE .../entrants/{discord}`. |
| `POST /tournaments/{id}/entrants/{discord}/dq` | its organizers | `{ "reason"? }`: out of the live event; every set left to them is a walkover, and they earn no season points from it |
| `PUT /tournaments/{id}/entrants/order` | its organizers | `{ "order": [<discord>, ...] }` before it is live, every entrant once: the seeding when the bracket is made in listed order |
| `GET /tournaments/{id}/attention` | its organizers | what needs them now: sets with a game in review (asked of the bridge), sets not started 10 minutes after both players were known, held sets; before the start, who has no Ember account linked or has not checked in; `problems`: what players of open sets reported, until handled |
| `POST /tournaments/{id}/problems/{problem}/handled` | its organizers | takes that report, and what the same player wrote about the set before it, off `problems` |
| `POST /tournaments/{id}/sets/{set}/call` | its organizers | calls its players again, in the feed Discord shows |
| `GET /tournaments/{id}/sets/{set}/games` | its organizers | the set's Ember match on the bridge: `{ "revision", "games": [{ "attempt_id", "seq", "outcome", "state" }] }`; `409` before the connector started it |
| `POST /tournaments/{id}/sets/{set}/adjudications` | its organizers | the bridge's adjudication body (`kind` `game_result` with `winner_slot` or `draw: true`, and `attempt_id` for a played game waiting; or `void_game` with `attempt_id`; `reason`, `expected_revision`), sent to the bridge for the set's match; its refusal comes back as it is. The site's bridge credential needs the organizer role on the connector's connection |
| `DELETE /tournaments/{id}` | its organizers | its live matches are cancelled |
| `GET /tournaments/{id}/feed?after=<n>` | anyone | what happened since item `n`: the announcement, moves, sets live and done, upsets, streaks, the reminder 30 minutes before the start and the podium. An item may carry `mentions` (Discord user IDs the notifier pings: check-in, the reminder, a set's players), `starts_at` (shown in each reader's time zone) and `link` (its page). `/live` lists tournaments from announced to over within the hour |
| `GET /tournaments/{id}/stats` | anyone | sets live and done, placements, per player games, rounds, perfects and characters, upsets, the longest set |
| `GET /tournaments/{id}/standings` | anyone | a Swiss or round robin event: each pool's table (wins, Buchholz or head-to-head, set and game difference), byes, the top cut |
| `GET /tournaments/{id}/overlay?set=stream` (or `set=<set>`) | anyone | what a stream's OBS overlays read: `version` (also the `ETag`; `If-None-Match` answers `304`), the tournament (with its start time and how many players are in), `casters`, `stream_set` (the set its organizers put on stream, or null), the `set` (the stream set, else the first set being played), the `queue` (the stream queue, then sets about to start; up to 6), Swiss and round robin `standings` (ranked within each pool, with the pool's letter when there are several), the elimination `bracket`, the `podium` once finished and the last 10 feed items. Each set has its round label, state (`waiting`, `live`, `review`, `done`), both players' names, seeds, scores and fighters, and its games; a team event's tie takes its games from its legs and its score as the tie counts it. Names only: no Discord or Ember IDs |
| `PUT /tournaments/{id}/stream` | its organizers | `{ "set"?: <set> or null, "queue"?: [<set>, ...] (up to 8), "casters"?: [<name>, ...] (up to 4, 1 to 40 characters), "url"?: <https page, up to 200 characters> or null, "overlay"?: { "mode": "auto" \| "manual", "pin"?: <plate> or null, "hidden"?: [<plate>, ...] } }`, each left out unchanged; answers `{ set, queue, casters, url?, overlay? }`. A plate is `scoreboard`, `queue`, `bracket`, `standings`, `podium` or `ticker`; a pin holds for the set on the overlays when it is made and ends with it. An unknown set is `400`, a decided one `409`. A decided stream set gives way to the first queued one. A set that goes on stream either way adds a `stream` feed item that calls its players, names the casters and carries `watch` (the url) |
| `GET /tournaments/{id}/report` | anyone | once finished: podium, every player's path, stats, upsets, longest and shortest set, characters, perfects, time-outs; `null` where no game's facts say (also as a page, `/t/{id}/report`) |
| `GET /tournaments/{id}/replays/{set}` | anyone | a public event's set: its pack, each game's file and `ember://replay` link, and each round's link where the facts say its frames |
| `POST /tournaments/{id}/clips` | its organizers | `{ "set", "crc", "from_frame", "to_frame", "title" }` |
| `GET /tournaments/{id}/clips`, `/clips/{clip}` | anyone | the clips; one as the game is handed it (`match`, `crc`, frames, `open`) |
| `POST /tournaments/{id}/vote` | its organizers | opens the vote of a finished tournament for `hours` (default 48) |
| `GET /tournaments/{id}/vote` | anyone | its nominations, how many voted, the viewer's own votes; counts once closed |
| `POST /tournaments/{id}/vote/nominations` | signed in | `{ "category", "player", "title", "ref" }`; an organizer's counts at once, anyone else's once accepted (`.../nominations/{n}/accept`) |
| `POST /tournaments/{id}/votes/{category}` | a player | `{ "nomination" }`: one vote per Discord account per category, changeable until it closes; accounts under a week old cannot vote |
| `DELETE /tournaments/{id}/votes/{category}/{discord}` | its organizers | voids a vote |
| `POST /tournaments/{id}/vote/close` | its organizers | closes it before its time; its winners get their awards, and the counts go into the report |
| `POST /leagues` | organizer | `{ "id", "title" }` |
| `GET /leagues`, `GET /leagues/{id}` | anyone | the leagues, each with the ID of its `current` season (the one running, else the last that has begun, else the first to come), or one and its seasons |
| `POST /leagues/{id}/seasons` | its organizers | `{ "id", "title", "points", "best_of", "starts_at", "ends_at", "tiers", "min_entrants", "tiebreakers", "finals" }`; a season ID is unique on the site |
| `PATCH /leagues/{id}/seasons/{season}` | its organizers | the same settings, until it is closed |
| `POST /leagues/{id}/seasons/{season}/adjustments` | its organizers | `{ "discord", "name", "points", "reason", "tournament"? }`: a public points change |
| `GET /leagues/{id}/seasons/{season}/standings` | anyone | its `state` and each player's points, events, wins, best place, sets and games, in tiebreak order; once closed, the table frozen at the close |
| `POST /leagues/{id}/seasons/{season}/close` | its organizers | locks and freezes the table, gives its champion and top 3 their awards, enters its top `finals.qualify` into its finals |
| `POST /series` | organizer | `{ "id", "title", "every": "weekly"/"biweekly"/"monthly", "weekday" or "day", "time" (UTC HH:MM), "first"?, "league"?, "season"?, "weeks_ahead", "sign_ups_hours", "check_in_minutes", "template" }` |
| `GET /series`, `GET /series/{id}` | anyone | every series, or one with its events |
| `PATCH /series/{id}` | its organizers | its settings, `paused`, `organizers`; a template change reaches only events not yet made |
| `POST /series/{id}/next` | its organizers | makes its next event now, past the weeks kept ahead |
| `POST /teams` | signed in | `{ "id"?, "name", "tag"?, "members"? }`; the maker is its captain |
| `GET /teams`, `GET /teams/{id}` | anyone | the teams, or one with the tournaments it entered |
| `GET /me/teams` | signed in | their own standing teams with their `role`, the finished events whose team they may still `keep`, and the team events `open` for sign-ups |
| `GET /me/people` | organizer | the people of the events, leagues and series they manage: `{ "discord", "name", "organizer" }`, for picking by name |
| `PATCH /teams/{id}`, `POST /teams/{id}/members` | its captain | name, tag, captain; `{ "discord", "name", "role": "starter"/"sub" }` |
| `DELETE /teams/{id}/members/{discord}` | its captain, or the member leaving | |
| `POST /tournaments/{id}/teams` | the team's captain, its organizers | `{ "team" }`: enters it in a team event (`"team": { "size", "mode": "crew"/"points" }` on the tournament); its roster is copied in |
| `DELETE /tournaments/{id}/teams/{team}` | the team's captain, its organizers | withdraws it before the bracket starts |
| `GET /tournaments/{id}/ties` | anyone | each tie's legs; orders hidden until both are in |
| `PUT /tournaments/{id}/ties/{set}/order` | a captain in the set, its organizers (with `"team"`) | `{ "order": [<discord>, ...] }`; both in begins the tie |
| `POST /tournaments/{id}/ties/{set}/begin` | its organizers | begins a tie, a missing order being the team's first players |
| `GET /players/{discord}` | anyone | a player's name, Ember ID and every award they hold, each with its `emblem` |
| `GET /awards?after=<n>` | anyone | every award given after number `n`, oldest first, each with its number: the notifier's log for award roles |
| `GET /emblems/{kind}.svg` | anyone | an award's emblem: a round badge in Ember's palette with a star or a mark |

At its finish a tournament gives Champion, Runner-up, Top 3 and (over 8
entrants) Top 8, and from its report Giant killer (the biggest upset, 2
seeds or more), Perfectionist, Iron (most games), Marathon (a set that
went the distance), One-trick and Mixer; each is announced in its feed and
kept on the player's profile once.

A tournament counts for the season its `season` names, once finished:
places 1 and 2, then everyone out in the same round together (3, 5, 9, ...),
worth the season's `points` (default `{"1": 100, "2": 70, "3": 50, "5": 30,
"9": 15, "*": 5}`), a player's best `best_of` events counting. Standings rank by points, then
events won, then sets won against the others tied with them.

States: `draft`, `planned`, `sign_ups`, `check_in`, `live`, `finished`,
`archived`, `cancelled`. Actions: `plan`, `open_sign_ups`, `close_sign_ups`,
`open_check_in` and `reopen_sign_ups` (with `check_in` on), `start`, `reset`
(while no set is decided), `archive`, `cancel`. The site moves a live
tournament to `finished` on its final's result. Each move is in `log`.

`GET /tournaments/{id}/bracket` shows the tournament as a page.

Seeding follows the join order (or a shuffle) of those who can play: linked,
and checked in when check-in is on. The bracket is the next power of two;
the top seeds get the byes, and a bye is not a set. Set IDs are
`r<round>-<position>`, and the last round is the final.

## Streams

An organizer marks the set on stream, the sets after it and the casters
(`PUT /tournaments/{id}/stream`); OBS browser sources poll
`/tournaments/{id}/overlay` every few seconds. While a set it shows is being
played, the site reads that set's Ember match from the bridge
(`GET /v1/matches/{id}`, with its own bridge credential, as for the sets in
review on `/attention`), at most every 2 seconds per set however many
overlays ask, and keeps each game on the set: its winner, both fighters
where both fighters' reports agreed, and whether it waits in review. A game
in review counts for no one until an organizer decides it. Nothing new is
needed from the bridge or the connector; the connector's report at the set's
end stays the result.

## Overlays for OBS

`GET /overlay/{id}/{kind}` is a page to add to OBS as a Browser Source
(1920x1080), public like the bracket page. Kinds: `scoreboard` (names, seeds
and score in the band above USF4's K.O. sign, the round, first-to, the last
game's characters and "In review" under the gauges), `queue` (up next),
`bracket` (elimination or the top cut; columns of more than 8 sets, 4 in
double elimination, stay on the site), `standings` (Swiss and round robin, a table per pool),
`podium`, `ticker` (a lower third cycling the feed and the casters) and
`dock` (for a caster's Custom Browser Dock, from 300px wide). The scoreboard,
the queue (a column under the left life bar, up to six sets) and the ticker
keep clear of USF4's life bars, timer and gauges; the bracket, standings and
podium cover them and belong in a break scene. Every page
reads `GET /tournaments/{id}/overlay` every 2.5 s with `If-None-Match` and
keeps showing what it had while the site cannot be reached. It loads
nothing but the site's own font.

`GET /overlay/o/{key}/{kind}` is the same page for an organizer instead of
one event, so OBS is set up once. `{key}` is the organizer's own random
token (the desk's Stream tab, `GET /me/overlay`), never their Discord ID.
The page reads `GET /overlays/{key}/overlay`, which shows the event they
pinned (`PUT /me/overlay {"pinned": id | null}`) while they still organize
it, else their event that went live last, else `{"idle": true}` and an
empty page. A switch reaches OBS on the next poll. `POST /me/overlay/rotate`
gives a new key; the old links answer `404` and their pages go blank.
Only events the key's organizer organizes are ever shown.

| Query | |
|---|---|
| `set` | `stream` (default: the organizer's stream set, else the first live one) or a set ID |
| `theme` | `ember` (default) or `clean` (black and white) |
| `lang` | one of the overlay labels' locale codes (`src/overlay-text.ts`); otherwise English |
| `scale` | 0.5 to 2, the plates' size |
| `motion=reduce` | no animation; the viewer's `prefers-reduced-motion` is honoured too |
| `chroma=1` | a green background instead of a transparent one |
| `safe=1` | the scoreboard's strips 2.5% in from the top and bottom edges, for a TV or capture that crops them; they then cover the top of the K.O. sign and the bottom of the gauges a little |
| `scenes=1`, `live_scene`, `break_scene`, `end_scene` | OBS switches scenes by phase (below): `live_scene` in a game, between games and on the result card, `end_scene` (else `break_scene`) once the event is over, `break_scene` otherwise. Needs the source's page permissions at "Advanced access" |
| `clip=1` | OBS saves its replay buffer on an upset in the feed. Needs "Basic access" |

OBS is asked only on a change after the page has loaded, so reloading a
source switches nothing; give `scenes=1` or `clip=1` to one source only. A
page without the permission does nothing.

`stream=N` (1 to 4) picks a stream table instead of `set`.

### Add to OBS, the download and pairing

The desk's OBS setup view writes the overlays into OBS itself
(`src/obs-setup.ts`, `src/desk-obs.ts`). Its **Add to OBS** connects, only on
the press, to obs-websocket 5 at `ws://127.0.0.1:4455` on the browser's own
PC; the password is typed there and, with **Remember**, kept in that
browser's localStorage, never sent to the site. It makes the scenes the
director switches (Game, Intermission, Podium) when missing and one Browser
Source per kind named `Ember <kind>` (1920x1080), made in this order, so
later ones sit on top: scoreboard and ticker in Game, queue in Game and
Intermission, bracket and standings in Intermission, podium in Podium. That
layout is `scripts/obs-layout.json`, the same as the Stream Host's Set up
OBS; a test on each side checks it (`OBS_LAYOUT` in `src/overlay-links.ts`).
One difference stays: one event's sources (`/tournaments/{id}/...`) leave
out the kinds its format does not use, so an elimination event has no
standings, while an organizer's or paired OBS's key and the Stream Host add
every kind. Matched by name, a rerun only updates the links and adds
back an item missing from those three scenes; it never deletes anything,
never adds a second copy and never touches other scenes. A source of another
kind under an `Ember` name is reported and left alone. With `scenes=1` the
scoreboard gets OBS's page permission Advanced (`webpage_control_level` 4),
with only `clip=1` Basic (3). Game Capture is left to the streamer. Chrome
and Edge may ask first to let the site reach apps on this device
(`loopback-network`); denied, the card says how to allow it. OBS has no
request for Custom Browser Docks, so the dock stays a link.

`GET /overlays/{key}/obs-collection.json` and
`GET /tournaments/{id}/obs-collection.json` (the link options as query)
answer the same sources as an OBS Scene Collection file (Scene Collection,
Import), for when the page cannot reach OBS.
`GET /overlays/{key}/obs-sources` and `GET /tournaments/{id}/obs-sources`
list them for Add to OBS, in a paired dock and on the desk: both build
them on the site from the typed `src/overlay-links.ts`, whose link builder
the desk also carries for its Copy rows.

An OBS on another PC pairs with no link copied (`src/overlay-pair.ts`):

| Route | Who | |
|---|---|---|
| `GET /overlay/dock` | anyone | the dock page with no key: asks for a code, shows it and polls; once paired, keeps its key in localStorage and opens `/overlay/o/{key}/dock` |
| `POST /overlay/pair` | anyone | `{ code: "K7Q-4MD", token, expires_at }`; a code lasts 10 minutes; 10 codes per address per 10 minutes (the proxy's `X-Real-IP`, else the connection's), at most 500 wait at once; `429` past either |
| `GET /overlay/pair/{token}` | anyone with the token | `{ state: "waiting" }`, then `{ state: "paired", key, stream }` on every poll until the code lapses, so a lost answer is asked again; `410` once lapsed |
| `POST /tournaments/{id}/stream/pair` | its organizers | `{ code, stream: 1..4 }`: pairs the code once to the organizer and table; 10 wrong codes a minute per organizer, then `429` |
| `DELETE /me/overlay/devices/{id}` | the organizer | unpairs; `GET /me/overlay` lists `devices` |

A paired OBS's key works like the organizer's own (`/overlay/o/{key}/...`)
but always shows its table, whatever the link asks. Rotating the organizer's
key leaves it; removing it stops its links and its dock offers to pair again.
The key's dock pages carry the same Add to OBS, so their CSP allows
`ws://127.0.0.1:4455` and `ws://localhost:4455`; every other overlay page
reaches the site only.

Through a set the pages show and hide themselves (`src/overlay-phase.ts`),
so all the sources stay on in OBS. The overlay JSON gives each set a `phase`
(`before` its first game, `game` while the bridge has a game permitted,
`between` games, `done`), the set decided last (`last_done`) and the desk's
`director`. In `auto` (the default): before a set Up next shows the two
players big and takes turns with the bracket (or standings) every 20 s, with
the ticker; in a game only the scoreboard; between games the scoreboard with
the games so far; when the set on stream ends a result card on the scoreboard
for 12 s; then the bracket or standings and the ticker; once the event is
over the podium. A pin shows one plate alone until its set ends; hidden
plates stay off; `manual` shows every plate always. Plates fade in over
0.35 s and out over 0.25 s (none with `motion=reduce`). The dock says which.

## Series, seasons and teams

docs/design/LEAGUES_SEASONS_TEAMS.md. Once a minute the site's series clock
keeps each series' next `weeks_ahead` weeks of events made (in `planned`,
default 4 weeks) and opens its sign-ups and check-in on time; starting
the bracket stays the organizer's. In a team event `sets` is the bracket of
teams and the connector plays the ties' legs (`{set}-g{n}`), each an ordinary
1v1 set; a decided tie moves its team on.

## Link scheme of a test build

Every "open in Ember" link is built in `src/ember-link.ts`. By default it is
`ember:` and the match link is `https://embernetplay.link/m#<bridge>/<match>`.
A test build registers its own scheme, `ember-test:`, so it never takes `ember:`
from a player's normal Ember. Set `EMBER_LINK_SCHEME=ember-test` (environment
or the JSON config) and the site's match links become
`https://embernetplay.link/m?scheme=ember-test#<bridge>/<match>` (the /m page
then opens `ember-test://`) and replay links become `ember-test://replay?...`.
Only `ember` or `ember-test` is accepted (the link page and the launcher know no other). The notifier has the same setting
(`ember_scheme` in notifier.json). So does the bridge, for the "Play in Ember" links in its own Discord messages (`ember_scheme` in bridge.json, `ember` when absent); a test service sets all three.

The page that opens those links is `https://embernetplay.link` unless
`EMBER_LINK_PAGE` names another plain https origin (no path, query or
trailing slash), for a service with its own copy of the pages. The notifier
(`ember_link_page` in notifier.json) and the bridge (`ember_link_page` in
bridge.json) have the same setting.

The header's "Ember site" entry and the footer's Play, Learn, Code of conduct
and font licence links go to `https://embernetplay.link` unless `EMBER_WEBSITE`
names another plain https origin, for a test service with its own copy of the
website. The site refuses to start on any other value.

`QA_ZIP_URL`, `QA_ZIP_SHA256` and `QA_ZIP_SIZE` name the test build's download
on the tester landing page (`/desk/qa`): an https link, the zip's sha256 in
lowercase hex, and a size to show. Without them the page says the download
is not published yet. The link is never written in the source.

## Join buttons

With `EMBER_BRIDGE_ID` set, a set being played through Ember (its match made
by the connector, not decided, no test player in it) gets the match link
the players' Discord message carries,
`https://embernetplay.link/m#<bridge id>/<match id>`:

- On the public page, its own players see "Join your match" on the set's
  bracket card, in Now and next, and in the side panel.
- Everyone else sees "Watch" only with `BRACKET_SITE_WATCH_LINKS=1`, which
  the operator sets once the connector's bridge connection lets link holders
  watch (`PUT /v1/connections/{id}/watch`, `link_holders`). Without it they
  see no link.
- The desk's Matches tab shows "Open in Ember" (the set's `play_url`).

The link names the match, not a seat: the bridge gives a match's room only
to a player whose Ember ID is one of its two fighters, and anyone else may
at most watch, without table actions.

## Test players (staging only)

`BRACKET_SITE_TEST_PLAYERS=1` lets a player without an Ember link play, so
organizers can test with helpers who only sign in with Discord. Only the
staging `.env` sets it; it is off unless set, and the live site must never
set it. With it on:

- At the start, each entrant still without an Ember link joins as a test
  player under a stand-in ID, `test:<discord id>`, which no Ember ID can
  match. The public page, the desk and the overlays tag them "Test player".
- A set with a test player, on either side, is never given to the connector
  (`/ember/sets` leaves it out and refuses its reports) and never reaches the
  bridge. The organizers report it by hand on the desk.
- Needs you says an unlinked player "joins as a test player". Test players
  play in teams and count for league points and awards like anyone else.

Without it, a player without an Ember link is left out at the start.

## Admins

`BRACKET_SITE_ADMINS` names the admins by Discord user ID, comma separated
(none: no admin desk). An admin is an organizer of every tournament and has
the page `/admin`: overview, organizers and invites, every tournament, and the
admin log. When an admin changes a tournament they do not organize, the
request carries `X-Admin-Reason` (URI-encoded, 1 to 512 bytes) or is refused
with `400`, and it is written to the admin log once it succeeds. Log rows are
never changed or removed.

| Request | Who | |
|---|---|---|
| `GET /admin/overview` | admins | counts, what needs an admin (requests, live events quiet for an hour, events still waiting 3 days after their start), the latest log rows |
| `GET /admin/organizers` | admins | organizers (removed ones too, with who and why), unused invites, requests |
| `POST /admin/invites` | admins | `{ "note" }` → `{ "code", "id" }`: a single-use code, shown once |
| `DELETE /admin/invites/{id}` | admins | withdraws an unused code |
| `PUT /admin/organizers/{discord}` | admins | `{ "note" }`: makes them an organizer, or one again; answers their request |
| `DELETE /admin/organizers/{discord}` | admins | `{ "note" }` required: they make and change no tournaments from now on; their live ones keep running. An admin cannot be removed (`409`) |
| `DELETE /admin/requests/{discord}` | admins | declines a request |
| `GET /admin/tournaments?state=&organizer=&q=` | admins | every tournament, newest activity first |
| `PUT /admin/tournaments/{id}/official` | admins | `{ "official", "note" }`: a note is required to revoke |
| `GET /admin/log?before=&by=&kind=&tournament=` | admins | 50 rows a page, newest first; `kind` is `score`, `tournament`, `organizer`, `invite`, `request` or `official` |
| `POST /tournaments/{id}/sets/{set}/correction` | its organizers | `{ "winner", "scores", "reason" }` for a decided set: the score, or the winner while the sets its players went on to have not started; a finished tournament takes a score only. The feed shows the reason |

## Signing in

The site is an OAuth server for one client, the bridge, as Challonge is
(`GET /oauth/authorize`, `POST /oauth/token` with the authorization code or
a refresh token, used once each, and `GET /oauth/me`, which answers
`{ "discord_id", "username" }`). Behind it each user signs in with Discord.
Scopes are `player` and `organizer`; only the bridge holds the client
secret, so only organizers the bridge lets sign in get `organizer`. Access
tokens last an hour, refresh tokens 60 days.

The home page (`/`) shows who is signed in, the tournaments open or live,
and the latest results, with Sign in with Discord or Sign out
(`POST /signout`). A browser signs in on the site's own page
(`/signin?back=<path>`, home without `back`) and gets a session cookie, an organizer's only when the site made them one, whose writes are taken only with the site's
own `Origin`. The bracket page then offers Sign up, Check in and Leave.

The desk (`/desk`) is the organizers' page on the same session: an invite
code for a player who does not organize yet, then their tournaments to make,
set up, move through their states and delete, the Discord channel to post
to, and each set to hold, call again, or have its games decided, drawn,
voided or added. It uses the routes above and nothing of its own.

## The connector

Its base URL for a tournament is `/tournaments/{id}/ember`, with the
connector token, or with the token of one of the tournament's organizers
(a desk event):

```json
{
  "adapter": "http",
  "tournament": "weekly-12",
  "api_base": "https://brackets.example/tournaments/weekly-12/ember",
  "credential": { "kind": "bearer", "file": "bracket-site.token" },
  "rounds": { "games_to_win": 2 }
}
```

The connector's `rounds` decide how long each match is; keep them the same as
the tournament's `games_to_win`. Each entry's account is its Discord user ID.
A report is taken once, and its repeat under the same `Idempotency-Key` is
answered as the first; any other result for a decided set is `409`, which the
connector leaves to the organizer. `/standing` says `finished` once the final
is decided, or the tournament is cancelled or deleted, whose sets are then
gone (`{ "set": null }`).

## Tests

```sh
npm test
```

runs the bracket (2 to 17 players, byes, results) and the routes against a
stand-in for the bridge. The connector and a real bridge play a bracket on
the site in `server/ember/brackets/tests/bracket_site.rs`, which needs Node,
so it is ignored by default:

```sh
cargo test -p ember-brackets --test bracket_site -- --ignored
```
