// My matches' rules (src/ui/TournamentMatchesView.hxx): the step a started
// match is at between Play and its room, what the player is told of the
// opponent, the order Now, Coming up and Done, and the opponent's name.
#include "../ui/TournamentMatchesView.hxx"
#include "test_support.hxx"
#include "../common/Localization.hxx"

#include <cstdio>
#include <string>

using namespace sf4e;
using namespace sf4e::ui::tournament_matches;
using netplay::tournament::Assignment;
using netplay::tournament::Phase;

namespace {
Assignment Match(const char* id, const char* state, const char* profile = "ember-room-v1") {
    Assignment m;
    m.matchId = id; m.state = state; m.profile = profile; m.slot = 0; m.gamesToWin = 2;
    return m;
}

void TestFlow() {
    EXPECT(FlowOf(Phase::Idle, false) == Flow::None);
    // Claiming is asking, until the bridge says the opponent's game opens the room.
    EXPECT(FlowOf(Phase::Claiming, false) == Flow::Asking);
    EXPECT(FlowOf(Phase::Claiming, true) == Flow::WaitingForRoom);
    EXPECT(FlowOf(Phase::Opening, false) == Flow::Opening && FlowOf(Phase::InRoom, true) == Flow::InRoom);
    EXPECT(FlowOf(Phase::Failed, false) == Flow::Failed && FlowOf(Phase::Finished, false) == Flow::Finished);
    // Only on the way into the room or in it is there a room to leave.
    EXPECT(!HoldsRoom(Flow::Asking) && !HoldsRoom(Flow::WaitingForRoom) && !HoldsRoom(Flow::Failed));
    EXPECT(HoldsRoom(Flow::Opening) && HoldsRoom(Flow::InRoom));
}

// Once the bridge said who opens the room, the runtime's room step names the
// step: the waiting player is in no room, so nothing says it leaves one.
void TestRoomStep() {
    using netplay::tournament::RoomStep;
    EXPECT(FlowOf(Phase::Claiming, false, RoomStep::WaitingForHost) == Flow::WaitingForRoom);
    EXPECT(FlowOf(Phase::Opening, false, RoomStep::Hosting) == Flow::Hosting);
    EXPECT(FlowOf(Phase::Opening, false, RoomStep::Joining) == Flow::Joining);
    EXPECT(FlowOf(Phase::Opening, false, RoomStep::Replacing) == Flow::Replacing);
    EXPECT(FlowOf(Phase::InRoom, false, RoomStep::InRoom) == Flow::InRoom);
    // Hosting can go back to waiting when the bridge hands the lease on.
    EXPECT(FlowOf(Phase::Opening, false, RoomStep::WaitingForHost) == Flow::WaitingForRoom);
    // No step yet: the phase decides, as before.
    EXPECT(FlowOf(Phase::Opening, false, RoomStep::None) == Flow::Opening);
    // A stopped match keeps its own flow whatever step was left behind.
    EXPECT(FlowOf(Phase::Failed, false, RoomStep::Hosting) == Flow::Failed);
    EXPECT(FlowOf(Phase::Finished, false, RoomStep::InRoom) == Flow::Finished);
    EXPECT(!HoldsRoom(FlowOf(Phase::Opening, false, RoomStep::WaitingForHost)));
    EXPECT(HoldsRoom(Flow::Hosting) && HoldsRoom(Flow::Joining) && HoldsRoom(Flow::Replacing));
}

// A room that did not open is retried by itself: the card counts the tries
// while the match is under way, and says nothing once it is not.
void TestRetry() {
    netplay::tournament::Status t;
    t.phase = Phase::Opening;
    EXPECT(RetryLine(t).empty());
    t.failedOpens = 2;
    const unsigned tries = 2, most = netplay::tournament::MaxFailedOpens;
    EXPECT(most == 4 && RetryLine(t) == loc::Tf("tournament.flow.retrying", tries, most));
    t.phase = Phase::Failed;
    EXPECT(RetryLine(t).empty());
    t.phase = Phase::Idle;
    EXPECT(RetryLine(t).empty());
}

void TestOpponent() {
    // This PC not playing it: the bridge's state says whether the other fighter waits.
    for (const char* state : {"provisioning", "ready", "between_games"})
        EXPECT(OpponentOf(Match("m", state), Flow::None, false) == Opponent::Waiting);
    EXPECT(OpponentOf(Match("m", "awaiting_players"), Flow::None, false) == Opponent::NotYet);
    EXPECT(OpponentOf(Match("m", "running"), Flow::None, false) == Opponent::Playing);
    EXPECT(OpponentOf(Match("m", "completed"), Flow::None, false) == Opponent::Unknown);
    // This PC's own play knows better than the list: its own claim is not the opponent waiting.
    EXPECT(OpponentOf(Match("m", "provisioning"), Flow::WaitingForRoom, true) == Opponent::NotYet);
    EXPECT(OpponentOf(Match("m", "provisioning"), Flow::Asking, false) == Opponent::Unknown);
    EXPECT(OpponentOf(Match("m", "ready"), Flow::InRoom, true) == Opponent::NotYet);
    EXPECT(OpponentOf(Match("m", "ready"), Flow::InRoom, false) == Opponent::Here);
}

void TestSort() {
    const std::vector<Assignment> items = {
        Match("done", "completed"), Match("later", "created"), Match("now", "ready"), Match("organizer", "ready", "organizer-reported-v1"),
        Match("review", "needs_review"), Match("started", "provisioning"), Match("gone", "expired")};
    const auto sorted = SortMatches(items, 0, "started");
    // The started match first, then what can be played or is under way, in the bridge's order.
    EXPECT(sorted.now.size() == 3 && sorted.now[0] == 5 && sorted.now[1] == 2 && sorted.now[2] == 4);
    EXPECT(sorted.coming.size() == 2 && sorted.coming[0] == 1 && sorted.coming[1] == 3);
    EXPECT(sorted.done.size() == 2 && sorted.done[0] == 0 && sorted.done[1] == 6);
    // Waiting past its expiry by this PC's clock is done too.
    auto lapsed = Match("lapsed", "ready");
    lapsed.expiresAt = 100;
    EXPECT(SortMatches({lapsed}, 100 + Assignment::ExpirySkewSeconds + 1, "").done.size() == 1);
    EXPECT(SortMatches({lapsed}, 100, "").now.size() == 1);
}

void TestNames() {
    auto m = Match("m", "ready");
    m.opponentFingerprint = "nhw6xcl2-mipgl7qq";
    EXPECT(OpponentLabelOf(m).text == "nhw6xcl2-mipgl7qq" && !OpponentLabelOf(m).named);
    m.opponentName = "Velvet Fox";
    EXPECT(OpponentLabelOf(m).text == "Velvet Fox" && OpponentLabelOf(m).named);
    EXPECT(OpponentLabelOf(Match("x", "ready")).text == "?");
}
}

void TestReady() {
    const std::vector<Assignment> items = {Match("done", "completed"), Match("a", "ready"), Match("started", "provisioning"), Match("b", "ready")};
    // The playable ones (claimed by the opponent too), but not the match this PC already plays.
    const auto ready = ReadyToTell(items, 0, "b");
    EXPECT(ready.size() == 2 && ready[0] == 1 && ready[1] == 2);
    EXPECT(ReadyToTell(items, 0, "").size() == 3);
    // Read on the timer everywhere but the screens that choose the service (the desk included: gap 18).
    // An organizer's own set: one of their matches, the room they are in, or the one they play.
    EXPECT(OwnMatch("a", items, "", "") && OwnMatch("x", items, "x", "") && OwnMatch("y", items, "", "y"));
    EXPECT(!OwnMatch("x", items, "", "") && !OwnMatch("", items, "", ""));
    EXPECT(ReadsOnTimer(false, false) && ReadsOnTimer(true, true) && !ReadsOnTimer(true, false));
    auto m = Match("m", "ready");
    m.eventName = "Ember Winter Cup #4";
    EXPECT(EventLine(m) == "Ember Winter Cup #4");
    m.organizerName = "Taelman";
    EXPECT(EventLine(m) == "Ember Winter Cup #4 \xC2\xB7 " + loc::Tf("tournament.organized_by", "Taelman"));
    m.eventName.clear();
    EXPECT(EventLine(m) == loc::Tf("tournament.organized_by", "Taelman"));
    m.roundLabel = "Final";
    m.opponentName = "Velvet Fox";
    EXPECT(VersusLine(m) == "Final " + std::string(loc::T("tournament.versus")) + " Velvet Fox");
}

int main() {
    TestFlow();
    TestRoomStep();
    TestRetry();
    TestOpponent();
    TestSort();
    TestNames();
    TestReady();
    if (TEST_FAILURES()) std::printf("%d failure(s)\n", TEST_FAILURES());
    else std::printf("TournamentMatchesView tests passed\n");
    return TEST_EXIT_CODE();
}
