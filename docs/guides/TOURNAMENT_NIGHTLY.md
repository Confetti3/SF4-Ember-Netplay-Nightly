# Testing tournaments on Nightly

Tournament mode is part of Nightly now. To test it you play the normal Nightly
build, with your Ember ID. No separate test app is needed.

## Get Nightly

Use one of these:

- The [Ember games launcher](https://github.com/FRaccie/ember-games-launcher/releases),
  with Nightly.
- The Nightly zip from the
  [Nightly releases](https://github.com/Confetti3/SF4-Ember-Netplay-Nightly/releases).
- An Ember you already have: **Help & about › Update channel › Nightly**,
  then **Check for updates** (see [Updating](USER_NETPLAY.md)).

Nightly is a daily test build. In rooms you meet only other Nightly players.

## Set up tournaments

1. In Ember, open **Online play › Tournaments**. The first time, it opens
   **Setup**.
   If you used Ember Tournament Test and have no Ember ID from Stable or
   Nightly, restore the test app's ID first (see
   [The old Ember Tournament Test app](#the-old-ember-tournament-test-app)),
   then come back here.
2. Select each row until it is done, or press the **Fix all** button shown
   at the bottom:
   - **Ember ID** says **Fix** until Select makes your Ember ID on this PC,
     then **Done**. Nightly uses the same Ember ID as Stable on this PC, so if
     you already have one it says **Done** at once. If your Ember ID is
     protected by a passphrase, it says **Fix** until you enter it.
   - **Tournament service** says **Fix** until Select trusts Ember's own
     tournament service, then **Done**: this is your check that you are on
     Nightly, whose tournament service is `https://ember-bridge.fraccie.be`.
   - **Discord** says **Not connected** until you link your Discord account
     to the tournament service; it then shows your Discord name. Link it here,
     not on the Ember ID screen: the bracket site signs you up for events by
     this link.

Only tournaments use that service. Your Ember ID, public rooms, points and
friends stay on Nightly's usual service, as for every Nightly player.

Once Setup is done, **Tournaments** opens on **My matches**. **Organize** is
for running events. It is by invitation while it is new: ask an Ember admin in
Ember's Discord server, then type the invite in **Invite code**. Brackets for
test events are on `https://brackets.ember.fraccie.be`, where you sign in with
Discord.

How signing up, playing a set and running an event work is in
[Tournament Mode](TOURNAMENT_MODE.md).

## Start Nightly before you use a link

The bracket site, the tournament service and the Discord bot send `ember:`
links, such as **Join** and **Play**. An `ember:` link opens whichever Ember
was started last on that PC. So start your Nightly once before you use one;
if you also have Stable, a link opened after starting Stable goes to Stable.

## The old Ember Tournament Test app

Earlier tests used a separate app, **Ember Tournament Test**, with its own
`ember-test:` links. Those links are no longer sent, and old ones do not open
Nightly. Once your Nightly shows tournaments you can remove the app. It keeps
its data in three folders, which are not moved to Nightly by themselves:

- `%APPDATA%\sf4e-tournament-test`: settings, logs, your replays (in
  `replays`) and Ember ID backups (in `identity-backups`).
- `%LOCALAPPDATA%\sf4e-tournament-test`: replays still waiting to be sent.
- `%LOCALAPPDATA%\Ember Tournament Test`: the test app's Ember ID.

Before you delete them, keep what you want:

- **Replays:** copy the files in `%APPDATA%\sf4e-tournament-test\replays` into
  `%APPDATA%\sf4e\replays`.
- **The test app's Ember ID:** only if you had no Ember ID before Setup, and
  do it before you select **Ember ID** in Setup. Nightly shares its Ember ID
  with Stable on this PC, and restoring the test app's ID moves that one
  aside: sites linked to it no longer know you. If you already have an Ember
  ID, keep it and skip this (you can first save a backup of your own ID the
  same way). If Setup already made one, restoring moves it and its Discord
  link aside, so link Discord again in Setup afterwards.
  1. In the test app, open **Online play › Ember ID › Backup and restore**.
     Type a passphrase in **Backup passphrase** and again in
     **Repeat passphrase**, then choose **Save backup**. **Last backup** shows
     where the file is; copy it somewhere outside the test app's folders.
  2. On Nightly, open the same screen. Copy the backup file's path (in
     Explorer, hold Shift, right-click the file, **Copy as path**) and choose
     **Paste backup path**. Type the passphrase in **Backup passphrase**.
  3. Choose **Check backup**. It shows the Ember ID inside. Then choose
     **Restore this ID**.

Then delete the app's folder and the three folders above.

## Something went wrong

Save the logs as in [Saving logs](SAVING_LOGS.md) and send them with a short
note of what you did and what happened.

## For developers

The desk's own logic has unit tests in Node 22
(`node --test server/ember/bridge/desk/test/sets.test.js`). Two games playing a
match of a local test bridge, with nobody at either game, is the tournament
self-test (docs/design/TOURNAMENT_SELFTEST.md).
