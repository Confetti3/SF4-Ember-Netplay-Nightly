// The organizer desk's model (src/ui/TournamentDeskBoard.hxx): what needs the
// organizer in the decided order, the step each live set is at, what to call
// next and what later sets wait for, the mini bracket's boxes and the progress.
#include "../ui/TournamentDeskBoard.hxx"
#include "../common/Localization.hxx"
#include "test_support.hxx"

#include <cstdio>
#include <string>
#include <vector>

using namespace sf4e;
using namespace sf4e::ui::desk_board;
using netplay::DeskBoard;
using netplay::DeskSet;

namespace {
DeskSet Set(const char* id, int round, int position, const char* state) {
    DeskSet s;
    s.id = id; s.round = round; s.position = position; s.state = state;
    s.players[0] = std::string(id) + "a"; s.players[1] = std::string(id) + "b";
    return s;
}

// A double elimination bracket of 4: winners r1-1, r1-2, r2-1; losers l1-1, l2-1; grand final r3-1.
std::vector<DeskSet> Four() {
    return {Set("r1-1", 1, 0, "done"), Set("r1-2", 1, 1, "playing"), Set("l1-1", -1, 0, "not_ready"),
            Set("r2-1", 2, 0, "not_ready"), Set("l2-1", -2, 0, "not_ready"), Set("r3-1", 3, 0, "not_ready")};
}
DeskBoard Board() {
    DeskBoard b;
    b.format = "double"; b.rounds = 2; b.gamesToWin = 2; b.attention = true;
    return b;
}

void TestNeeds() {
    auto sets = Four();
    sets.push_back(Set("x-1", 1, 5, "held"));
    auto board = Board();
    board.needs = {{"r1-2", "not_reached", 0, {"Velvet"}}, {"l1-1", "waiting", 300, {}}, {"r1-2", "review", 0, {}}, {"gone", "review", 0, {}}};
    board.notCheckedIn = {"Kuro"};
    board.unlinked = {"Test Pad 2"};
    const auto needs = Needs(board, sets);
    // Decided order: review, not checked in, waiting too long, not reached, held, no Ember ID.
    std::vector<NeedKind> kinds;
    for (const auto& n : needs) kinds.push_back(n.kind);
    EXPECT((kinds == std::vector<NeedKind>{NeedKind::Review, NeedKind::NotCheckedIn, NeedKind::Waiting, NeedKind::NotReached, NeedKind::Held, NeedKind::NoEmberId}));
    // A set the read no longer has is left out; a reason given twice shows once.
    EXPECT(needs[0].set == "r1-2" && needs[3].names == std::vector<std::string>{"Velvet"} && needs[2].since == 300);
    EXPECT(needs[1].set.empty() && needs[1].names.size() == 1);
    // Each need has a row of its own, a set's two needs two rows.
    EXPECT(NeedRowId(needs[0]) == "dk-need:review:r1-2" && NeedRowId(needs[3]) == "dk-need:reached:r1-2" && NeedRowId(needs[1]) == "dk-need:checkin");
    // With no answer from the site, the sets still say what is in review and held.
    DeskBoard bare;
    sets[1].state = "needs_review";
    const auto own = Needs(bare, sets);
    EXPECT(own.size() == 2 && own[0].kind == NeedKind::Review && own[0].set == "r1-2" && own[1].kind == NeedKind::Held);
}

void TestLive() {
    auto sets = Four();
    sets.push_back(Set("r1-3", 1, 2, "playing"));
    sets.push_back(Set("r1-4", 1, 3, "playing"));
    sets[1].results = {0, 1};
    auto board = Board();
    board.streamSet = "r1-4";
    board.messages = {{"r1-3", {"delivered", "refused"}, {true, false}}};
    const auto live = LiveSets(board, sets);
    EXPECT(live.size() == 3);
    // The stream set first, then the set furthest into its games.
    EXPECT(live[0].set->id == "r1-4" && live[0].onStream && live[0].step == LiveStep::Seating);
    EXPECT(live[1].set->id == "r1-2" && live[1].step == LiveStep::Playing && live[1].game == 3);
    EXPECT(live[2].set->id == "r1-3" && live[2].step == LiveStep::ReadyCheck);
    EXPECT(MessagesOf(board, "r1-3") && MessagesOf(board, "r1-3")->dm[1] == "refused" && !MessagesOf(board, "r1-4"));
    // Both ready at their table goes before one Ready in Discord, and a decided game before both.
    sets[6].bothReady = true; sets[1].bothReady = true;
    const auto ready = LiveSets(board, sets);
    EXPECT(ready[1].set->id == "r1-2" && ready[1].step == LiveStep::Playing);
    EXPECT(ready[2].set->id == "r1-3" && ready[2].step == LiveStep::BothReady);
}

// Both players of a set became ready at their table: told once per match,
// only while it is news, and only for the sets the asker hears of.
void TestNewlyReady() {
    const std::uint64_t now = 1'796'760'000;
    auto sets = Four();
    sets.push_back(Set("r1-3", 1, 2, "playing"));
    for (auto& s : sets) s.matchId = "emt_" + s.id;
    const auto every = [](const DeskSet&) { return true; };
    ReadyTold told;
    sets[1].readyAt = now - 5;
    EXPECT(NewlyReady("", sets, every, told, now).empty() && told.empty());
    // News on the first read too: it became ready a moment ago.
    auto fresh = NewlyReady("cup", sets, every, told, now);
    EXPECT(fresh.size() == 1 && fresh[0]->id == "r1-2");
    EXPECT(NewlyReady("cup", sets, every, told, now).empty());
    // The mark going and coming back (a player took Ready back) is not told again.
    sets[1].bothReady = true;
    EXPECT(NewlyReady("cup", sets, every, told, now + 20).empty());
    // Ready long before the asker looked: old news, never told, also not on a later read.
    sets[6].readyAt = now - ReadyNewsSeconds - 1;
    EXPECT(NewlyReady("cup", sets, every, told, now).empty());
    sets[6].readyAt = now;
    EXPECT(NewlyReady("cup", sets, every, told, now).empty());
    // The edge of the window, and a PC clock a little behind the site's.
    sets[6].matchId = "emt_edge"; sets[6].readyAt = now - ReadyNewsSeconds;
    EXPECT(NewlyReady("cup", sets, every, told, now).size() == 1);
    sets[6].matchId = "emt_ahead"; sets[6].readyAt = now + 10;
    EXPECT(NewlyReady("cup", sets, every, told, now).size() == 1);
    // A new match for the set (a new attempt) is told again; a decided set and one without a match are not.
    sets[6].matchId = "emt_again"; sets[6].readyAt = now;
    EXPECT(NewlyReady("cup", sets, every, told, now).size() == 1);
    sets[0].readyAt = now; sets[2].readyAt = now; sets[2].matchId.clear();
    EXPECT(NewlyReady("cup", sets, every, told, now).empty());
    // Another event has its own list.
    EXPECT(NewlyReady("other", sets, every, told, now).size() == 2);
}

// Who hears it: an organizer of every set, a streamer of the sets on their
// own table (on it, on deck or queued), a player or a viewer of none.
void TestReadyNews() {
    const std::uint64_t now = 1'796'760'000;
    netplay::IdentityView v;
    auto& hub = v.hub;
    hub.event = "cup";
    hub.sets = Four();
    hub.sets.push_back(Set("r1-3", 1, 2, "playing"));
    for (auto& s : hub.sets) { s.matchId = "emt_" + s.id; s.state = "playing"; s.readyAt = now; }
    netplay::HubStream table; table.n = 1;
    table.current = netplay::ParseHubItem("r1-2"); table.onDeck = netplay::ParseHubItem("r2-1"); table.queue = {netplay::ParseHubItem("l1-1"), netplay::ParseHubItem("replay:r1-3")};
    hub.streams = {netplay::HubStream{}, table};
    EXPECT(OnTable(hub, 1, "r1-2") && OnTable(hub, 1, "r2-1") && OnTable(hub, 1, "l1-1"));
    EXPECT(!OnTable(hub, 1, "r1-3") && !OnTable(hub, 0, "r1-2") && !OnTable(hub, 2, "r1-2") && !OnTable(hub, -1, "r1-2") && !OnTable(hub, 1, ""));
    const auto heard = [&](const char* role, int myStream) {
        hub.role = role; hub.myStream = myStream;
        ReadyTold told;
        std::string ids;
        for (const auto* s : ReadyNews(v, told, now)) ids += s->id + " ";
        return ids;
    };
    EXPECT(heard("player", -1).empty());
    EXPECT(heard("viewer", -1).empty());
    EXPECT(heard("", -1).empty());
    // A player who also runs a table in another event's hub answer still hears nothing as a player.
    EXPECT(heard("player", 1).empty());
    EXPECT(heard("streamer", 1) == "r1-2 l1-1 r2-1 ");
    EXPECT(heard("streamer", 0).empty());
    EXPECT(heard("streamer", -1).empty());
    EXPECT(heard("organizer", 0) == "r1-1 r1-2 l1-1 r2-1 l2-1 r3-1 r1-3 ");
    // The desk's own read tells an organizer too, once its answer says what needs them; never twice with the hub's.
    v.deskEvent = "cup"; v.deskSets = hub.sets;
    EXPECT(heard("viewer", -1).empty());
    v.deskBoard.attention = true;
    EXPECT(heard("organizer", 0) == "r1-1 r1-2 l1-1 r2-1 l2-1 r3-1 r1-3 ");
    hub.sets.clear();
    EXPECT(heard("", -1) == "r1-1 r1-2 l1-1 r2-1 l2-1 r3-1 r1-3 ");
}

void TestNext() {
    auto sets = Four();
    const auto board = Board();
    // The bracket site's moves: r1-1 and r1-2 feed r2-1 by their winners and l1-1 by their losers.
    const auto feeders = Feeders(board, sets, sets[3]);
    EXPECT(feeders.size() == 2 && feeders[0]->id == "r1-1" && feeders[1]->id == "r1-2");
    EXPECT(Feeders(board, sets, sets[2]).size() == 2);
    // l2-1: the winner of l1-1 and the loser of r2-1; the grand final: r2-1 and l2-1.
    const auto l2 = Feeders(board, sets, sets[4]);
    EXPECT(l2.size() == 2 && l2[0]->id == "l1-1" && l2[1]->id == "r2-1");
    EXPECT(Feeders(board, sets, sets[5]).size() == 2);
    sets.push_back(Set("r9-9", 1, 8, "waiting"));
    const auto next = UpNext(board, sets);
    // A set ready to call first; later sets say which sets they wait for, done ones left out.
    EXPECT(next[0].set->id == "r9-9" && next[0].callable);
    EXPECT(next[1].set->id == "l1-1" && !next[1].callable && next[1].waitsFor == std::vector<int>{2});
    EXPECT(next[2].set->id == "r2-1" && next[2].waitsFor == std::vector<int>{2});
    EXPECT(SetNumber(sets, "r2-1") == 4 && SetNumber(sets, "nope") == 0);
}

void TestBracket() {
    auto sets = Four();
    sets[2].state = "waiting";
    auto board = Board();
    board.needs = {{"r1-2", "review", 0, {}}};
    board.streamSet = "r1-2";
    const auto mini = Bracket(board, sets, 8);
    // Winners round 1 is still open (r1-2), so it shows; nothing is done as a whole round.
    EXPECT(mini.doneRounds.empty() && mini.columns.size() == 5);
    EXPECT(mini.columns[0].round == 1 && mini.columns[0].boxes[0].state == BoxState::Done && mini.columns[0].boxes[1].state == BoxState::Review);
    EXPECT(mini.columns[0].boxes[1].onStream);
    // Losers round 1 plays beside winners round 2; a set fed by one in review is blocked.
    EXPECT(mini.columns[1].round == -1 && mini.columns[1].boxes[0].state == BoxState::Ready);
    EXPECT(mini.columns[2].round == 2 && mini.columns[2].boxes[0].state == BoxState::Blocked);
    // A round that is all done is counted, not drawn; the most columns are kept to.
    sets[1].state = "done";
    const auto later = Bracket(Board(), sets, 2);
    EXPECT(later.doneRounds == std::vector<int>{1} && later.doneSets == 2 && later.columns.size() == 2);
    EXPECT(ShortRound(2, 2, true) == loc::Tf("desk.short.winners", std::string(loc::T("desk.short.final"))));
    EXPECT(ShortRound(3, 2, true) == std::string(loc::T("desk.short.grand")));
    EXPECT(ShortRound(1, 3, false) == std::string(loc::T("desk.short.quarter")));
}

void TestProgress() {
    auto sets = Four();
    sets[1].roundLabel = "Winners semifinal";
    const auto p = ProgressOf(sets);
    EXPECT(p.done == 1 && p.total == 6 && p.now == std::vector<std::string>{"Winners semifinal"});
    EXPECT(PaneOf(sets[0]) == -1 && PaneOf(sets[1]) == 1 && PaneOf(sets[2]) == 2);
}
}

int main() {
    TestNeeds();
    TestLive();
    TestNewlyReady();
    TestReadyNews();
    TestNext();
    TestBracket();
    TestProgress();
    if (TEST_FAILURES()) std::printf("%d failure(s)\n", TEST_FAILURES());
    else std::printf("TournamentDeskBoard tests passed\n");
    return TEST_FAILURES() ? 1 : 0;
}
