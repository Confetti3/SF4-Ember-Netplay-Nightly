#pragma once
// My matches' shots of ui_render_test.cxx (reports/tourn-room-mockups/my-matches.html):
// the match to play now with its opponent waiting, then the started match on
// its way to the room (asking, waiting for the room, opening), in it, and the
// room that did not open, with a match coming up and finished ones under it.
// The Ember ID is ready and its service listed; the status is put back after.
#include "ui_render_support.hxx"
#include "../ui/ApplicationShell.hxx"
#include <array>
#include <string>
namespace {
template<class Draw,class Page>
void ShootMyMatches(sf4e::ui::ApplicationShell& shell,sf4e::ui::ShellView& view,const Draw& draw,const Page& page){
    using namespace sf4e;using namespace sf4e::ui;
    auto& t=view.tournament;const auto kept=t;const auto keptNow=view.unixNow;const auto keptSession=view.session;
    // A player in no room, so the match to play now has its Play.
    view.session.room=netplay::RoomState::Idle;view.session.match=netplay::MatchState::None;
    t=netplay::tournament::Status{};t.list.bridge=view.identity.bridges.at(0).id;view.unixNow=0;
    const auto match=[](const char* id,const char* state,const char* round,const char* event,const char* opponent,std::array<unsigned,2> wins){
        netplay::tournament::Assignment m;m.matchId=id;m.state=state;m.profile="ember-room-v1";m.slot=0;m.gamesToWin=2;m.wins=wins;
        m.roundLabel=round;m.eventName=event;m.opponentName=opponent;m.opponentFingerprint="nhw6xcl2-mipgl7qq";return m;};
    auto later=match("emt_later","created","Round 2","Ember Monday Ladder","Pixel Monk",{0,0});later.profile="organizer-reported-v1";later.gamesToWin=3;
    auto unnamed=match("emt_old","completed","Final","Ember Winter Cup #3","",{1,2});
    t.list.items={match("emt_now","provisioning","Winners semifinal","Ember Winter Cup #4","Velvet Fox",{0,0}),later,
        match("emt_qf","completed","Winners quarterfinal","Ember Winter Cup #4","Ironclad",{2,1}),unnamed,
        match("emt_gone","expired","Losers final","Ember Winter Cup #3","Lumen",{0,0})};
    // The panel picks its service from the helper's list, which no shot answers: a match that ended for a lost
    // connection makes it follow that match's service (IdentityPanel::SendTournament), so the list is that service's.
    page("tournament-matches");
    t.bridgeId=t.list.bridge;t.phase=netplay::tournament::Phase::Finished;t.reason=netplay::tournament::ConnectionLostReason;draw(nullptr,0,2);
    t.phase=netplay::tournament::Phase::Idle;t.reason.clear();t.bridgeId.clear();
    // That lost connection's toast is the trick's, not the list's: its card ends before the picture.
    draw(nullptr,0,4);shell.EndNotices(shell.Notices().Last());draw("tourn-matches-list");
    Require(shell.Navigation().Screen()=="tournament-matches","My matches did not open");
    // Play pressed: each step to the room, then in it, then a room that did not open.
    t.matchId="emt_now";t.list.items[0].state="awaiting_players";
    const struct{netplay::tournament::Phase phase;bool waiting;const char* shot;}steps[]={
        {netplay::tournament::Phase::Claiming,false,"tourn-matches-asking"},{netplay::tournament::Phase::Claiming,true,"tourn-matches-waiting"},
        {netplay::tournament::Phase::Opening,false,"tourn-matches-opening"},{netplay::tournament::Phase::InRoom,false,"tourn-matches-inroom"},
        {netplay::tournament::Phase::Failed,false,"tourn-matches-failed"}};
    for(const auto& step:steps){t.phase=step.phase;t.waitingForOpponent=step.waiting;t.reason=step.phase==netplay::tournament::Phase::Failed?"room_unavailable":"";
        draw(nullptr,0,4);draw(step.shot);}
    // Nothing to play now: only what is done.
    t=netplay::tournament::Status{};t.list.bridge=view.identity.bridges.at(0).id;
    t.list.items={match("emt_qf","completed","Winners quarterfinal","Ember Winter Cup #4","Ironclad",{2,1})};
    draw(nullptr,0,4);draw("tourn-matches-nothing");
    t=kept;view.unixNow=keptNow;view.session=keptSession;
}
}
