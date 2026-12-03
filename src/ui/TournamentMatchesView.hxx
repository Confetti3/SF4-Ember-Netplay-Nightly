// My matches (reports/tourn-room-mockups/my-matches.html) as data: where
// the match the player started stands between pressing Play and sitting in
// its room, what is known of the opponent, and which of the player's
// matches are now, coming up or done. No ImGui: IdentityMatches.cxx builds
// the rows from it and TournamentMatchesScreen.cxx draws them.
#pragma once

#include "../netplay/TournamentStatus.hxx"
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace ui { namespace tournament_matches {

// Where the match the player started stands. Asking: the tournament service
// is asked which room the set uses. WaitingForRoom: the opponent's game is to
// open it, and they have not pressed Play. Opening: this game opens the room
// or joins the one the opponent opened. InRoom: in the set's room (the set
// screen). Failed: it stopped, for the reason Status::reason names.
// Finished: its last game ended. None: no match started. Once the bridge has
// said who opens the room (Status::roomStep), Opening is Hosting (this game
// opens it), Joining (it joins the opponent's) or Replacing (the opponent's
// room is gone and this game opens a new one).
enum class Flow { None, Asking, WaitingForRoom, Opening, Hosting, Joining, Replacing, InRoom, Failed, Finished };
Flow FlowOf(netplay::tournament::Phase phase, bool waitingForOpponent,
    netplay::tournament::RoomStep step = netplay::tournament::RoomStep::None);
// Whether this PC is in a room or on its way to one for the match: what a
// cancel would leave. Only then does cancelling leave anything.
inline bool HoldsRoom(Flow flow) {
    return flow == Flow::Opening || flow == Flow::Hosting || flow == Flow::Joining || flow == Flow::Replacing || flow == Flow::InRoom;
}

// What the player knows of the opponent. Waiting: they pressed Play and wait
// for this player (the bridge has the room claimed, and not by this PC).
// NotYet: they have not pressed Play. Here: in the set's room with this
// player. Playing: the bridge says a game is under way. Unknown otherwise.
enum class Opponent { Unknown, NotYet, Waiting, Here, Playing };
// `flow` is this PC's for this match (None when it plays another or none).
Opponent OpponentOf(const netplay::tournament::Assignment& match, Flow flow, bool waitingForOpponent);

// The player's matches in the order the screen shows them. Now: the one this
// PC plays, then those it can play now or that are under way (running,
// awaiting reports, in review). Coming: not over, but nothing to start yet
// (not created for play, or entered by the organizer). Done: over, or
// expired by this PC's clock. The bridge's order is kept within each.
struct Sorted { std::vector<std::size_t> now, coming, done; };
Sorted SortMatches(const std::vector<netplay::tournament::Assignment>& items, std::uint64_t unixNow, const std::string& current);

// The matches to tell the player of: those playable now, in the bridge's
// order, except the one this PC already plays (`current`), whose own steps say it.
std::vector<std::size_t> ReadyToTell(const std::vector<netplay::tournament::Assignment>& items, std::uint64_t unixNow, const std::string& current);

// Whether the match `matchId` (a desk set's Ember match) is this player's
// own: one of their assignments, the match of the room they are in, or the
// one this PC plays. An organizer who also plays sees and decides it with
// that said (gap 15).
bool OwnMatch(const std::string& matchId, const std::vector<netplay::tournament::Assignment>& mine, const std::string& roomMatch,
    const std::string& playing);

// Whether the assigned matches are read on their timer on this screen: on
// every screen but those choosing the service they are read from (the Ember
// ID, its backup, Linked accounts and Connect Discord), where the service may
// change under the read. `identityScreen`: one of the Ember ID panel's
// screens; `tournamentScreen`: one of its tournament screens (My matches,
// Bracket, Organize, Setup and the desk).
inline bool ReadsOnTimer(bool identityScreen, bool tournamentScreen) { return !identityScreen || tournamentScreen; }

// The opponent's name for the screen: the name the bridge sent, else the
// fingerprint of their Ember ID (an older bridge, or a player nobody named).
// Named: the first one.
struct OpponentLabel { std::string text; bool named = false; };
OpponentLabel OpponentLabelOf(const netplay::tournament::Assignment& match);
// "Winners semifinal vs Velvet Fox": the round, else Match, and the opponent.
std::string VersusLine(const netplay::tournament::Assignment& match);
// "Ember Winter Cup #4 · Organizer: Taelman": what the bridge named of the
// event and its organizer, empty when it named neither.
std::string EventLine(const netplay::tournament::Assignment& match);
// "The room did not open. Trying again (2 of 4)": while a match is under way
// and its room failed to open, which try the runtime is on. Empty otherwise;
// out of tries the match is Failed with RoomNotOpenedReason instead.
std::string RetryLine(const netplay::tournament::Status& status);

} } }
