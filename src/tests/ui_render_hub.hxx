#pragma once
// The tournament hub shots of ui_render_test.cxx: the organizer's hub (the
// desk with the people, streams and chat), a player's hub with their own set,
// and the second streamer's. `draw` and `page` are the test's own.
#include "ui_render_support.hxx"
#include "../ui/ApplicationShell.hxx"
#include <string>
#include <vector>
namespace {
// The chat's box written in where it stands, the messages above it: A on it with the pad (its
// on-screen keyboard at the window's foot), then typing on it from the keyboard, which Enter sends.
template<class Draw>
void ShootHubChat(sf4e::ui::ApplicationShell& shell,const Draw& draw){
    using namespace sf4e;using namespace sf4e::ui;
    auto& nav=shell.Navigation();
    const auto focusSay=[&]{std::vector<MenuEntry> shown;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& e){shown=e;});draw(nullptr,0,1);SetMenuEntriesProbe({});
        nav.Focus("hb-chat-say",shown);draw(nullptr,0,1);};
    focusSay();
    Require(nav.Focus()=="hb-chat-say","The hub's chat box did not take the focus");
    draw(nullptr,MenuInput::Select,1);draw(nullptr,0,2);
    Require(nav.Editing()&&nav.EditingId()=="hb-chat-say"&&nav.Screen()=="tournament-hub","A on the hub's chat box did not start writing in it");
    nav.Draft("on my way, table 2 in five");draw(nullptr,0,3);draw("hub-chat-typing-pad");
    draw(nullptr,MenuInput::Back,1);draw(nullptr,0,2);
    Require(!nav.Editing()&&nav.Screen()=="tournament-hub","Back did not leave the hub's chat box in place");
    // The keyboard: letters typed on the focused box start it with them, and the field takes the rest.
    focusSay();
    ImGui::GetIO().AddInputCharacter('g');ImGui::GetIO().AddInputCharacter('g');draw(nullptr,0,1);
    Require(nav.Editing()&&nav.Draft()=="gg","Typing on the hub's chat box did not start it with the letters");
    draw(nullptr,0,2);ImGui::GetIO().AddInputCharacter('!');draw(nullptr,0,1);
    Require(nav.Draft()=="gg!","The hub's chat field did not take the keyboard's typing");
    draw("hub-chat-typing-keys");
    ImGui::GetIO().AddKeyEvent(ImGuiKey_Enter,true);draw(nullptr,0,1);ImGui::GetIO().AddKeyEvent(ImGuiKey_Enter,false);draw(nullptr,0,2);
    Require(!nav.Editing()&&nav.Screen()=="tournament-hub","Enter did not send the hub's chat message");
    // The pad again, as the shots after these expect.
    draw(nullptr,MenuInput::Up,1);draw(nullptr,0,2);
}
template<class Draw,class Page>
void ShootHub(sf4e::ui::ApplicationShell& shell,sf4e::ui::ShellView& view,const Draw& draw,const Page& page){
    using namespace sf4e;using namespace sf4e::ui;
    auto& id=view.identity;const auto kept=id;
    id=netplay::IdentityView{};id.requestId=view.identityRequest;id.known=true;id.state="ready";
    id.fingerprint="j25zrhe6-pmdhvlja";id.emberId="emb1_j25zrhe6yjirrt6lgivzsqfrlszk3sqwxwoa6k2xtkugpmdhvlja";
    id.bridges={{"brg_00000000-0000-4000-8000-000000000001",IdentityPanel::EmberService,"Ember"}};
    id.inspected=id.bridges[0];id.inspectedDesk="https://brackets.example";id.deskAccess={true,true,true};
    const auto set=[](const char* setId,int round,const char* a,const char* b,const char* state,int sa=0,int sb=0){
        netplay::DeskSet s;s.id=setId;s.round=round;s.players[0]=a;s.players[1]=b;s.state=state;
        s.roundLabel=round<0?"Losers Round "+std::to_string(-round):"Round "+std::to_string(round);
        s.score[0]=sa;s.score[1]=sb;s.scored=sa||sb;s.revision="1";if(*a&&*b&&std::string(state)!="waiting")s.matchId=std::string("emt_")+setId;
        if(*a)s.entries[0]=std::string("emb_")+a;if(*b)s.entries[1]=std::string("emb_")+b;return s;};
    std::vector<netplay::DeskSet> sets={set("r1-1",1,"Ashgrove","Minnow","done",2,0),set("r1-2",1,"Kuro","Velvet","done",1,2),
        set("r2-1",2,"Ashgrove","Velvet","playing",1,1),set("r2-2",2,"Daigo Fan","Okonomi","playing",2,0),
        set("l1-1",-1,"Ryu Main","Pinwheel","playing",1,0),set("l1-2",-1,"Cobalt","Lumen","waiting"),set("r3-1",3,"Minnow","Kuro","not_ready")};
    netplay::DeskEvent live;live.id="larpscup";live.title="LarpsCup";live.status="live";live.signedUp=10;live.gamesToWin=2;live.doubleElimination=true;
    id.deskEvents={live};id.deskEvent="larpscup";id.deskSets=sets;
    id.deskBoard.event="larpscup";id.deskBoard.title="LarpsCup";id.deskBoard.state="live";id.deskBoard.rounds=3;id.deskBoard.gamesToWin=2;
    id.deskBoard.streamSet="r2-1";id.deskBoard.streamQueue={"r3-1"};id.deskBoard.onDeck.set="r3-1";id.deskBoard.onDeck.ready[0]=true;
    auto& h=id.hub;h.event="larpscup";h.title="LarpsCup";h.status="live";h.format="double";h.gamesToWin=2;h.archiveEvent="LarpsCup";h.sets=sets;
    // Three stream tables: the organizer's (a live set, the set on deck and a replay queued), Minnow's and Quill's (a replay playing).
    const auto item=[](const char* token){return netplay::ParseHubItem(token);};
    netplay::HubStream s1;s1.n=0;s1.table=1;s1.current=item("r2-1");s1.onDeck=item("r3-1");s1.queue={item("r3-1"),item("replay:r1-2")};
    s1.overlayUrl="https://brackets.example/overlay/larpscup/scoreboard?stream=1";
    netplay::HubStream s2;s2.n=1;s2.table=2;s2.current=item("l1-1");s2.streamerDiscord="d_minnow";s2.streamerName="Minnow";
    netplay::HubStream s3;s3.n=2;s3.table=3;s3.current=item("replay:r1-1:2");s3.onDeck=item("r2-2");s3.queue={item("r2-2")};s3.streamerDiscord="d_quill";s3.streamerName="Quill";
    h.streams={s1,s2,s3};
    {netplay::HubReplay r;r.set="r1-1";r.matchId="emt_r1-1";r.round="Round 1";r.players[0]="Ashgrove";r.players[1]="Minnow";r.score[0]=2;r.scored=true;r.games=2;
     netplay::HubReplay q=r;q.set="r1-2";q.matchId="emt_r1-2";q.players[0]="Kuro";q.players[1]="Velvet";q.score[0]=1;q.score[1]=2;q.games=3;h.replays={q,r};}
    h.chat={{1,1794510000,"d_org","Ember Player","Set 5 is on Stream 1"},{2,1794510030,"d_velvet","Velvet","gg game 2"},{3,1794510050,"d_kuro","Kuro","one sec, pad"},
        {4,1794510070,"d_org","Ember Player","Kuro you are on deck, join your set room please"},{5,1794510090,"d_minnow","Minnow","ready"}};
    h.chatLast=5;
    h.present={{"d_minnow","Minnow","streamer"},{"d_kuro","Kuro","player"},{"d_ryu","Ryu Main","player"},{"d_marlowe","Marlowe","viewer"}};
    h.entrants={{"d_ash","Ashgrove","emb_Ashgrove",true},{"d_velvet","Velvet","emb_Velvet",true},{"d_minnow","Minnow","emb_Minnow",true},
        {"d_kuro","Kuro","emb_Kuro",true},{"d_ryu","Ryu Main","emb_Ryu Main",true},{"d_lumen","Lumen","emb_Lumen",false}};
    // The organizer: Organize opens the live tournament's hub.
    h.role="organizer";h.myStream=0;
    page("tournament-desk");draw(nullptr,0,8);draw("hub-organizer");
    Require(shell.Navigation().Screen()=="tournament-hub","Organize did not open the live tournament's hub");
    // A player with their own set under way, from Tournaments' list of their events.
    h.role="player";h.myStream=-1;h.meSet="l1-1";h.meMatch="emt_l1-1";id.hubEvents={{"larpscup","LarpsCup","live","player"}};
    page("tournament-matches");draw(nullptr,0,6);
    {std::vector<MenuEntry> shown;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& e){shown=e;});draw(nullptr,0,1);SetMenuEntriesProbe({});
     shell.Navigation().Focus("hb-event:larpscup",shown);draw(nullptr,MenuInput::Select,1);draw(nullptr,0,6);}
    Require(shell.Navigation().Screen()=="tournament-hub","A player's event did not open its hub");
    draw("hub-player");
    // Their set queued at table 2, whose streamer is away: Waiting for table 2 on their card.
    {auto& seat=h.meSeat;seat.state=netplay::HubSeat::State::Wait;seat.event="larpscup";seat.set="l1-1";seat.matchId="emt_l1-1";seat.table=2;seat.n=1;seat.place=2;}
    h.streams[1].streamerHere=false;
    draw(nullptr,0,4);draw("hub-player-waiting");
    h.meSeat=netplay::HubSeat{};h.streams[1].streamerHere=true;draw(nullptr,0,4);
    ShootHubChat(shell,draw);
    // The second streamer.
    h.role="streamer";h.myStream=1;h.meSet.clear();h.meMatch.clear();id.hubEvents[0].role="streamer";
    draw(nullptr,0,6);draw("hub-streamer");
    id=kept;shell.Navigation().Home();draw(nullptr,0,2);
}
}
