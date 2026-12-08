// What the organizer desk shows (reports/tourn-room-mockups/organizer-desk.html),
// worked out from the desk's last read with no drawing: what needs the
// organizer most urgent first, the sets under way and the step each is at,
// what to call next and what each later set waits for, the mini bracket's
// boxes, and the header's progress. TournamentDeskScreen draws it and
// IdentityPanel::DeskRows orders its rows by it, so the pad moves as drawn.
#pragma once

#include "../netplay/IdentityView.hxx"
#include <cstdint>
#include <functional>
#include <map>
#include <set>
#include <string>
#include <vector>

namespace sf4e { namespace ui { namespace desk_board {

// "Set 14": a set's number on the desk, its place in the site's list from 1; 0 unknown.
int SetNumber(const std::vector<netplay::DeskSet>& sets, const std::string& id);
const netplay::DeskSet* FindSet(const std::vector<netplay::DeskSet>& sets, const std::string& id);
// Whether the set `id` waits on a stream hold (start_held) and is not decided: Go now lets it go.
bool StartHeld(const std::vector<netplay::DeskSet>& sets, const std::string& id);

// What needs the organizer, in the order they are shown (decided 2 December:
// a result in review first, then who has not checked in, a set waiting too
// long, a player the bot could not message, a held set, and a sign-up with no
// Ember ID). `since`: Unix seconds it has waited from, 0 unknown.
enum class NeedKind { Review, NotCheckedIn, Waiting, NotReached, Held, NoEmberId };
struct Need {
    NeedKind kind = NeedKind::Review;
    std::string set;                  // empty for a need about entrants
    std::uint64_t since = 0;
    std::vector<std::string> names;   // who, for a need about players
};
std::vector<Need> Needs(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets);
// A need's row on the desk: "dk-need:<kind>" and its set when it has one.
std::string NeedRowId(const Need& need);

// A set under way: its players being seated, a Ready check in Discord, both
// ready at their table with no game decided yet, or a game being played
// (`game` from 1).
enum class LiveStep { Seating, ReadyCheck, BothReady, Playing };
struct Live { const netplay::DeskSet* set = nullptr; LiveStep step = LiveStep::Seating; int game = 0; bool onStream = false; };
std::vector<Live> LiveSets(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets);
// A played set's Discord messages, or none.
const netplay::DeskMessages* MessagesOf(const netplay::DeskBoard& board, const std::string& set);

// Both players of a set became ready at their table (DeskSet::readyAt): the
// sets a read newly says so of, for a toast. `hears` picks the sets the asker
// is told of. `told` keeps each event's sets and matches already seen, so a
// set is said at most once per match. One that became ready more than
// ReadyNewsSeconds before `now` (Unix seconds) is old news: seen, not said,
// so nothing is told late to someone who was away, changed role or table.
using ReadyTold = std::map<std::string, std::set<std::string>>;
constexpr std::uint64_t ReadyNewsSeconds = 60;
std::vector<const netplay::DeskSet*> NewlyReady(const std::string& event, const std::vector<netplay::DeskSet>& sets,
    const std::function<bool(const netplay::DeskSet&)>& hears, ReadyTold& told, std::uint64_t now);
// The same for whoever the reads are for: an organizer hears of every set of
// their event (the hub's read, and the desk's own once the site answered what
// needs its organizers), a streamer of the sets on their own table, a player
// or a viewer of none.
std::vector<const netplay::DeskSet*> ReadyNews(const netplay::IdentityView& identity, ReadyTold& told, std::uint64_t now);
// Whether the live set `set` is on the stream table `n`: on it now, on deck or in its queue.
bool OnTable(const netplay::Hub& hub, int n, const std::string& set);

// What to call next: sets ready to be called, then later ones with the sets
// they wait for (by number).
struct Next { const netplay::DeskSet* set = nullptr; bool callable = false; std::vector<int> waitsFor; };
std::vector<Next> UpNext(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets);
// The sets whose winner or loser fills `set` in the bracket (bracket.ts winnerTo, loserTo).
std::vector<const netplay::DeskSet*> Feeders(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets, const netplay::DeskSet& set);

// The mini bracket: the rounds still being played as columns, each set a box.
enum class BoxState { Done, Live, Late, Review, Blocked, Ready, Waits };
struct Box { const netplay::DeskSet* set = nullptr; int number = 0; BoxState state = BoxState::Waits; bool onStream = false; };
struct Column { int round = 0; std::vector<Box> boxes; };
struct MiniBracket { std::vector<Column> columns; std::vector<int> doneRounds; int doneSets = 0; };
MiniBracket Bracket(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets, std::size_t mostColumns);
// The bracket's winners rounds and whether it is double elimination, from the board, else the sets.
int Rounds(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets);
bool DoubleElimination(const netplay::DeskBoard& board, const std::vector<netplay::DeskSet>& sets);
// "W SF", "L R2", "GF": a round's short name for a mini bracket column.
std::string ShortRound(int round, int rounds, bool doubleElimination);

struct Progress { int done = 0, total = 0; std::vector<std::string> now; };
// How far the event is: sets decided of all, and the rounds being played now.
Progress ProgressOf(const std::vector<netplay::DeskSet>& sets);

// Which pane a set's own row is in: 1 Live sets, 2 Up next, -1 none (a decided
// set). What needs the organizer has rows of its own in Needs you (0).
int PaneOf(const netplay::DeskSet& set);

} } }
