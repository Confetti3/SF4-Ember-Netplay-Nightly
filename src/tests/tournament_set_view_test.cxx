// The tournament set screen's rules (src/ui/TournamentSetView.hxx): when it
// shows instead of the room board, the state it names, each fighter's band,
// the game cards and the history the shell keeps, and how its panes lie at
// 1920x1080 and on a Steam Deck. Also what a held set says of its turn on
// stream, and what Leave room says it costs in a set (RoomControls.hxx).
#include "../ui/TournamentSetView.hxx"
#include "../ui/RoomControls.hxx"
#include "../common/Localization.hxx"
#include "test_support.hxx"

#include <cstdio>
#include <string>
#include <utility>

using namespace sf4e;
using namespace sf4e::ui::tournament_set;

namespace {
const std::string EndpointA(64, 'a'), EndpointB(64, 'b'), EndpointC(64, 'c');

room::Member MemberOf(room::MemberId id, const std::string& endpoint, const char* name, int fighter) {
    room::Member m;
    m.id = id; m.connection.user = endpoint; m.name = name; m.fighter = fighter;
    return m;
}

// A room bound to a first-to-2 set: this PC (member 1) is P1, member 2 is P2, both seated.
room::Snapshot BoundRoom() {
    room::Snapshot s;
    s.roomEpoch = 7; s.localMember = 1;
    s.members = {MemberOf(1, EndpointA, "Kurogane", 0), MemberOf(2, EndpointB, "Velvet Fox", 20)};
    s.tournament.matchId = "emt_14"; s.tournament.gamesToWin = 2;
    s.tournament.fighters[0].endpoint = EndpointA; s.tournament.fighters[1].endpoint = EndpointB;
    auto& t = s.tables[room::TournamentTable];
    t.p1 = 1; t.p2 = 2; t.phase = room::TablePhase::Waiting;
    return s;
}

SetView Describe(const room::Snapshot& s, const SetHistory* history = nullptr, std::string state = {},
                 netplay::tournament::Phase phase = netplay::tournament::Phase::InRoom) {
    SetInputs in;
    in.room = &s; in.phase = phase; in.history = history; in.assignmentState = std::move(state);
    return DescribeSet(in);
}

void TestShownOnlyToFighters() {
    auto s = BoundRoom();
    EXPECT(Describe(s).shown);
    // A binding with no endpoints yet names nobody, even a member with none.
    {
        auto blank = s;
        blank.tournament.fighters = {};
        blank.members[0].connection.user.clear();
        EXPECT(!Describe(blank).shown);
    }
    // A watcher, or anyone in an unbound room, keeps the room board.
    s.members.push_back(MemberOf(3, EndpointC, "Mossy Owl", 5));
    s.localMember = 3;
    EXPECT(!Describe(s).shown);
    s.localMember = 1;
    s.tournament = {};
    EXPECT(!Describe(s, nullptr, {}, netplay::tournament::Phase::Idle).shown);
    // A match under way whose room has no binding yet is being seated.
    const auto seating = Describe(s, nullptr, {}, netplay::tournament::Phase::Opening);
    EXPECT(seating.shown && seating.state == State::Seating && !seating.bound && seating.fighterOpen);
    // No room yet: nothing to show.
    s.roomEpoch = 0;
    EXPECT(!Describe(s, nullptr, {}, netplay::tournament::Phase::Claiming).shown);
}

void TestReadyStates() {
    auto s = BoundRoom();
    auto v = Describe(s);
    EXPECT(v.localSlot == 0 && v.members[0] == 1 && v.members[1] == 2 && v.opponentHere);
    EXPECT(v.state == State::ReadyUp && v.readyOffered && v.fighterOpen);
    EXPECT(v.bands[0] == Band::NotReady && v.bands[1] == Band::NotReady);
    auto& t = s.tables[room::TournamentTable];
    t.ready[1] = true;
    v = Describe(s);
    EXPECT(v.state == State::ReadyUp && v.bands[1] == Band::Ready);
    t.ready[1] = false; t.ready[0] = true;
    v = Describe(s);
    EXPECT(v.state == State::Waiting && v.bands[0] == Band::Ready && v.bands[1] == Band::NotReady);
    t.ready[1] = true;
    EXPECT(Describe(s).state == State::Starting);
    t.phase = room::TablePhase::Playing; t.matchGeneration = 1;
    v = Describe(s);
    EXPECT(v.state == State::Playing && !v.fighterOpen && !v.readyOffered && v.bands[0] == Band::Playing);
    // As P2 the slots follow the binding, not the member order.
    s = BoundRoom(); s.localMember = 2;
    v = Describe(s);
    EXPECT(v.localSlot == 1 && v.OpponentSlot() == 0);
}

// Every set queued on a stream table is held, so the hold alone never says
// "next on stream": only the site's seat for this very match does.
void TestHeldSetKnowsItsTurn() {
    auto s = BoundRoom();
    const auto held = [&](const netplay::HubSeat* seat) {
        SetInputs in;
        in.room = &s; in.phase = netplay::tournament::Phase::InRoom; in.heldForStream = true; in.streamSeat = seat;
        return DescribeSet(in);
    };
    auto v = held(nullptr);
    EXPECT(v.heldForStream && v.streamTurn == StreamTurn::Unknown);
    netplay::HubSeat seat;
    seat.state = netplay::HubSeat::State::Play; seat.event = "weekly"; seat.set = "r1-1"; seat.matchId = "emt_14"; seat.table = 2; seat.n = 1; seat.held = true;
    seat.place = 1;
    EXPECT(held(&seat).streamTurn == StreamTurn::Next);
    seat.place = 0;
    EXPECT(held(&seat).streamTurn == StreamTurn::OnTable);
    // Third in table 2's queue: two sets go before it, and it is not next.
    seat.state = netplay::HubSeat::State::Wait; seat.place = 3;
    v = held(&seat);
    EXPECT(v.streamTurn == StreamTurn::Queued && v.streamTable == 2 && v.streamAhead == 2);
    // Held by the organizer on no table, a place the site did not give, or another match's seat: not known.
    seat.table = 0; seat.place = -1; seat.state = netplay::HubSeat::State::Play;
    EXPECT(held(&seat).streamTurn == StreamTurn::Unknown);
    seat.table = 2;
    EXPECT(held(&seat).streamTurn == StreamTurn::Unknown);
    seat.place = 1; seat.matchId = "emt_15";
    EXPECT(held(&seat).streamTurn == StreamTurn::Unknown);
    // No hold, or a game under way: nothing is said of the stream.
    seat.matchId = "emt_14";
    SetInputs free;
    free.room = &s; free.phase = netplay::tournament::Phase::InRoom; free.streamSeat = &seat;
    EXPECT(!DescribeSet(free).heldForStream && DescribeSet(free).streamTurn == StreamTurn::Unknown);
    s.tables[room::TournamentTable].phase = room::TablePhase::Playing;
    EXPECT(!held(&seat).heldForStream && held(&seat).streamTurn == StreamTurn::Unknown);
}

// Leave room states the set's rule: a game left under way goes to the
// opponent, between games nothing is lost, and the set goes on either way.
void TestLeaveStatesTheSetRule() {
    using sf4e::ui::room_controls::LeaveRoomDetail;
    const auto says = [](const std::string& detail, const char* id) { return detail.find(loc::T(id)) != std::string::npos; };
    ui::ShellView v;
    v.room = BoundRoom();
    v.room.members[0].table = 0; v.room.members[0].seat = 0;
    auto& t = v.room.tables[room::TournamentTable];
    const auto between = [&] { const auto d = LeaveRoomDetail(v); return says(d, "room.leave.set_between") && !says(d, "room.leave.set_game") && !says(d, "room.leave.seat"); };
    const auto game = [&] { const auto d = LeaveRoomDetail(v); return says(d, "room.leave.set_game") && !says(d, "room.leave.set_between") && !says(d, "room.leave.active") && !says(d, "room.leave.unresolved"); };
    EXPECT(between());
    t.phase = room::TablePhase::Playing;
    EXPECT(game());
    t.phase = room::TablePhase::Paused;
    EXPECT(game());
    // Both ready: the game is starting, unless its start is held for the stream.
    t.phase = room::TablePhase::Ready;
    EXPECT(game());
    t.streamHold = true;
    EXPECT(between());
    // A room that plays no tournament set keeps its own words.
    v.room.tournament = {}; t.streamHold = false; t.phase = room::TablePhase::Playing;
    auto d = LeaveRoomDetail(v);
    EXPECT(says(d, "room.leave.active") && !says(d, "room.leave.set_game"));
    t.phase = room::TablePhase::Waiting;
    d = LeaveRoomDetail(v);
    EXPECT(says(d, "room.leave.seat") && !says(d, "room.leave.set_between"));
}

void TestSeatingAndLeft() {
    auto s = BoundRoom();
    // The opponent has not come yet: seating, not "left".
    s.members.pop_back(); s.tables[0].p2 = 0; s.tables[0].phase = room::TablePhase::Idle;
    auto v = Describe(s);
    EXPECT(v.state == State::Seating && v.bound && !v.opponentHere && v.bands[1] == Band::Seating);
    // After a game they are gone: left, with their band saying so.
    s.tables[0].score[0] = 1; s.tables[0].matchGeneration = 1;
    v = Describe(s);
    EXPECT(v.state == State::OpponentLeft && v.bands[1] == Band::Left && v.readyOffered);
}

void TestFinishedAndReview() {
    auto s = BoundRoom();
    s.tables[0].score[0] = 1; s.tables[0].score[1] = 1;
    EXPECT(Describe(s, nullptr, "needs_review").state == State::InReview);
    EXPECT(Describe(s, nullptr, "needs_review").bands[1] == Band::Waiting);
    s.tables[0].score[0] = 2;
    auto v = Describe(s, nullptr, "needs_review");
    EXPECT(v.state == State::Won && v.bands[0] == Band::Winner && v.bands[1] == Band::LostSet && !v.fighterOpen && !v.readyOffered);
    s.localMember = 2;
    EXPECT(Describe(s).state == State::Lost);
}

void TestGameCards() {
    auto s = BoundRoom();
    // 0-0, first to 2: game 1 next, game 2 certain, game 3 only if 1-1.
    auto v = Describe(s);
    EXPECT(v.games.size() == 3);
    EXPECT(v.games[0].kind == GameKind::Next && v.games[1].kind == GameKind::Later && v.games[2].kind == GameKind::IfNeeded);
    // 1-0 seen by nobody: game 1 counted, game 2 next, game 3 if needed.
    s.tables[0].score[0] = 1;
    v = Describe(s);
    EXPECT(v.games.size() == 3 && v.games[0].kind == GameKind::Counted && v.games[1].kind == GameKind::Next && v.games[2].kind == GameKind::IfNeeded);
    // 1-1: game 3 decides.
    s.tables[0].score[1] = 1;
    v = Describe(s);
    EXPECT(v.games.size() == 3 && v.games[2].kind == GameKind::Next && v.nextGame == 3);
    // First to 3 at 0-0: games 1 to 3 certain, 4 and 5 if needed.
    s = BoundRoom(); s.tournament.gamesToWin = 3;
    v = Describe(s);
    EXPECT(v.games.size() == 5 && v.games[2].kind == GameKind::Later && v.games[3].kind == GameKind::IfNeeded);
    // A won set lists only the games played.
    s = BoundRoom(); s.tables[0].score[0] = 2;
    EXPECT(Describe(s).games.size() == 2);
}

void TestHistory() {
    auto s = BoundRoom();
    SetHistory h;
    const PingNow direct{Route::Direct, 11}, relay{Route::Relayed, 180};
    h.Observe(s, direct);
    EXPECT(h.MatchId() == "emt_14" && h.Before() == 0 && h.Games().empty());
    // Game 1 starts after a direct measure, ends with P2's win.
    auto& t = s.tables[0];
    t.phase = room::TablePhase::Playing; t.matchGeneration = 4;
    h.Observe(s, relay);  // measured during the game: not the game's
    t.phase = room::TablePhase::Waiting; t.score[1] = 1;
    h.Observe(s, relay);
    EXPECT(h.Games().size() == 1 && h.Games()[0].winnerSlot == 1 && h.Games()[0].ping == direct);
    EXPECT(h.Games()[0].fighters[0] == 0 && h.Games()[0].fighters[1] == 20);
    // Game 2 starts after the relayed measure.
    t.phase = room::TablePhase::Playing; t.matchGeneration = 5;
    h.Observe(s, relay);
    t.phase = room::TablePhase::Waiting; t.score[0] = 1;
    h.Observe(s, relay);
    EXPECT(h.Games().size() == 2 && h.Games()[1].winnerSlot == 0 && h.Games()[1].ping == relay);
    auto v = Describe(s, &h);
    EXPECT(v.games[0].kind == GameKind::Won && v.games[0].winnerSlot == 1 && v.games[1].winnerSlot == 0 && v.games[2].kind == GameKind::Next);
    // A jump this PC did not see starts the count again.
    t.score[0] = 0; t.score[1] = 0;
    h.Observe(s, relay);
    EXPECT(h.Games().empty() && h.Before() == 0);
    // A new match starts a new history; joining at 1-0 counts that game as before.
    auto other = BoundRoom(); other.tournament.matchId = "emt_15"; other.tables[0].score[0] = 1;
    h.Observe(other, direct);
    EXPECT(h.MatchId() == "emt_15" && h.Before() == 1 && h.Games().empty());
    v = Describe(other, &h);
    EXPECT(v.games[0].kind == GameKind::Counted && v.games[1].kind == GameKind::Next);
    // A room with no binding keeps what was seen.
    other.tournament = {};
    h.Observe(other, direct);
    EXPECT(h.MatchId() == "emt_15");
}

void TestVisibleGames() {
    std::vector<GameCard> games;
    for (unsigned i = 1; i <= 9; ++i) games.push_back({i, i <= 5 ? GameKind::Won : i == 6 ? GameKind::Next : GameKind::IfNeeded});
    const auto shown = VisibleGames(games, 5);
    // The current game and the one after it stay in view, with the newest played ones before them.
    EXPECT(shown.size() == 5 && shown.front().number == 3 && shown[3].number == 6 && shown.back().number == 7);
    EXPECT(VisibleGames(games, 9).size() == 9);
    std::vector<GameCard> early(games.begin(), games.end());
    for (auto& g : early) g.kind = g.number == 1 ? GameKind::Next : GameKind::Later;
    EXPECT(VisibleGames(early, 5).front().number == 1);
}

void TestLayout() {
    // 1920x1080 leaves about 1840x880 to the body; a Deck about 1232x620.
    for (const auto size : {std::pair<float, float>{1840, 880}, std::pair<float, float>{1232, 620}}) {
        const auto l = LayoutSet(size.first, size.second);
        EXPECT(l.compact == (size.second < 760));
        // Nothing reaches past the body or overlaps its neighbour.
        EXPECT(l.chat.Right() <= size.first + .5f && l.people.Bottom() <= size.second + .5f);
        EXPECT(l.actions.Bottom() <= size.second + .5f && l.actions.Right() <= l.chat.x);
        EXPECT(l.seats[0].Right() < l.score.x && l.score.Right() < l.seats[1].x && l.seats[1].Right() <= l.chat.x);
        EXPECT(l.state.y >= l.score.Bottom() && l.games.y >= l.state.Bottom() && l.connection.y >= l.games.Bottom());
        EXPECT(l.connection.Right() < l.actions.x);
        // Room left for the actions: Ready, Change fighter, Set options and the fighter box.
        EXPECT(l.actions.h >= 160 && l.connection.w >= 300);
        EXPECT(l.gameCards >= 3 && l.gameCards <= 5);
    }
    // A narrow screen has no side column.
    const auto narrow = LayoutSet(860, 700);
    EXPECT(narrow.chat.w == 0 && narrow.actions.Right() <= 860.5f);
    // A small window or a large interface scale (1280x720 at 200 %, 640x720 at 150 %) stacks the seats and the
    // panes under each other, each still wide enough for a seat's words, and the body scrolls to its height.
    for (const auto size : {std::pair<float, float>{640, 250}, std::pair<float, float>{427, 380}}) {
        const auto l = LayoutSet(size.first, size.second, 180);
        EXPECT(l.stacked && !l.pictures && l.chat.w == 0);
        EXPECT(l.seats[0].w >= 280 && l.seats[1].y >= l.seats[0].Bottom() && l.score.x >= l.seats[0].Right());
        EXPECT(l.state.h >= 180 && l.state.y >= l.score.Bottom() && l.games.y >= l.state.Bottom());
        EXPECT(l.actions.y >= l.games.Bottom() && l.connection.y >= l.actions.Bottom() && l.connection.Right() <= size.first + .5f);
        EXPECT(l.height >= l.connection.Bottom() && l.gameCards >= 1 && size.first / l.gameCards >= 140);
    }
    // The state line grows with its words.
    EXPECT(LayoutSet(1840, 880, 200).state.h == 200 && LayoutSet(1840, 880).state.h == 120);
}
}

int main() {
    TestShownOnlyToFighters();
    TestReadyStates();
    TestHeldSetKnowsItsTurn();
    TestLeaveStatesTheSetRule();
    TestSeatingAndLeft();
    TestFinishedAndReview();
    TestGameCards();
    TestHistory();
    TestVisibleGames();
    TestLayout();
    if (TEST_FAILURES()) std::printf("%d failure(s)\n", TEST_FAILURES());
    else std::printf("TournamentSetView tests passed\n");
    return TEST_EXIT_CODE();
}
