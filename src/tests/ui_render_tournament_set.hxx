#pragma once
// The tournament set screen's shots of ui_render_test.cxx
// (reports/tourn-room-mockups/player-set.html): a room bound to a first-to-2
// set, this player P1, through seating, the ready check, a game, waiting for
// the opponent after it, the opponent gone, the organizer's review and the
// set won. `draw` and `page` are the test's own; the room is put back after.
#include "ui_render_support.hxx"
#include "../ui/ApplicationShell.hxx"
#include <algorithm>
#include <string>
#include <vector>
namespace {
template<class Draw,class Page>
void ShootTournamentSet(sf4e::ui::ApplicationShell& shell,sf4e::ui::ShellView& view,const Draw& draw,const Page& page){
    using namespace sf4e;using namespace sf4e::ui;
    const auto keptRoom=view.room;const auto keptSession=view.session;const auto keptTournament=view.tournament;const auto keptLatency=view.memberLatency;
    view.session.room=netplay::RoomState::Joined;view.session.control=netplay::Health::Healthy;view.session.generation.room=77;
    room::Snapshot s;s.roomEpoch=914;s.name="Ember Winter Cup #4";s.capacity=10;s.host=s.localMember=1;
    const std::string a(64,'a'),b(64,'b'),w(64,'c');
    const auto member=[](room::MemberId id,const std::string& endpoint,const char* name,int fighter,const char* country){
        room::Member m;m.id=id;m.connection.user=endpoint;m.name=name;m.fighter=fighter;m.mainFighter=fighter;m.country=CountryCode::Parsed(country);m.link=NetworkLink::Wired;return m;};
    s.members={member(1,a,"Kurogane",0,"NL"),member(2,b,"Velvet Fox",22,"BR"),member(3,w,"Mossy Owl",5,"GB")};
    s.members[0].table=0;s.members[0].seat=0;s.members[0].status=room::MemberStatus::Seated;
    s.members[1].table=0;s.members[1].seat=1;s.members[1].status=room::MemberStatus::Seated;
    s.members[2].status=room::MemberStatus::Watching;
    s.tournament.matchId="emt_set14";s.tournament.gamesToWin=2;s.tournament.fighters[0]={a,"emb1_a"};s.tournament.fighters[1]={b,"emb1_b"};
    s.tournament.watchers={{w,"emb1_c"}};
    auto& t=s.tables[room::TournamentTable];t.id=0;t.revision=1;t.p1=1;t.p2=2;t.phase=room::TablePhase::Waiting;t.rules.format=room::SetFormat::Ft2;
    s.chat={{1,1,"gl hf"},{2,2,"gl hf, ready when you are"}};
    view.room=s;view.selectedPick.fighter=0;
    view.tournament.phase=netplay::tournament::Phase::InRoom;view.tournament.matchId="emt_set14";
    netplay::tournament::Assignment match;match.matchId="emt_set14";match.roundLabel="Winners semifinal";match.state="ready";match.gamesToWin=2;match.profile="ember-room-v1";
    view.tournament.list.items={match};
    session::MemberLatency direct;direct.incarnation=1;direct.state=session::MemberLatency::State::Value;direct.rttMs=11;
    view.memberLatency={{2,direct}};
    auto& room=view.room;auto& table=room.tables[room::TournamentTable];
    // Seating: the opponent has not come yet.
    room.members.erase(room.members.begin()+1);table.p2=0;table.phase=room::TablePhase::Idle;
    page("room");draw(nullptr,0,4);draw("tourn-set-seating");
    Require(shell.Navigation().Screen()=="room","The set screen did not open on the room");
    // The ready check: the opponent is ready, A readies.
    room=s;table.ready[1]=true;
    {std::vector<MenuEntry> rows;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& shown){rows=shown;});
     draw(nullptr,0,4);SetMenuEntriesProbe({});
     const auto has=[&](const char* id){return std::any_of(rows.begin(),rows.end(),[&](const MenuEntry& e){return e.id==id;});};
     Require(has("ready")&&has("selection")&&has("room-chat")&&!has("table-0"),"A fighter of a bound match did not get the set screen's rows");}
    draw("tourn-set-ready");
    // Next on stream: the organizer holds the set until the stream's set ends.
    view.tournament.heldForStream=true;table.ready[0]=true;draw(nullptr,0,4);draw("tourn-set-stream");
    view.tournament.heldForStream=false;table.ready[0]=false;
    // Game 1 on, then won by P1: the history keeps it with the ping before it.
    table.phase=room::TablePhase::Playing;table.matchGeneration=1;table.ready[0]=true;draw(nullptr,0,2);draw("tourn-set-playing");
    table.phase=room::TablePhase::Waiting;table.score[0]=1;table.ready[1]=false;
    view.memberLatency[2].relay=true;view.memberLatency[2].rttMs=180;
    draw(nullptr,0,4);draw("tourn-set-waiting");
    // The opponent left between games.
    room.members.erase(room.members.begin()+1);table.p2=0;
    draw(nullptr,0,4);draw("tourn-set-left");
    // The bridge has the last game in review.
    room=s;table.score[0]=1;table.score[1]=1;view.tournament.list.items[0].state="needs_review";
    draw(nullptr,0,4);draw("tourn-set-review");
    // Won 2-1.
    table.score[0]=2;view.tournament.list.items[0].state="completed";
    draw(nullptr,0,4);draw("tourn-set-won");
    view.room=keptRoom;view.session=keptSession;view.tournament=keptTournament;view.memberLatency=keptLatency;
    shell.Navigation().Home();draw(nullptr,0,2);
}
}
