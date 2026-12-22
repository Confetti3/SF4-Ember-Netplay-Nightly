# Testing tournaments on Nightly

Tournament mode is part of Nightly now. To test it you play the normal Nightly
build, signed in with your Ember ID. No separate test app is needed.

## Get Nightly

Use one of these:

- The Ember games launcher, with the Nightly channel.
- The Nightly zip from the
  [Nightly releases](https://github.com/Confetti3/SF4-Ember-Netplay-Nightly/releases).
- An Ember you already have: **Help & about › Update channel › Nightly**,
  then **Check for updates** (see [Updating](USER_NETPLAY.md)).

Nightly is a daily test build. In rooms you meet only other Nightly players.

## Sign in

1. In Ember, open **Online play › Ember ID** and sign in.
2. Open **Online play › Ember ID › Linked accounts**. It lists
   **Ember bridge (nightly)**: that is Nightly's tournament service,
   `https://ember-bridge.fraccie.be`. If it is not there, your Ember is not
   Nightly yet.

Only tournaments use that service. Your Ember ID, public rooms, points and
friends stay on Nightly's usual service, as for every Nightly player.

## Start Nightly before you use a link

The bracket site, the tournament service and the Discord bot send `ember:`
links, such as **Join** and **Play**. An `ember:` link opens whichever Ember
was started last on that PC. So start your Nightly once before you use one;
if you also have Stable, a link opened after Stable goes to Stable.

Brackets for test events are on `https://brackets.ember.fraccie.be`. Running
an event, from the desk to the reported scores, is in
[Running a tournament with Ember](TOURNAMENT_MODE.md).

## The old Ember Tournament Test app

Earlier tests used a separate app, **Ember Tournament Test**, with its own
settings folder (`sf4e-tournament-test` in AppData) and its own `ember-test:`
links. Once your Nightly shows tournaments you can remove it: delete its
folder and that settings folder.

The Ember ID you made in the test app does not carry over. Sign in on Nightly
as above. The test app's `ember-test:` links are no longer sent, and old ones
do not open Nightly.

## Something went wrong

Save the logs as in [Saving logs](SAVING_LOGS.md) and send them with a short
note of what you did and what happened.

## For developers

The desk's own logic has unit tests in Node 22
(`node --test server/ember/bridge/desk/test/sets.test.js`). Two games playing a
match of a local test bridge, with nobody at either game, is the tournament
self-test (docs/design/TOURNAMENT_SELFTEST.md).
