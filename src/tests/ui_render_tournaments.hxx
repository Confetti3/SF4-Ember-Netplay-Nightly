#pragma once
// The Tournaments shots of ui_render_test.cxx: Setup with nothing done and
// with Discord left, Organize asking for an invite and listing the events, a
// draft's setup, the run page, a set, and the bracket in single and double
// elimination. `draw` and `page` are the test's own.
#include "ui_render_support.hxx"
#include "../ui/ApplicationShell.hxx"
#include <string>
#include <vector>
namespace {
template<class Draw,class Page>
void ShootTournaments(sf4e::ui::ApplicationShell& shell,sf4e::ui::ShellView& view,const Draw& draw,const Page& page){
    using namespace sf4e;using namespace sf4e::ui;
    auto& id=view.identity;view.rankings=netplay::rankings::Status{};
    id=netplay::IdentityView{};id.requestId=view.identityRequest;id.known=true;id.state="disabled";
    page("tm-setup");draw(nullptr,0,4);draw("tourn-setup-start");
    Require(shell.Navigation().Screen()=="tm-setup","Tournaments Setup did not open");
    id.state="ready";id.fingerprint="j25zrhe6-pmdhvlja";id.emberId="emb1_j25zrhe6yjirrt6lgivzsqfrlszk3sqwxwoa6k2xtkugpmdhvlja";
    id.bridges={{"brg_00000000-0000-4000-8000-000000000001",IdentityPanel::EmberService,"Ember"}};
    id.inspected=id.bridges[0];id.inspectedDesk="https://brackets.example";
    page("tm-setup");draw(nullptr,0,6);draw("tourn-setup-discord");
    // Organizing is by invitation, then the events.
    id.deskAccess={true,true,false};
    page("tournament-desk");draw(nullptr,0,6);draw("tourn-organize-invite");
    id.deskAccess={true,false,true};
    netplay::DeskEvent draft;draft.id="t2";draft.title="Friday Night Fights";draft.status="draft";draft.gamesToWin=2;draft.cap=16;draft.doubleElimination=true;
    draft.startsAt=1794600000;draft.actions={"plan","cancel"};
    netplay::DeskEvent live;live.id="t1";live.title="Ember Weekly #13";live.status="live";live.signedUp=8;live.gamesToWin=2;live.cap=16;live.official=true;
    id.deskEvents={draft,live};
    page("tournament-desk");draw(nullptr,0,6);draw("tourn-organize");
    draw(nullptr,MenuInput::Down,1);draw(nullptr,0,1);draw(nullptr,MenuInput::Select,1);draw(nullptr,0,4);draw("tourn-draft");
    Require(shell.Navigation().Screen()=="desk-draft","A draft's setup did not open");
    // An 8-player single elimination bracket in its second round.
    id.deskEvents={live};id.deskEvent="t1";
    const auto set=[](const char* setId,int round,const char* a,const char* b,const char* state,int sa=0,int sb=0){
        netplay::DeskSet s;s.id=setId;s.round=round;s.players[0]=a;s.players[1]=b;s.state=state;
        s.roundLabel=round<0?"Losers Round "+std::to_string(-round):"Round "+std::to_string(round);
        s.score[0]=sa;s.score[1]=sb;s.scored=sa||sb;s.revision="1";if(*a&&*b)s.matchId=std::string("emt_")+setId;return s;};
    id.deskSets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),set("r1-3",1,"Daigo Fan","Ryu Main","done",2,1),
        set("r1-4",1,"Pinwheel","Okonomi","done",0,2),set("r2-1",2,"Ashgrove","Velvet","playing",1,1),set("r2-2",2,"Daigo Fan","Okonomi","waiting"),
        set("r3-1",3,"","","not_ready")};
    id.deskSets[4].games={{"att_1","p1_win","accepted"},{"att_2","","review"}};id.deskSets[4].state="needs_review";
    page("desk-event");draw(nullptr,0,6);draw("tourn-run");
    Require(shell.Navigation().Screen()=="desk-event","The run page did not open");
    page("tm-bracket");draw(nullptr,0,6);draw("tourn-bracket-single");
    Require(shell.Navigation().Screen()=="tm-bracket","The bracket did not open");
    // Double elimination with 4 players: winners, losers, grand final.
    id.deskEvents[0].doubleElimination=true;
    id.deskSets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),set("r2-1",2,"Ashgrove","Velvet","done",2,1),
        set("l1-1",-1,"Minnow","Kuro","done",0,2),set("l2-1",-2,"Velvet","Kuro","playing",1,0),set("r3-1",3,"Ashgrove","","not_ready")};
    page("tm-bracket");draw(nullptr,0,6);draw("tourn-bracket-double");
    // Y on a set of the run page opens it, to decide its games.
    id.deskSets[4].games={{"att_3","p1_win","accepted"},{"att_4","","review"}};id.deskSets[4].state="needs_review";
    std::vector<MenuEntry> rows;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& shown){rows=shown;});
    page("desk-event");draw(nullptr,0,6);SetMenuEntriesProbe({});
    shell.Navigation().Focus("dk-set:l2-1",rows);draw(nullptr,MenuInput::Options,1);draw(nullptr,0,6);draw("tourn-set");
    Require(shell.Navigation().Screen()=="desk-set","Y on a set did not open it");
    id=netplay::IdentityView{};
}
}
