# Bracket site

Status: design. Branch `fraccie/bracket-site` on
`fraccie/tournament-integrations`. Not reviewed. Code in
`server/bracket-site/` (README there for what runs today).

Ember's own bracket service, for events that need no Challonge or start.gg.
Its community lives on Discord, so a player is their Discord account, linked
to their Ember ID through the bridge. The site plugs in the way Challonge
does: a sign-in site on the bridge for the desk and sign-ups through Ember,
and the connector's `http` adapter for the sets. Everything an organizer or
player can do goes through one API, so the game's desk, the web desk, the
Discord bot and (later) the V2 web and mobile pages all do the same thing.

## 1. Decisions

- **Discord is required.** A site account is a Discord account; the site
  signs everyone in with Discord OAuth. Its Ember ID is the one the bridge's
  Discord lookup (`lookupPlayers`, `discord_lookup`) finds. There are no
  site passwords and no entrant without Discord.
- **The site is the event's truth.** States, sign-ups, check-in, bracket
  and results live on the site. The bridge keeps what it keeps for any site
  (grants, desk drafts, sets the connector reports, Discord calls).
- **Sites stay data.** The bridge learns the site from
  `deploy/sites/ember-bracket-site.json`, like Challonge. What the desk
  needs that Challonge's definition cannot say (state, transitions) is
  added to the definition format as optional fields, usable by any site.
- **Organizers are the bridge's.** Tournament Mode is invite-only (vetted
  streamers, single-use invites): only an Ember ID the bridge gives
  organizer access can sign in to the site as an organizer, since only the
  bridge holds the site's OAuth client secret and asks for the organizer
  scope. The site creates tournaments only for an organizer token (and its
  operator), and an organizer manages only the tournaments that name them.
  Players need no invite.
- **One bot.** A Discord application has one interactions URL, already the
  notifier's (`/room`). The site's commands and buttons go there too, and
  the notifier calls the site's API as the Discord user who pressed them.
- **No UI work now.** The API and the desk contract come first; the
  existing web `/desk` and the game's organizer screen get only the rows a
  new state or action needs. The V2 pages are built on the same API later.

## 2. States

| State | Means | Who moves it on |
|---|---|---|
| `draft` | Being set up; nothing public | organizer |
| `planned` | Date, format and rules set; public page and announcement | organizer |
| `sign_ups` | Players sign up (web, Discord, Ember) | organizer, or `sign_ups_from` |
| `check_in` | Signed-up players confirm they are here | organizer, or `check_in_from` |
| `live` | Bracket made and played | organizer starts it |
| `finished` | Final decided; placements fixed | the site, on the last result |
| `archived` | Read-only, out of lists; counts for its league | organizer, or 30 days after `finished` |
| `cancelled` | Stopped before the end; no placements | organizer, from any state but `archived` |

Transitions: `draft → planned → sign_ups → check_in → live → finished →
archived`, and back one step before `live` (`sign_ups → planned` closes
sign-ups, `check_in → sign_ups` reopens them). Check-in is optional: `sign_ups
→ live` skips it. `live → check_in` resets the bracket (every result lost),
only while no set is decided, as Challonge's reset. Each state change is
an event row (who, when, from, to), the organizer's log and the source of
Discord announcements.

Entering `live` seeds those checked in (or signed up, without check-in),
by join order, random, or an organizer's order, or by league points (§4).
Late changes while `live`: disqualify (the opponent advances, later sets
too), replace a no-show before their first set, correct a result while the
next set is not decided.

Times (`starts_at`, `sign_ups_from`, `check_in_from`, `check_in_until`)
are optional; with one set, the site moves on by itself and says so in the
log. Without check-in by `check_in_until`, a player is dropped from the
bracket.

## 3. Sign-ups

Every path ends in the same call, `POST /tournaments/{id}/entrants` as the
player, and the same rules: the tournament is in `sign_ups`, and there is
room (`cap`). A player whose Discord account is not connected to an Ember
ID yet is signed up all the same, and told how to connect it (Ember: Online
play, Ember ID, Discord); the entry waits for the link. At `start` (and at
every reseed) the site looks the waiting entries up once more and drops any
still not linked, before seeding. Leaving is the same call with `DELETE`.

- **Web.** The public page `/t/{id}`: Sign up with Discord, one OAuth
  round trip, then Sign up / Leave / Check in.
- **Discord.** The notifier posts the announcement with Sign up and Check
  in buttons and takes `/tournament signup|leave|checkin [id]`. Discord
  signs each interaction, so the user ID in it is the player; the notifier
  calls the site with its own bot credential and that ID (`X-Discord-User`),
  which the site takes only from that credential.
- **Ember.** The bridge's sign-ups through Ember (037): the event's site
  has `organizer.participants`, so the bridge adds the player under their
  account on the site, which is their Discord ID. That needs the player to
  have linked the site in Ember once, unless the definition says
  `"accounts": "discord"`: the site's accounts are Discord accounts, so
  the bridge signs the player up under the Discord account connected to
  their Ember ID, with no second link.

Check-in takes the same three paths (`POST /tournaments/{id}/check-in`).

## 4. Leagues

A league is a series of events with standings across them.

- `leagues (id, title, owner, discord_guild)`; organizers by Discord ID.
- `seasons (id, league, title, starts_at, ends_at, points, best_of)`:
  `points` maps a placement to points (`{"1": 100, "2": 70, "3": 50, "5":
  30, "9": 15, "*": 5}`, `*` for any other finisher); `best_of` counts only
  a player's best N events in the season (null: all).
- A tournament has an optional `season`. Its placements, once `finished`
  (single elimination: 1, 2, 3, 5, 9, ... by the round lost; double elimination: 1, 2, 3, 4, 5, 7, ... by the losers round lost), add to the
  season's standings: points, then events won, then head-to-head sets.
- `GET /leagues/{id}/seasons/{season}/standings` is computed, not stored.
- Seeding by points: a season's event can be seeded by standings at its
  start, ties by join order.

Built: leagues, seasons and their standings (points, then events won,
then head-to-head), and seeding by points. Not yet: the league's Discord
guild.

## 5. Discord

- **Announcements.** On `planned`, `sign_ups`, `check_in`, `live` and
  `finished` the notifier posts to the league's or event's channel: the
  desk's announcement text (TOURNAMENT_DESK.md §4a) with buttons, and the
  podium at the end.
- **Calls and results.** The bridge's Discord calls (036) already post each
  set's call with both players pinged and the match link, and the score
  with `post_results`. The site sets the event's `discord_webhook` from the
  desk as today.
- **Private match messages.** With `brackets.dms` on, the notifier sends
  each player of a set a private message with the event, the round, the
  opponent and the match link when the set goes live, when a new attempt
  gets a new match, and when an organizer calls it. A new attempt is a
  `rematch` feed item with no mentions, which the channel news leaves out,
  so it reaches its players privately only. The site's feed item
  carries `dm` (the set, its match, the event, the round and both players)
  for the bot token only, on a set with an Ember match; a set reported by
  hand has none, and a test player is marked and gets nothing. The
  notifier keeps one row per player keyed by tournament, match and player
  (by feed item for a call), so nothing is sent twice. Discord's refusal is
  final; the notifier reports each message's end (`delivered`, `refused`,
  `stale`) on `POST /tournaments/<id>/sets/<set>/dms` with the bot token,
  the site keeps the latest match's on the set (not in the public view),
  and the desk's attention list shows `not_reached` with the players'
  names. A player who shares no server with the bot gets the channel ping
  only.
  The message (`server/ember/discord-look`) leads with one plain sentence
  (what a phone notification shows), then an embed and buttons: Join in
  Ember (a link button with the match link), Ready when the event has
  `ready_check`, Problem, and the bracket. It is edited in place, never
  sent again: a new attempt changes its link, Ready greys its button, and
  a finished set (`set_done`) removes the match link and says the score
  from the player's side and their next round. A `set_done` item carries
  `result` (names, winner slot, scores, forfeit, each game's winner and
  fighter codes when known, each player's next round), with names only,
  for this edit and the channel's result post. A Ready press is
  `POST /tournaments/<id>/sets/<set>/ready` as the player (bot token and
  `X-Discord-User`); Problem opens a short form whose text is
  `POST /tournaments/<id>/sets/<set>/problem`, which adds an `alert` feed
  item only the bot reads (not on the page, the overlay or the public feed).
  Its organizers and the admins also see it on the desk (`problems` in
  `/attention`) until one presses Problem handled there or the set ends;
  Handled in Discord does not reach the site.
  The notifier sends each organizer of the event a private message for it
  (`server/ember/notifier/src/alerts.rs`, sent and retried with the set
  messages): who reported what, and Call again, Hold, Handled and Open
  desk. The first organizer to press takes it (a claim in the notifier's
  database); a second press is told "Already handled by" that organizer.
  Call again and Hold go to the site as the presser (`/sets/<set>/call`,
  `/sets/<set>/hold`), and a refusal gives the alert back. The presser's
  message changes at once and every other organizer's is edited to say who
  did what, without buttons.
- **Organizer control.** `/tournament call|hold|dq|report` for organizers
  of the event (by Discord ID on the site), the same API calls as the desk.

## 6. Plugging in

### Bridge (`deploy/sites/ember-bracket-site.json`)

A sign-in site whose authorize, token and user URLs are the site's own
OAuth endpoints (the site signs the user in with Discord behind them):

- `user`: `GET /oauth/me`, `id_pointer /discord_id`, `username_pointer
  /discord_id`; `lookup_by` the ID.
- `organizer.tournaments`: `GET /tournaments?mine=1`.
- `organizer.create`: `POST /tournaments` with `fields` for format, cap,
  check-in, sign-ups; `start_url`, `reset_body`, `delete_url` as Challonge.
- `organizer.participants`: `POST`/`DELETE /tournaments/{tournament}/entrants`.

New optional fields, for any site: `organizer.tournaments.state_pointer`
(the desk shows the site's state) and `organizer.transitions` (by name: a
URL and body), which the desk offers as actions when the event's state
allows them. The bridge's own draft/ready status stays; a site with
`transitions` is ready once it is past `draft`, and sign-ups through Ember
follow the site's state instead of the bridge's `draft`.

### Connector

Desk events are run only on `challonge` and `startgg` today
(`brackets/src/desk.rs`). It gains `desk.services` in `brackets.json`
(`{ "ember-bracket-site": "https://brackets.example" }`): a desk event on
such a site runs on the `http` adapter with `api_base`
`<base>/tournaments/<tournament>/ember` and the organizer's access token
from `/v1/desk/brackets` as the bearer, which the site checks belongs to an
organizer of that tournament. Configured `http` tournaments keep working
with the connector token.

Optional contract addition: `GET /sets` without `state` answers every set,
so the desk's bracket view of an `http` service is whole, as it is for
Challonge.

### Site

- OAuth server for the bridge (authorization code, refresh), signing in
  with Discord; tokens hashed at rest, organizer scope separate.
- Organizers per tournament (owner plus co-organizers by Discord ID).
- The states, sign-ups, check-in and event log above; the contract as now.

## 7. Game and web desk

The desk already lists a site's events, creates, starts and deletes them,
and shows sets. They need:

- the event's state from `state_pointer`, as a row in the event's header,
  and the actions `transitions` allow, as buttons (game: one row each,
  focusable, its state spoken, UI controls rules);
- in the game's linked accounts, the site appears like Challonge, from its
  definition: no game code names it.

New strings in all 14 `locales/*.po`. Nothing else in the game changes.

Both ready (`both-ready.ts`): every 5 seconds the site reads the Ember match
of each open set of a live tournament until a game of that match starts. The
set keeps `both_ready: { ember_match, at, now, started }`:

- `at` is the first time the bridge's match named both fighters in `ready`
  (each pressed Ready at their table) or had a game their own games agreed
  to start. It is kept once per match, so a new match for the set (a new
  attempt) gets a new one. It is the notice: the web desk says each such set
  once above the desk, and the game toasts it once.
- `now` is the mark: both are ready at this moment and no game has started.
  It goes when a player takes Ready back or their Ember stops claiming the
  match, and comes back with them. The web desk's "Both ready" tag and the
  game's chip, line and table card mark follow it.
- `started` says a game of the match has started: the mark is gone for good
  and the match is not read again.

The web desk reads a live tournament every 10 seconds while it is shown, so
its tags and notice need no reload. The game reads the field with every set
(the helper's `both_ready` and `ready_at`). Only the tournament's staff get
it: its organizers and admins for every set, a table's streamer for the sets
on their own table. Anyone else's read of the tournament, and the hub the
helper hands a player, leave it out. Nothing goes to the feed or to Discord.

## 8. Waits for V2

The public event page, the organizer's state timeline, league standings
pages, the bracket drawn as a tree, and phone layouts. Until then the site
serves a plain read-only page and the web desk its current steps.

## 9. Build order

1. Site: states, event log, organizers, check-in; contract unchanged.
2. Site: OAuth server with Discord sign-in; tokens for the bridge.
3. Site definition `ember-bracket-site.json`; bridge `state_pointer` and
   `transitions`; sign-ups through Ember on the site's state.
4. Connector: `desk.services`, organizer token on the contract; e2e test of
   a desk event on the site.
5. Notifier: `/tournament` commands and buttons, announcements, DMs.
6. Desk and game rows for state and transitions, with the strings.
7. Leagues and seasons.

## 10. Operator and admins

The user runs the site for now, with its operator token; who runs it later
is to be agreed with Katie.

The admins (FRaccie and Katie, by Discord ID in `BRACKET_SITE_ADMINS`) run it
from the browser at `/admin`, without the token: they make and withdraw
organizer invites, answer requests to organize, remove an organizer's access
or give it back, see every tournament, mark events official
(TOURNAMENT_CIRCUIT.md; one admin role for now, the lead and stadium split
comes later) and read the admin log. On any tournament they may do what its
organizers may; when it is not one of theirs, each change asks for a reason
that its organizers see and the log keeps. A decided set's score can be
corrected by its organizers or an admin, with a reason the feed shows; its
winner only while the sets its players went on to have not started. Routes:
the site's README, "Admins".

## 11. Deployment

The public origin is `https://brackets.ember.fraccie.be`: Nginx Proxy
Manager on taelman ends TLS and proxies to `http://10.40.0.247:8490`, so
the site listens on `BRACKET_SITE_LISTEN=0.0.0.0:8490` there (beside the
nightly bridge on 8470, the connector on 8791 and the staging website on
8480). The proxy reaches it as 10.10.10.1 and sets `X-Real-IP`; any
per-address limit the site adds reads that header from 10.10.10.1 only, as
the bridge's `trusted_proxies` does. The site definition's URLs and
`hosts` name that origin, and the connector's `desk.services` and `api_base`
take it as the base.

## 12. Live stats

Status: built (site feed and stats, notifier posts, bridge facts); the
game's version 2 reports are the game's part.

While a tournament is live the site shows, on its public page and in
Discord: sets live and done, the bracket so far, upsets (a lower seed
beating a higher one, by seed gap), win streaks across sets, the current
placements (everyone out is placed at once, §4), and the characters played.

- **What the site knows today** is each set's result from the connector's
  report: winner, score and the winner of each game in order. That is
  enough for sets, upsets, streaks, placements, games won and lost and the
  longest set (most games).
- **What it needs for the rest** is per-game facts the game already sees:
  both fighters' characters (and costume colour), the round winners in
  order, how each round ended (KO, time, double KO, perfect, Ultra or Super
  finish), and each round's start and end frame in the replay. The game
  adds these `facts` to the signed game report both players send; the
  bridge keeps them with the game (agreeing facts only, as with results)
  and serves them with the match. The connector passes them on in the
  contract's report as an optional `facts` per game, with the Ember match
  ID (`ember_match`), both optional fields under contract 1.
- **Push**: the site keeps an event feed per tournament (set live, set
  done, upset, streak, state change), served as `GET /tournaments/{id}/feed?after=`
  for the page (polled every 10 s, or server-sent events later) and posted
  to Discord by the notifier, which reads the same feed (§5). A Discord
  post is one message per set done, edited for an upset or a perfect; no
  more than one post a minute per channel, the rest folded into the next.
- **Announcements**: the feed starts when a tournament is announced, not
  when it goes live. Announcing, sign-ups and check-in opening carry the
  start time, which Discord shows in each reader's own time zone
  (`<t:unix:F>`), and the page link. The site adds a reminder 30 minutes
  before the start. Check-in and the reminder ping the players who still
  have to act, and a set going live or called again pings its two players
  (in a team event, both teams). Discord may ping only those users
  (`allowed_mentions.users`), never roles or everyone. The notifier passes
  over news more than an hour old, so a long stop or a first run never
  posts old announcements late.

## 13. After-report

Status: built.

When the tournament is finished the site builds its report once and keeps
it (`GET /tournaments/{id}/report`, JSON, and `/t/{id}/report`, a page made
to share: Discord's link preview shows the podium):

- Podium and every placement; each player's path through the bracket
  (opponents, set scores, games), seeds against placement.
- Per player: sets and games won and lost, characters played (games per
  character), rounds won, perfects, comebacks (set won from a game down),
  longest set, quickest set.
- Event-wide: upsets (biggest seed gap first), longest set, most-played
  characters, perfects, time-outs, the final's games.
- Each set links its replays (§14) and its vote nominations (§16).
- Facts a game did not report (an older build) show as unknown, never as
  zero.

The report is data first; the V2 page draws it. Until then the site's
plain page lists it.

## 14. Replays from the report

Status: built on the bridge and the site; opening `ember://replay` links
and cutting clips are the game's part.

The bridge keeps every game of a set and serves the set's pack
(`/v1/matches/{id}/replays.pack`, TOURNAMENT_DESK.md §4b) to whoever may
see the match. The report offers:

- **The whole set**: the pack, through the bridge, by the set's Ember
  match ID. A public tournament's matches become visible to anyone once
  it is finished, so the link works without signing in.
- **One game**: `.../replays/{crc}`, the game's `.emberreplay` as kept,
  listed in the pack's header in play order.
- **One round, or a clip**: a manifest, not a new file. The site serves
  `GET /tournaments/{id}/clips/{clip}` as `{ match, crc, from_frame,
  to_frame, title }`, with round frames from the game's facts (§12); a
  clip is a frame range someone nominated (§16) or the organizer cut. An
  `ember://replay?...` link with the same fields opens it in the game.
- **The game** (or a small tool from the game's replay code) does the
  cutting: it opens the game's replay, plays it from the nearest saved
  state before `from_frame`, and stops at `to_frame`, or exports that
  range as video with the existing export. The `.emberreplay` format is
  not cut on the server: round boundaries need the game's own state.

## 15. Ranks, titles, emblems and awards

Status: built. Emblems are plain SVG badges in Ember's palette; Discord
roles are off unless a server's config turns them on.

At `finished` the site hands out awards to each player's Discord identity
and keeps them on their profile (`GET /players/{discord}`: Ember ID,
Discord name, awards, league standings):

- **By placement**: Champion, Runner-up, Top 3, Top 8 (with the event),
  and an emblem per tier for the profile and the game's player card.
- **By stats**: Giant killer (biggest upset), Perfectionist (most
  perfects), Marathon (longest set), Iron (most games), One-trick or
  Mixer (characters), each from the report's facts.
- **By vote** (§16): best player, best combo, best moment.
- **Leagues** accumulate them: a season's standings award its own ranks
  (season champion, top 3) at the season's end, and titles carry the
  season's name.

An award is `{ kind, tournament, season, given_at, detail }`, kept on the
site, never removed by a later event. The notifier announces them in the
event's channel, and can give a Discord role per rank where the server
allows it (the bot needs Manage Roles; optional per guild). The game shows
a player's title by reading their profile through the bridge later.

## 16. Public vote

Status: built.

Each finished tournament can open a vote with three categories: best
player, best combo, best moment. Voters sign in with Discord (the site's
own sign-in, §3); one vote per Discord account per category, changeable
until it closes.

- **Nominations**: from the report: players for best player, games,
  rounds or clips (§14) for combo and moment. The organizer nominates, and
  while nominations are open anyone signed in may suggest one, which the
  organizer accepts.
- **Voting**: `POST /tournaments/{id}/votes/{category}` `{ nominee }` as the
  signed-in voter; the site stores `(tournament, category, discord)` once.
  From Discord, the notifier posts each category with a select menu, and a
  pick is that Discord user's vote, as sign-ups are.
- **Closing**: at the organizer's time (default 48 hours); results go into
  the report and the winners' awards (§15). Counts are hidden until it
  closes.
- Only Discord accounts older than a week may vote, and the organizer can
  void a vote; no other proof of a person is asked.

## 17. Build order for §12 to §16

1. Game and bridge: per-game facts in signed reports; the connector passes
   them, with the Ember match ID.
2. Site: event feed and live stats; notifier posts from the feed.
3. Site: after-report, from what exists (works before facts, with unknowns).
4. Site: awards and player profiles; notifier announces them.
5. Bridge: public packs for finished public events; site: replay links and
   clip manifests; game: open a clip by link.
6. Site and notifier: the vote.

## 18. Hub, event chat and stream tables

The game's tournament hub is one place for everyone in an event (`src/hub-routes.ts`, `src/stream-table-routes.ts`). Each set still plays in its own set room; the hub only reads and links.

**Stream tables.** Table 1 is the organizers' own stream table and always exists. Each promoted streamer adds one more, up to 4 in all. On the wire a table is still a stream: table N is stream n = N - 1, stream 0 is `tournament.stream` and stream n is `tournament.streams[n - 1]`. Sets on no table stay open: they play in their own set rooms as before.

**Items.** A table holds the item on it (`set`), a queue of up to 12 items and the items' on-deck hold. An item is one token everywhere (site, helper, game):

- a live set: its set ID, valid while the set is undecided. A live set sits on one table at most.
- a replay: `replay:<set>` for every game of a decided set, or `replay:<set>:<g>` for game g (1 to 9, in archive order). Valid once the set is decided and has an Ember match. A replay may be on several tables and needs no hold.

A decided live set on a table gives way to the first queued item, as before. A replay stays on the table until the table is moved on. Only a live set waits on deck.

**Routes.**

- `GET /hub` lists the events in check-in or live where the signed-in user is an organizer, a streamer or an entrant, with that role, by the same rule as the hub read below; an admin gets every such event as organizer. With `?match=<emt_...>` (400 for anything else) the answer adds `seat`: where the set of that Ember match stands (below), only for one of its fighters or its organizers, otherwise null (never 403, so nothing leaks).
- `GET /tournaments/{id}/hub?since=N` answers 403 to anyone who is not an entrant (out players and team substitutes too), an organizer, an admin or a table streamer of the event, and records only the others as present. For them it gives the asker's role, their own undecided set (`me`: `set`, `match_id`, `seat`), the tournament as `GET /tournaments/{id}` shows it, the existing tables (`streams[]`: `n`, `table`, `set`, `item`, `queue`, `on_deck`, `streamer` (`discord`, `name`, `kind`), `streamer_here` (table 1 always; another table while its streamer read the hub in the last 90 seconds), `url`, `casters`, `break_secs`, `overlay` path), `max_tables` (4), `my_stream`, the event's replays (`replays[]`: decided sets with an Ember match, the one decided last first, at most 24), the title the replay archive is filtered by, the chat messages after number N, and who read the hub in the last 90 seconds. Presence is kept in memory only.
- `POST /tournaments/{id}/chat` with `{"text"}` adds a message: organizers, streamers and entrants only, one line of 1 to 300 characters, at most one every 2 seconds and 10 a minute per person (429 with `retry_after`). Messages are kept in their own table, `event_chat`, never in the tournament. `DELETE /tournaments/{id}/chat/{n}` lets an organizer remove one; readers get removed numbers in `chat.removed`. Nothing goes to Discord yet.
- `PUT /tournaments/{id}/streams/{n}` (n 0 to 3) changes a table with the same body as `PUT /stream` (set and queue take item tokens), plus `streamer` (a Discord user ID, `{discord}` or `{discord, kind}` as the game sends it, or null) that only organizers set. The streamer must be an entrant, an organizer or someone in the hub, or be named by the web desk's Add a streamer by Discord ID, which sends `{discord, kind, by_id: true, name?}` for any account (`name` 1 to 40 characters, the ID when none), and streams one table at most (409). The desk's pick reads `GET /tournaments/{id}/hub/people` (organizers only): the site's own list of whom it may name, `people[]` with `discord`, `name` and `why` (entrant, in the room now, organizer), those on a table left out; a pick sends `{discord, kind}` without `by_id`, so the site checks and names it. `kind` is `plays` or `stream_only` (default, also for a bare ID and for streamers stored before kinds; anything else is 400); `plays` needs an entrant with an Ember ID (400 "only an entrant plays"). Naming the same streamer on the same table again only changes the kind. Setting a streamer makes table n + 1 exist; `streamer: null` removes it: what was on it and its queue go to the end of table 1's queue (live sets already there skipped, cut at 12), and the rest of that body is ignored. Changing the items of a table that does not exist is 404. A live set taken off a table that ends on no table plays off stream: its stream hold (`start_held`, `release_at`) lets go. A streamer may change their own table, except its streamer.
- `POST /tournaments/{id}/streams/{n}/items` with `{"item", "at"}` hands an item to a table: `end` (default) or `next` in its queue, or `now` on the table with what was on it first in the queue. A table with nothing on it takes the item at once. A live set is taken off any other table first. Organizers may use every table, a streamer their own, and a streamer cannot take a set that has started or is under way on another table (409). 400 bad token, 404 unknown set or table, 409 a decided live set, a replay of an undecided set or one without an Ember match, or a full queue.
- `POST /tournaments/{id}/streams/{n}/move` with `{"item", "to", "at"}` (organizers only, else 403) moves an item queued on table n to table `to` (0 to 3, not n; 400), `end` (default) or `next` in its queue; an empty table takes it at once. `items` (1 to 12 tokens) in place of `item` moves several in order, all or none. 404 when table `to` does not exist or the item is not queued on n; 409 "it has started" for the item on table n now or a live set that has started (decided, or a game played or in review: a score, a live game or a reported game; its Ember match alone, `underway`, is no start, nor is the desk's hold); 409 "queue full" when `to` has 12 queued, with nothing changed. A replay already on `to` stays there once. The answer is table `to`.
- `POST /tournaments/{id}/streams/{n}/advance` with `{"after"}` moves a table on to its first queued item when `after` is still what is on it; otherwise nothing changes, so a repeated ask is harmless. Used by Skip, by Go when a replay or nothing is on the table, and by a station when its replay has played.
- `POST /tournaments/{id}/streams/{n}/go` (no body) is the game's Go now for a table: the site lets go the held set on the table, else the one on deck (409 when none is held). Organizers and admins may let go any hold; the table's own streamer only a hold the stream put on the set (`stream_hold`), never one the desk set; another table's streamer or a player gets 403. It answers like the hold route.
- A streamer may watch any set of the event (`POST /sets/{set}/watch`) and follows their table with `POST /watch-next` and `{"after", "stream": n}` (0 to 3). The answer always has `item`, what is on the table; with a replay on it, `match_id` and `set` are null and the game goes back to the hub, whose station plays the replay. The right to watch is still granted per match on the bridge, so a demoted streamer keeps the matches already granted until they end. The answer also has `mine`: true when the set picked is the asker's own (a playing streamer); the site then grants no watch, and the game sends them into their set to play it.
- A table's streamer may let go the hold of the set current or on deck on their own table (`POST /sets/{set}/hold` with `{"held": false}`, the game's Go now); every other hold stays with the organizers.
- A live set that a table moves on to is called out on Discord and its hold lets go after that table's break (or waits for Go when the break is 0). Replays are never called out.

**Overlays per table.** Every overlay page takes `?stream=N` (1 to 4) for table N, which is the set key `stream` (N = 1) or `streamN`; `?set=stream2` and the like keep working, also on `/overlay/o/{key}/{kind}`. Casters, the set shown, the queue and the director all come from that table. Tables 2 to 4 show only their own item; table 1 with nothing on it shows the first set being played. The overlay data adds `table` and `replay` (`{game}` or null); the scoreboard shows a Replay chip while a replay is on the table.

**Streamer kinds.** An organizer picks the kind when promoting: `stream_only` streams what it is handed and may run Station mode; `plays` is an entrant who also plays. A playing streamer's own sets join the end of their own table's queue by themselves (`queueOwnSets`, run whenever the tournament changes and when the kind becomes `plays`): a set both players are known for, not started (as for a move) and on no table, at most once (`auto_table` keeps the stream it went to). Their table's order is kept: their set waits its turn like any other. The organizers may move or remove it after; it is never queued again. A full queue leaves it to retry. When both fighters are playing streamers, the lower table takes the set. Nothing else moves by itself, and changing a streamer to `stream_only` moves nothing.

**Private set rooms and the queue.** A table is not a room: each set still plays in its own player-hosted set room, bound to its Ember match on the bridge, and only its two fighters may claim it. Set rooms are in no public room list. The way in is the match link (`ember://tournament/open?bridge=<brg>&match=<emt>` or `https://embernetplay.link/m#<brg>/<emt>`), which goes out per player per set: the set-call DM, the page's "Join your match" (own set only) and the hub's own-set button. There is no new token; the link names a match, not a seat.

- `play_url` in a tournament's JSON (`GET /tournaments/{id}`, the organizer routes and the hub's `tournament`) is only on sets whose entries include the reader's Ember ID, or on every playable set for staff (an organizer or a streamer of the event). A signed-out reader gets none. The public page shows Watch only to staff, and only when `BRACKET_SITE_WATCH_LINKS` is on; "Join your match" stays. The bridge connection's own "link holders may watch" setting is not changed by the site.
- Hold rule: every undecided live set queued on any table is held (`start_held`), so it cannot start before its turn. The first queued set of a table with something on it is `on_deck`; every other queued set is `queue_hold`. A set that leaves every queue loses the flags and its hold. When a table moves on to a set with either flag, its hold lets go after that table's break (or waits for Go at break 0). The desk's own holds (neither flag) are left alone.
- Seat (`me.seat`, `GET /hub?match=`): `{event, set, match_id, table (1 to 4), n (0 to 3), place, state, held, release_at}`. On the table now: place 0, `play`. Queued at index i: place i + 1 (every item ahead counts, replays too), `play` when i is 0 (on deck: go in and ready, the hold keeps it from starting), else `wait`. On no table: table, n and place null, `play`. Decided: `done`. The game opens the set room on `play` and keeps a `wait` player in the hub ("You're 2nd in the queue at table 1") until their seat turns `play`. A player can still open their held set room early from My matches; the hold keeps it from starting.
- A table without its streamer (table 2 to 4 whose streamer has not read the hub for 90 seconds, `streamer_here` false) with live sets on it: its players see "Waiting for table N" in place of their place, and the organizers get a Needs-you card "Table N has no streamer: K sets waiting" with Play off stream (`PUT /streams/{n}` keeping only its replays, which lets the sets' holds go) and Move to table M for each other table with its streamer (the move route with `items`: the queued live sets that have not started). Nothing moves or starts by itself. A streamer's game keeps reading the hub every 30 seconds while they are in a set or watching one, so a busy streamer stays present.
- One shared room per table is not built: it would need a room protocol version bump, a room host change and a bridge schema change.
