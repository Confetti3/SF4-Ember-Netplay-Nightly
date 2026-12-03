#pragma once
#include <cstddef>
#include <cstdint>
#include <string>
#include <utility>
#include <vector>

namespace sf4e { namespace netplay {
// The player's Ember identity and linked accounts as the helper last reported
// them. Public values only: no key, passphrase or bridge token reaches it, so
// it is copied freely into snapshots and the overlay.
// A trusted service. A built-in one comes with this build of Ember: the
// player trusts it without approving it, and can still remove it. It stays
// dormant, out of the player's services, until they use it (active).
struct IdentityBridge { std::string id, origin, name; bool builtin = false, active = false; };
struct IdentityConnection { std::string id, name; };
// A linked account (id is the link) or a claim waiting for approval (id is the claim).
struct IdentityLink { std::string id, connection, provider, account; };
// An account connected on a sign-in service: its user ID (empty when none),
// name and when it connected, in seconds; each sign-in connects it anew.
struct IdentityAccount {
    std::string user, name;
    std::uint64_t connectedAt = 0;
    // Connected after `before`: another account, or the same one again (a
    // service sending no time reads 0 throughout, so that waits out its deadline).
    bool ConnectedSince(const IdentityAccount& before) const {
        return !user.empty() && (user != before.user || connectedAt != before.connectedAt);
    }
};
// The tournament desk on the bracket site: one of the organizer's
// tournaments, and one set of it with what the desk shows of it (state: the
// helper's desk_state). A set's games are what the desk can decide or void;
// revision is what a decision names. startsAt 0 and cap 0 are not set;
// webhook: a Discord channel is set.
struct DeskEvent {
    // `status`: the bracket site's state; `actions`: the moves it allows now.
    std::string id, title, status;
    std::uint64_t startsAt = 0, signedUp = 0, cap = 0;
    int gamesToWin = 2;
    // Double elimination (losers rounds, grand final) or single; official is
    // set by Ember's staff, and absent on a community event.
    bool doubleElimination = false, official = false;
    bool checkIn = false, webhook = false;
    std::vector<std::string> actions;
};
struct DeskGame { std::string attempt, outcome, state; };
struct DeskSet {
    std::string id, roundLabel, state, matchId, revision;
    std::string players[2];
    int score[2] = {0, 0};
    int round = 0;
    bool held = false, scored = false;
    std::vector<DeskGame> games;
    // Where in its round, from 0 (-1 unknown); each player's seed (0 none),
    // check-in, whether they play without an Ember ID, and latest fighter code.
    int position = -1;
    int seeds[2] = {0, 0};
    bool checkedIn[2] = {false, false}, test[2] = {false, false};
    std::string characters[2];
    // Each game so far by the slot that won it, 2 for one in review.
    std::vector<int> results;
    // When both players were known (Unix seconds, 0 unknown); why it was given away.
    std::uint64_t openSince = 0;
    std::string forfeit;
    // The latest game's connection as the players' games measured it: relayed
    // on either side, and the longer round trip; 0 when no game said.
    unsigned linkRttMs = 0;
    bool linkRelayed = false;
    // Its match's next game is held on the bridge for the stream; the stream's
    // next set (held by itself), and when its hold lets go (Unix seconds, 0 none).
    bool startHeld = false, onDeck = false;
    std::uint64_t releaseAt = 0;
    // Each side's Ember ID (empty while unknown), which a fix by hand names.
    std::string entries[2];
};
// A reason the site gives for a set to look at now (`attention`): review,
// waiting, held or not_reached, since when, and who was not reached.
struct DeskNeed { std::string set, reason; std::uint64_t since = 0; std::vector<std::string> names; };
// A played set's Discord messages and Ready, per player in entries order.
struct DeskMessages { std::string set; std::string dm[2]; bool ready[2] = {false, false}; };
// The tournament the desk shows: its header, side panes and what needs the
// organizer. `attention`: the site answered for what needs them.
// The next stream set, held in its room until the set on stream ends
// (back-to-back stream sets): whether each player is in the room and ready,
// the break after the set on stream before it starts by itself (0 is off:
// only Go now starts it), and when it starts (Unix seconds, 0 while the set
// on stream is still played).
// The stream's next set: who is ready in its room, the break the organizer
// set after the set on stream (0: wait for Go), and when it starts (0 not yet known).
struct DeskOnDeck {
    std::string set;
    bool ready[2] = {false, false};
    unsigned breakSeconds = 60;
    std::uint64_t startsAt = 0;
};
struct DeskBoard {
    std::string event, title, state, format, streamSet;
    int rounds = 0, gamesToWin = 2;
    std::uint64_t entrants = 0, checkedIn = 0;
    bool checkIn = false, attention = false;
    std::vector<std::string> streamQueue, unlinked, notCheckedIn;
    std::vector<DeskNeed> needs;
    std::vector<DeskMessages> messages;
    std::vector<std::pair<std::string, std::uint64_t>> done;
    int waitingMinutes = 0;
    DeskOnDeck onDeck;
};
// Whether the site takes organizers by invitation, and whether this
// player redeemed one.
struct DeskAccess { bool known = false, inviteOnly = false, allowed = true; };
struct IdentityView {
    // A status has arrived from the helper.
    bool known = false;
    // disabled, creating, locked, ready, unavailable or recovery_required.
    std::string state, reason, emberId, fingerprint, backend;
    bool passphraseRequired = false;
    std::vector<IdentityBridge> bridges;
    // Services the player removed: never trusted again by themselves.
    std::vector<std::string> removedBridges;
    // The bridge last inspected or listed, with the connections it offers,
    // whether it offers Discord sign-in, and whether a connected Discord
    // account can be read and disconnected there (with or without sign-in).
    IdentityBridge inspected;
    std::vector<IdentityConnection> connections;
    bool inspectedDiscord = false, inspectedDiscordAccounts = false;
    // The bracket site it names for the tournament desk, empty when none.
    std::string inspectedDesk;
    // The Discord account connected on the bridge last asked; empty when none.
    std::string discordUser, discordName;
    std::uint64_t discordConnectedAt = 0;
    IdentityAccount Discord() const { return {discordUser, discordName, discordConnectedAt}; }
    // Links and pending claims on the bridge last listed.
    std::vector<IdentityLink> links, pending;
    // The last answer: which request, what it did, and a stable failure code.
    std::uint64_t requestId = 0;
    std::string op, failure;
    bool ok = false;
    // A checked backup: the ID it holds and what restoring it would do.
    std::string previewEmberId, previewFingerprint;
    bool previewSame = false, previewReplaces = false;
    // The fingerprint the bridge recorded for the last claim, and the last backup written.
    std::string claimFingerprint, exportPath;
    // The desk's last reads: the organizer's events, and the sets of deskEvent.
    std::vector<DeskEvent> deskEvents;
    std::string deskEvent;
    std::vector<DeskSet> deskSets;
DeskBoard deskBoard;
    // Tournament Mode on the site: known once the desk was read.
    DeskAccess deskAccess;
    // The tournament the last desk action made, by ID.
    std::string deskMade;
};
} }
