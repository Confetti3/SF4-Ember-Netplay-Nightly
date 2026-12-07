#pragma once
// The player's tournament set screen (reports/tourn-room-mockups/player-set.html)
// as data: which state the set is in, each fighter's band, the games and how
// the screen's panes lie. It shows instead of the room board when the room is
// bound to a match this PC plays in (ShowsSetScreen), and is drawn by
// ApplicationShell::DrawTournamentSet (TournamentSetScreen.cxx) from the rows
// TournamentSetRows builds (TournamentSetRows.cxx). Nothing here touches ImGui,
// so the rules are tested on their own (tournament_set_view_test.cxx).
#include "../netplay/TournamentHub.hxx"
#include "../netplay/TournamentPlay.hxx"
#include "../session/RoomModel.hxx"
#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace ui { namespace tournament_set {

// How this PC reaches the opponent, as last measured: Gone when they are not
// in the room.
enum class Route : std::uint8_t { Unknown, Measuring, Direct, Relayed, Gone };
struct PingNow {
    Route route = Route::Unknown;
    unsigned ms = 0;
    bool operator==(const PingNow& o) const { return route == o.route && ms == o.ms; }
};

// A counted game as this PC saw it end: who won, by slot, the fighters by
// slot (-1 unknown), and the route and ping measured last before it started
// (the helper measures nothing during a game).
struct PlayedGame {
    int winnerSlot = -1;
    std::array<int, 2> fighters = {-1, -1};
    PingNow ping;
};

// The set's games as this PC watched them, kept by the shell every frame
// (shown or hidden) from the bound table's score. A game counted before this
// PC saw the set (it joined late, or a set carried on from an earlier room)
// is only counted, with no winner order: Before().
class SetHistory {
public:
    // `ping` is the route and ping to the opponent this frame.
    void Observe(const room::Snapshot& room, const PingNow& ping);
    const std::vector<PlayedGame>& Games() const { return games_; }
    unsigned Before() const { return before_; }
    const std::string& MatchId() const { return matchId_; }
private:
    void Restart(const room::Snapshot& room);
    std::string matchId_;
    std::array<std::uint32_t, 2> score_ = {};
    unsigned before_ = 0;
    std::vector<PlayedGame> games_;
    // The game under way: its generation, fighters and the ping before it.
    std::uint64_t playing_ = 0;
    PlayedGame starting_;
    PingNow lastPing_;
};

enum class State : std::uint8_t { Seating, ReadyUp, Waiting, Starting, Playing, InReview, OpponentLeft, Won, Lost };
enum class Band : std::uint8_t { Seating, NotReady, Ready, Playing, Waiting, Winner, LostSet, Left };
enum class GameKind : std::uint8_t { Won, Counted, Playing, Next, Later, IfNeeded };
// Where a set whose start is held stands at the stream tables, by the site's
// word: on a table now (it starts after the table's break), next on one,
// later in a table's queue, or not known (no answer, or held on no table).
enum class StreamTurn : std::uint8_t { Unknown, OnTable, Next, Queued };

struct GameCard {
    unsigned number = 0;
    GameKind kind = GameKind::Next;
    int winnerSlot = -1;
    std::array<int, 2> fighters = {-1, -1};
    PingNow ping;
};

// What the screen reads, beyond the room: the match being played
// (netplay::tournament::Status), the bridge's state for it from the last
// assignment list ("" when the list does not have it), and the history.
struct SetInputs {
    const room::Snapshot* room = nullptr;
    netplay::tournament::Phase phase = netplay::tournament::Phase::Idle;
    bool waitingForPermit = false;
    // The set's next game is held: for the stream, or by the organizer.
    bool heldForStream = false;
    // Where the site says the held set stands, asked during this hold
    // (IdentityPanel::HeldSeat); null without an answer.
    const netplay::HubSeat* streamSeat = nullptr;
    std::string assignmentState;
    const SetHistory* history = nullptr;
};

struct SetView {
    // A fighter of the match this room plays, or a match under way whose
    // room has no binding yet: the set screen shows instead of the board.
    bool shown = false;
    State state = State::Seating;
    int localSlot = -1;
    // Each slot's member in the room (0: not in it).
    std::array<room::MemberId, 2> members = {};
    std::array<Band, 2> bands = {Band::Seating, Band::Seating};
    std::array<std::uint32_t, 2> score = {};
    unsigned gamesToWin = 0, nextGame = 1;
    // Seating's steps: the room is bound to the match, the opponent is in it.
    bool bound = false, opponentHere = false;
    std::vector<GameCard> games;
    // Ready (or Cancel ready) is offered, and the fighter can be changed.
    bool readyOffered = false, fighterOpen = false;
    // Its next game is held: said instead of the ready check, by where the
    // set stands at the stream tables. `streamTable` 1..4 and `streamAhead`,
    // the sets before it in that table's queue, only when Queued.
    bool heldForStream = false;
    StreamTurn streamTurn = StreamTurn::Unknown;
    int streamTable = 0, streamAhead = 0;
    int OpponentSlot() const { return localSlot < 0 ? -1 : 1 - localSlot; }
};

// Whether `room` is bound to a match its local member fights in.
bool BoundFighter(const room::Snapshot& room);
SetView DescribeSet(const SetInputs& in);

// The games a screen with room for `limit` cards shows: the newest played
// ones, the one under way or next, and what follows while there is room.
std::vector<GameCard> VisibleGames(const std::vector<GameCard>& games, std::size_t limit);

// The screen's panes in logical pixels (scale 1), from its top left corner:
// the versus row (two seats and the score between), the state line, the
// game cards, Connection and Your set under them, and the side column of
// Chat over the people in the set. Compact: a short screen (Steam Deck
// 1280x800 and the like) with smaller seats and cards.
struct Rect {
    float x = 0, y = 0, w = 0, h = 0;
    float Right() const { return x + w; }
    float Bottom() const { return y + h; }
};
// Stacked: a screen too narrow for the seats side by side (a small window, a
// large interface scale) puts P2 under P1 with the score beside both, and
// Connection under Your set; then the panes may run past `height`, and the
// body scrolls to `height` of the layout. Pictures: the seats have room for
// the fighter's picture. `stateH` is the state line's measured height (its
// words wrap), 0 for the usual.
struct SetLayout {
    bool compact = false, stacked = false, pictures = true;
    Rect seats[2], score, state, games, connection, actions, chat, people;
    std::size_t gameCards = 3;
    float height = 0;
};
SetLayout LayoutSet(float width, float height, float stateH = 0);

} } }
