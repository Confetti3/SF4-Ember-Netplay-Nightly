#pragma once
// The Tournaments shots of ui_render_test.cxx: Setup with nothing done and
// with Discord left, Organize asking for an invite and listing the events, a
// draft's setup, the run page, a set, and the bracket in single and double
// elimination. `draw` and `page` are the test's own.
#include "ui_render_support.hxx"
#include "../ui/ApplicationShell.hxx"
#include <algorithm>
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
    // Organize opens on the live tournament's desk once; Back shows the list.
    page("tournament-desk");draw(nullptr,0,6);
    Require(shell.Navigation().Screen()=="tournament-hub","Organize did not open the live tournament's desk");
    draw(nullptr,MenuInput::Back,1);draw(nullptr,0,6);draw("tourn-organize");
    Require(shell.Navigation().Screen()=="tournament-desk","Back from the desk did not show the list");
    draw(nullptr,MenuInput::Down,1);draw(nullptr,0,1);draw(nullptr,MenuInput::Select,1);draw(nullptr,0,4);draw("tourn-draft");
    Require(shell.Navigation().Screen()=="desk-draft","A draft's setup did not open");
    // An 8-player single elimination bracket in its second round.
    id.deskEvents={live};id.deskEvent="t1";
    const auto set=[](const char* setId,int round,const char* a,const char* b,const char* state,int sa=0,int sb=0){
        netplay::DeskSet s;s.id=setId;s.round=round;s.players[0]=a;s.players[1]=b;s.state=state;
        s.roundLabel=round<0?"Losers Round "+std::to_string(-round):"Round "+std::to_string(round);
        s.score[0]=sa;s.score[1]=sb;s.scored=sa||sb;s.revision="1";if(*a&&*b)s.matchId=std::string("emt_")+setId;
        if(*a)s.entries[0]=std::string("emb_")+a;if(*b)s.entries[1]=std::string("emb_")+b;return s;};
    id.deskSets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),set("r1-3",1,"Daigo Fan","Ryu Main","done",2,1),
        set("r1-4",1,"Pinwheel","Okonomi","done",0,2),set("r2-1",2,"Ashgrove","Velvet","playing",1,1),set("r2-2",2,"Daigo Fan","Okonomi","waiting"),
        set("r3-1",3,"","","not_ready")};
    id.deskSets[4].games={{"att_1","p1_win","accepted"},{"att_2","","review"}};id.deskSets[4].state="needs_review";
    page("tm-bracket");draw(nullptr,0,6);draw("tourn-bracket-single");
    Require(shell.Navigation().Screen()=="tm-bracket","The bracket did not open");
    // Double elimination with 4 players: winners, losers, grand final.
    id.deskEvents[0].doubleElimination=true;
    id.deskSets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),set("r2-1",2,"Ashgrove","Velvet","done",2,1),
        set("l1-1",-1,"Minnow","Kuro","done",0,2),set("l2-1",-2,"Velvet","Kuro","playing",1,0),set("r3-1",3,"Ashgrove","","not_ready")};
    page("tm-bracket");draw(nullptr,0,6);draw("tourn-bracket-double");
    // Y on a bracket card opens the set's card in place over the bracket; B closes it.
    {std::vector<MenuEntry> shown;const auto probe=[&]{SetMenuEntriesProbe([&](const std::vector<MenuEntry>& e){shown=e;});draw(nullptr,0,1);SetMenuEntriesProbe({});};
     probe();shell.Navigation().Focus("dk-set:l2-1",shown);draw(nullptr,MenuInput::Options,1);draw(nullptr,0,6);
     probe();Require(shell.Navigation().Screen()=="tm-bracket"&&!shown.empty()&&shown.back().id=="dk-close","Y on a bracket card did not open it in place");
     draw("tourn-bracket-card");
     draw(nullptr,MenuInput::Back,1);draw(nullptr,0,4);
     probe();Require(std::any_of(shown.begin(),shown.end(),[](const MenuEntry& e){return e.id=="dk-set:l2-1";}),"B did not close the bracket's card");}
    // The desk of an 8-player double elimination in its second round: a set in
    // review, one waiting too long, a player Discord missed, two live sets, the stream.
    {
        const std::uint64_t now=1794700000;view.unixNow=now;
        id.deskSets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),set("r1-3",1,"Daigo Fan","Ryu Main","done",2,1),
            set("r1-4",1,"Pinwheel","Okonomi","done",0,2),set("r2-1",2,"Ashgrove","Velvet","playing",1,1),set("r2-2",2,"Daigo Fan","Okonomi","needs_review",1,0),
            set("l1-1",-1,"Minnow","Kuro","playing"),set("l1-2",-1,"Ryu Main","Pinwheel","waiting"),set("r3-1",3,"","","not_ready"),
            set("l2-1",-2,"","","not_ready"),set("l2-2",-2,"","","not_ready"),set("l3-1",-3,"","","not_ready"),set("l4-1",-4,"","","not_ready"),set("r4-1",4,"","","not_ready")};
        const char* codes[][2]={{"RYU","KEN"},{"CMY","JRI"},{"GKI","SGT"},{"BLK","JHA"},{"RYU","JRI"},{"GKI","JHA"},{"KEN","CMY"},{"SGT","BLK"}};
        for(int i=0;i<8;++i){auto& s=id.deskSets[i];s.position=i<4?i:i-4;s.characters[0]=codes[i][0];s.characters[1]=codes[i][1];s.seeds[0]=i+1;s.seeds[1]=8-i;}
        id.deskSets[6].position=0;id.deskSets[7].position=1;
        id.deskSets[4].results={0,1};id.deskSets[5].results={0,2};id.deskSets[7].openSince=now-420;
        id.deskSets[4].linkRttMs=42;id.deskSets[6].linkRttMs=88;id.deskSets[6].linkRelayed=true;id.deskSets[6].startHeld=true;
        auto& b=id.deskBoard;b=netplay::DeskBoard{};b.event="t1";b.title="Ember Weekly #13";b.state="live";b.format="double";b.rounds=3;b.gamesToWin=2;
        b.entrants=8;b.checkedIn=8;b.checkIn=true;b.attention=true;b.streamSet="r2-1";b.streamQueue={"l1-1","l1-2"};
        b.onDeck.set="l1-1";b.onDeck.ready[0]=true;b.onDeck.breakSeconds=60;
        b.needs={{"r2-2","review",now-180,{}},{"l1-2","waiting",now-420,{}},{"l1-1","not_reached",now-60,{"Kuro"}}};
        b.messages={{"l1-1",{"delivered","refused"},{true,false}},{"r2-1",{"delivered","delivered"},{true,true}}};
        b.done={{"r1-4",now-240},{"r1-3",now-600},{"r1-2",now-900}};
        id.deskEvents[0].status="live";id.deskEvents[0].gamesToWin=2;
        page("desk-event");draw(nullptr,0,6);draw("tourn-run");
        Require(shell.Navigation().Screen()=="desk-event","The run page did not open");
        // The pad walks the desk as drawn: the need in review first.
        std::vector<MenuEntry> shown;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& e){shown=e;});draw(nullptr,0,1);SetMenuEntriesProbe({});
        std::vector<std::string> ids;for(const auto& e:shown)if(e.id.compare(0,3,"dk-")==0)ids.push_back(e.id);
        Require(ids.size()>3&&ids[0]=="dk-need:review:r2-2"&&ids[1]=="dk-need:waiting:l1-2","The desk's rows are not in the drawn order");
        Require(std::find(ids.begin(),ids.end(),"dk-set:r1-1")==ids.end()&&std::find(ids.begin(),ids.end(),"dk-stream-next")!=ids.end(),"The desk shows a decided set or no stream row");
        // The set on stream opened in place: its actions on the card. Fix result
        // turns the card into its draft: Velvet disqualified, then Save asks once more.
        {const auto probe=[&]{SetMenuEntriesProbe([&](const std::vector<MenuEntry>& e){shown=e;});draw(nullptr,0,1);SetMenuEntriesProbe({});};
         const auto press=[&](const char* row){probe();shell.Navigation().Focus(row,shown);draw(nullptr,MenuInput::Select,1);draw(nullptr,0,4);};
         probe();shell.Navigation().Focus("dk-set:r2-1",shown);draw(nullptr,MenuInput::Options,1);draw(nullptr,0,6);
         probe();Require(shell.Navigation().Screen()=="desk-event"&&!shown.empty()&&shown.back().id=="dk-close","The set's card did not open in place");
         draw("tourn-card");
         press("dk-fix");draw("tourn-fix");
         probe();Require(std::any_of(shown.begin(),shown.end(),[](const MenuEntry& e){return e.id=="dk-fix-score:0";}),"Fix result did not turn the card into its draft");
         press("dk-fix-dq:1");draw("tourn-fix-dq");
         press("dk-fix-save");draw("tourn-fix-confirm");
         probe();Require(std::any_of(shown.begin(),shown.end(),[](const MenuEntry& e){return e.id=="dk-fix-save"&&e.valueHighlighted;}),"Save did not ask once more on its button");
         // B drops the draft, then closes the card: the desk's own rows again.
         draw(nullptr,MenuInput::Back,1);draw(nullptr,0,2);draw(nullptr,MenuInput::Back,1);draw(nullptr,0,4);
         probe();Require(std::any_of(shown.begin(),shown.end(),[](const MenuEntry& e){return e.id=="dk-set:r2-1";}),"B did not close the card");}
        id.deskBoard=netplay::DeskBoard{};view.unixNow=0;
    }
    // Y on a set of the run page opens its card in place, to decide its games; B closes it.
    id.deskSets[4].games={{"att_3","p1_win","accepted"},{"att_4","","review"}};id.deskSets[4].state="needs_review";
    std::vector<MenuEntry> rows;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& shown){rows=shown;});
    page("desk-event");draw(nullptr,0,6);SetMenuEntriesProbe({});
    shell.Navigation().Focus("dk-set:l2-1",rows);draw(nullptr,MenuInput::Options,1);draw(nullptr,0,6);draw("tourn-set");
    SetMenuEntriesProbe([&](const std::vector<MenuEntry>& shown){rows=shown;});draw(nullptr,0,1);SetMenuEntriesProbe({});
    Require(shell.Navigation().Screen()=="desk-event"&&!rows.empty()&&rows.back().id=="dk-close","Y on a set did not open its card in place");
    draw(nullptr,MenuInput::Back,1);draw(nullptr,0,2);
    id=netplay::IdentityView{};
}
}
