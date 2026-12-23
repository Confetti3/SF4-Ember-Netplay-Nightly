# Tournament Mode

Ember runs online USF4 tournaments of its own. An organizer makes the event in
the game or on Ember's bracket site, players sign up with their Discord
account, and Ember plays every set in an Ember room. When a set is called,
both players get a Discord message and a match under **My matches**; each
game's result goes to the bracket by itself, and the bracket moves on.

This guide is for players and for organizers. Everything happens in two
places:

- In the game: **Online play › Tournaments**, with the tabs **My matches**,
  **Bracket**, **Organize** and **Setup**.
- On the bracket site, where players sign up and check in, and anyone can
  follow the bracket. You sign in there with Discord.

## What you need

- Ember with an Ember ID. Ember makes one for you in **Setup**.
- A Discord account. The bracket site knows you by it, and the set calls come
  as Discord messages.
- The same Ember version as your opponent.

Tournaments are in Nightly for now. Installing Nightly, its tournament
service, its bracket site and the old test app are in
[Testing tournaments on Nightly](TOURNAMENT_NIGHTLY.md). Read that first if you
test on Nightly; this guide does not repeat it.

## Setup

Open **Online play › Tournaments**. The first time, it opens **Setup**, titled
**Ready for tournaments**. Each row says **Done**, **Fix** or **Setting up**.
Select a row to fix it, or press the **Fix all** button at the bottom.

![Ready for tournaments: Ember ID, Tournament service, Discord, Network and Linked accounts](../images/guides/tournament/setup.webp)

| Row | What it does |
|---|---|
| **Ember ID** | Select makes your Ember ID on this PC. Nothing to type. A passphrase-protected ID asks for its passphrase. |
| **Tournament service** | Ember's own tournament service is built in. Select trusts it; nothing to type. |
| **Discord** | Says **Not connected** until you connect your Discord account here; then it shows your Discord name. Connect it in this row, not on the Ember ID screen: sign-up on the bracket site and the Discord buttons go by this link. |
| **Network** | Your connection type, for information. |
| **Linked accounts** | Optional. Not needed for Ember's own tournaments. |

Once Setup is done, **Tournaments** opens on **My matches**.

## Sign up

Sign up for an event in either place:

- On the event's page on the bracket site: sign in with Discord, then
  **Sign up**. During check-in the same page has **Check in**, and **Leave**
  takes you out. Once the event is live, **Leave the tournament** drops you out
  (your sets left go to your opponents), and **Forfeit this set** gives one set
  to your opponent while you stay in.
- In the event's Discord channel: the event's message has **Sign up** and
  **Leave** while sign-ups are open, and **Check in** during check-in.

If your Discord account is not connected to your Ember ID yet, the Discord
button tells you to do that first (**Online play › Tournaments › Setup ›
Discord**), then press **Sign up** again. On the site you may sign up first and
connect afterwards, but connect before the start: a player still not linked
when the bracket is made is left out.

When an event has check-in, players who have not checked in by the start are
dropped. Leaving an event once it is live gives every set you have left to
your opponents.

## Play a called set

When an organizer calls your set:

- You get a Discord message, **Your set is called**, with your opponent, the
  format (**First to** N) and the event, and a **Join in Ember** button.
- Ember says on Home that your tournament match is ready, and the match is at
  the top of **My matches** under **Now**.

![Home with a tournament match waiting](../images/guides/integrations/play-button.webp)

Start Ember before you press **Join in Ember**, so the link opens your
running Ember. Without the button, open **Online play › Tournaments › My
matches** and choose **Play** on the match. If you are in another room, Ember
asks you to leave it first.

Some events ask for a ready check in Discord: the message then also has
**I'm ready**. Press it so the organizers see you are there, then **Join in
Ember** once your opponent is there. **Problem** sends a short note to the
organizers, such as "opponent not here" or "cannot connect".

### My matches

![My matches: a winners semifinal under Now with Play, the next match under Coming up](../images/guides/tournament/my-matches.webp)

Your matches are grouped as **Now**, **Coming up** and **Done**. Each shows its
**Event**, **Round**, **Set**, **Seat** (your side in the bracket) and
**Organizer**. Other rows:

- **Paste match link** opens a match link you copied from the bracket site.
- **Refresh** asks the tournament service for your matches again.
- **Tournament room:** *event* opens that event's Tournament hub (below), when
  you take part in an event that has one.
- **Watch this match** shows for a match link that is not yours: you watch it
  from its room, when the organizer allows watchers.

A match the organizer reports by hand says so, and is not played through
Ember. A match whose result is being checked says the organizer is checking
it; there is nothing to do.

### Into the room

After **Play**, Ember finds your set's room by itself: it opens the room, or
joins the one your opponent opened. If your opponent has not pressed Play yet,
you wait for them; you can stay on any screen, and Ember brings you in. If the room does not open,
Ember tries again a few times; then choose **Try again**, and tell your
organizer if it keeps failing.

### The set screen

![Tournament set: both players, the score 0-0, the games of the set and Ready up](../images/guides/tournament/your-set.webp)

The room opens on **Tournament set**: both players with their seat, the
score, **First to** N, the games of the set, the connection, and the chat.

1. Pick your fighter with **Change fighter**. **Set options** has the table's
   options and your controllers.
2. Press **Ready up**. Game N starts when you are both ready and the tournament
   service allows it.
3. Play the game. Its result counts when the game ends, and the next game
   waits for both of you to be ready again.
4. When the set is decided, the screen shows the winner and the score. The
   result is saved with the tournament, and your next set shows under
   **Tournaments**.

The set's rule is always the same: each game's result goes to the tournament
by itself, a player who leaves during a game loses that game, and when
something else goes wrong, the organizer decides.

- **Opponent left**: stay in the room. If they left during a game, that
  game goes to you. They can rejoin and the set goes on; if they do not come
  back, the organizer decides.
- **Result in review by the organizer**: a game ended without a clear result,
  for example after a disconnect. Stay in the room while the organizer
  decides it.
- **You're next on stream**, or your set waits at a stream table. Stay in the
  room; your set starts when the stream is ready for it. You can take Ready
  back meanwhile.
- **Connection.** Direct is best for a tournament set. Relayed works, but
  moves arrive later.

If Ember says your version differs from your opponent's, both of you update
Ember. If it says a game's result could not be saved, tell your organizer the
score.

After the set, the Discord message changes to **Set done**, with the result
and your next set.

### Replays of a set

Every game of a set is saved like any other replay. Under **Replays › Sets**,
a set is one entry: **Watch set** plays its games one after another, **Export
set videos** makes a video of each game, its caption counting the set so far,
and **Save set pack** saves all its games
in one file.

## Tournament hub

An event can have a **Tournament hub**: one place for everyone taking part.
Open it from **My matches** (**Tournament room:** *event*).

- Players see **Your set** with **Go to my set room**, or that no set is
  called for them yet.
- Everyone sees the sets: on stream, on deck, played in their own rooms,
  waiting and done.
- **Stream tables**: up to four, each with a streamer. A streamer plays the
  sets of their table on their stream, and can turn on **Station mode**: the
  game then follows the table by itself, watching each set and playing each
  replay. **Copy OBS link** gives the table's overlay for OBS.
- **Hub chat**: one-line messages of at most 300 characters.

![A player's Tournament hub: Your set with Go to my set room, the people and the stream tables](../images/guides/tournament/hub-player.webp)

![The organizer's hub: Needs you, the people and the stream tables](../images/guides/tournament/hub-organizer.webp)

## Organize

### Get access

Organizing is by invitation while it is new. Under **Organize**:

- **Finish Setup first** shows until **Setup** is done. Organizing needs what
  playing needs.
- **Ask an Ember admin** shows next. Ask in Ember's Discord server; an admin
  makes you a one-time invite on the bracket site. Type it in **Invite code**.
  Ember then says **Tournament Mode is on for your Ember ID.** An invite works
  once.

You can also redeem the invite on the bracket site's desk.

![Organize before you have access: Ask an Ember admin and Invite code](../images/guides/tournament/organize-invite.webp)

### Make an event

![Organize: New tournament, a draft, a live event and Open in browser](../images/guides/tournament/organize.webp)

**Organize** lists your events with their start and state, then **Open in
browser**, which opens the bracket site's desk in your browser (sign in there
with Discord).

Choose **New tournament** and give it a **Title**: that makes the draft. The
rest is saved as you change it, with Left and Right:

![A draft: its Title, then the When, Format and Players rows](../images/guides/tournament/draft.webp)

| Group | Rows |
|---|---|
| When | **Date**, **Start** (your time zone; each player sees it in theirs) |
| Format | **Format**: **Single elimination** or **Double elimination**; **Every set first to** |
| Players | **Most players** (or **No limit**), **Check-in** |
| Publish | **Discord channel**, **Mark planned**, **Open sign-ups**, **Open the event**, **Delete this draft** |

The bracket site's desk has more: Swiss and round robin, rules text shown on
the event's page, seeding, a Discord ready check, and series and leagues.

Announcements always go to the Ember Discord server. To post them in your own
channel too, set the channel on the event's **Discord** tab on the bracket
site's desk; **Discord channel** in the game shows whether one is set.

### Move it through its states

An event goes **Draft**, **Planned**, **Sign-ups open**, **Check-in**,
**Live**, **Finished**, then **Archived**, or **Cancelled**. Open the event
from **Organize**: its **Event** rows show its **State** and who **Signed up**,
and only the moves the site allows now, such as **Mark planned**, **Open
sign-ups**, **Close sign-ups**, **Open check-in**, **Reopen sign-ups**,
**Archive** and **Cancel the tournament**. Each move happens on the bracket
site at once, and players see it. **Share the event** shows a code players can
scan to open the event's page.

**Start the bracket** makes the bracket from who signed up (and checked in,
when check-in is on), and Ember calls the first sets. Players whose Discord is
not connected to an Ember ID are left out.

### Run it: the desk

![The desk of a live event: Needs you, most urgent first, and the live sets](../images/guides/tournament/desk.webp)

While an event is live, **Organize** opens on its desk; Back shows the list.
If you play in the event too, **Organizer desk** under **My matches** and in
**Set options** brings you back to it, and **My set** on the desk takes you to
your own set. The desk has three columns, Left and Right move between them:

- **Needs you**: what waits on you, most urgent first. **Result in review**,
  **Waiting too long**, **Not checked in**, **Not messaged** (the bot could not
  message a player; they still see the match in Ember), **Held** and **No
  Ember ID**. **Nothing needs you** when all is well.
- **Live sets**: the sets being seated or played.
- **Next up**, then **Stream** and **Event**. Select a set in Next up to call
  it: Ember opens its room, seats both players and sends them a Discord
  message.

A set is **Waiting**, **Not ready**, **Playing**, **Needs review**, **Done**
or **Held**. Your own set is marked **Your set**; decide its games only when
your opponent agrees, or ask another organizer to.

Open a set's card to act on it:

![A set's card on the desk: Watch this set, Hold the next game for stream, Add a game won and Fix result](../images/guides/tournament/set-card.webp)

| Row | What it does |
|---|---|
| **Call again** | Calls both players again, on Discord too when the event has a channel. |
| **Hold** / **Let go** | Ember stops playing this set, for example to play it on stream; its result is then entered on the bracket site. Let go hands it back to Ember. |
| **Watch this set** | Joins the set's room as a watcher. |
| **Put on stream** | Makes this the stream set. |
| **Hold the next game for stream** / **Let the next game start** | The players wait at the ready check until you let it start. Nothing is forfeited. |
| **Game N: *player* wins** / **Game N: a draw** | Decides a game that ended without a result. A drawn game scores for nobody and is played again. |
| **Void game N** | Takes a game's result away, for example after a disconnect. It is played again. |
| **Add a game won by *player*** | Records a game played outside Ember, such as a replay both players agreed on. |
| **Fix result** | Change the score or the winner (**Swap the two sides**), **Disqualify** a player, or **Reset the set to play it again**. Nothing changes until you confirm **Save**. |

![Fix result: each side's score, Swap the two sides, Disqualify and Reset the set to play it again](../images/guides/tournament/fix.webp)

### Stream

Put a set on stream from its card, and line up the next ones in the **Stream
queue**. The set **On deck** starts after the **Break between stream sets**
(or at once with **Go now**; with the break **Off** it waits for Go now).

In the Tournament hub you can make players streamers of a stream table, either
**plays too** or **stream only**. If a table's streamer leaves the hub, its
sets wait until you choose, for example **Play off stream**.

On the desk's **Stream** tab, **Add a streamer** picks from your entrants,
the people in the tournament room now and your co-organizers. An account the
event does not know yet (a station PC's second account) goes in by Discord
user ID under **Someone else**.

**OBS setup** on that tab puts the overlays into OBS for you. On the PC with OBS open,
pick the **Stream table**, type the OBS websocket password (Tools, WebSocket
Server Settings, Show Connect Info; tick **Remember** to keep it in this
browser only) and press **Add to OBS**. It makes the scenes Game,
Intermission and Podium if they are missing and adds the Ember overlays to
them; your own scenes stay as they are. Press it again after a change: it
updates the links and never adds a second copy. The list says what it added,
updated, found right or could not do. Add the Game Capture of the game
yourself. Your browser may ask to let the site reach apps on this device:
allow it. If the browser cannot reach OBS, **Download for OBS** gives a
Scene Collection to import in OBS (Scene Collection, Import). The caster dock
still goes in by hand: open **Set up by hand**, copy its link and paste it in
OBS under Docks, Custom Browser Docks. The language, the size and switching
scenes are under **Look and options**.

For OBS on another PC, a streamer's or a caster's, nobody sends a link. In
OBS there add a Custom Browser Dock with the site's address and
`/overlay/dock`. It shows a code. On your desk under **OBS on another PC**
type the code, pick the table and press **Pair**. The code works once, for
10 minutes. The dock then has **Set up OBS on this PC**, the same Add to OBS,
and follows your next events by itself. **Paired OBS** lists them; **Remove**
stops one.

![A streamer's hub: the hub chat, their table's queue and the sets on stream and on deck](../images/guides/tournament/hub-streamer.webp)

### The bracket

![The Bracket tab: Winners above Losers, one set Playing](../images/guides/tournament/bracket-tab.webp)

The **Bracket** tab draws the bracket of the events you organize, **Winners**
above **Losers**, with each set as a card. Rounds are short, such as QF, SF, F,
W 1, L 1, GF and GF2 (the grand final reset). Open a set from its card as on
the desk. With more than one event, **Next event** switches between them.

An **Official** event counts for season points and titles. Ember's staff mark
an event official.

### When things go wrong

- **A player does not show.** Call them again, then hold the set and decide
  it on the bracket site's desk (no-show or disqualify), or use **Fix result**.
- **A game in review.** Decide it on the set's card: a winner, a draw or void.
- **A wrong result.** **Fix result**; the sets after it follow.
- **A player cannot be messaged.** **Not messaged** under Needs you. They still
  find the match under **My matches**.
- **Problem from Discord.** A player's **Problem** note reaches the organizers
  as an alert.
- **The tournament site cannot be reached.** Ember says so; press the row to
  try again.

## The bracket site

The bracket site is Ember's own. On Nightly it is
`https://brackets.ember.fraccie.be`.

- **Home** lists the events open or live and the latest results, and who is
  signed in.
- **An event's page** has the bracket, the rules, and **Sign up**, **Check in**
  and **Leave**; once the event is live, **Forfeit this set** and **Leave the
  tournament**. A player whose set is being played sees **Join your match** there.
  After the event, its report shows the podium and stats.
- **The desk** (`/desk`) is the organizers' page: make, set up and move events,
  the players and their seeding, the sets, the stream, overlays for OBS and the
  Discord channel.
- **Replays**: a public event's sets can be downloaded as set packs, with a
  link that opens each game in Ember.

## Discord messages

The Ember bot posts and sends these:

- **The event's message** in the event's channel: sign-ups and check-in, with
  **Sign up**, **Check in** and **Leave**, the players, who is still missing and
  who was dropped.
- **The feed**: the announcement, a reminder before the start, sets played,
  upsets and the podium.
- **Your set is called**: a private message to each player, with **Join in
  Ember**, **Bracket**, and on some events **I'm ready** and **Problem**.
- **New match link**: your set has a new match; the old link no longer works.
- **Set done**: the result and your next set, with **Bracket**. An old message
  never offers a dead match link.

If the bot cannot message you (for example your Discord blocks messages from
server members), your matches still show under **My matches**.
