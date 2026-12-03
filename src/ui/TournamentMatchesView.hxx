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
// Finished: its last game ended. None: no match started.
enum class Flow { None, Asking, WaitingForRoom, Opening, InRoom, Failed, Finished };
Flow FlowOf(netplay::tournament::Phase phase, bool waitingForOpponent);
// Whether this PC is in a room or on its way to one for the match: what a
// cancel would leave. Only then does cancelling leave anything.
inline bool HoldsRoom(Flow flow) { return flow == Flow::Opening || flow == Flow::InRoom; }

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

// The opponent's name for the screen: the name the bridge sent, else the
// fingerprint of their Ember ID (an older bridge, or a player nobody named).
// Named: the first one.
struct OpponentLabel { std::string text; bool named = false; };
OpponentLabel OpponentLabelOf(const netplay::tournament::Assignment& match);

} } }
