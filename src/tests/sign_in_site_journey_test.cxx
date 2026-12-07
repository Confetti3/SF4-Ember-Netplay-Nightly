// Discord's browser sign-in as the Ember ID screens run it, and the
// tournament desk on Ember's bracket site. Run from the identity journey
// test's main.
#include "identity_journey_support.hxx"
#include <nlohmann/json.hpp>
namespace {
const std::string ember=SF4E_EMBER_SERVICE;

// A ready Ember ID that trusts Ember's own service.
void Ready(Journey& h){
 auto& id=h.view.identity;id.known=true;h.ready();id.bridges={{"brg_1",ember,"Ember"}};h.Frame();
}
// Answers until the profile of Ember's own service is asked for, then gives it.
void Profile(Journey& h){
 using sf4e::netplay::IdentityOp;
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Ember's own service was not read");
 h.view.identity.inspected=h.view.identity.bridges[0];h.answer();
}
// A service that offers Discord sign-in and keeps Discord accounts.
void Both(Journey& h){
 auto& id=h.view.identity;id.inspected=id.bridges[0];id.inspectedDiscord=id.inspectedDiscordAccounts=true;
}
// A Discord sign-in waiting for the browser, through a connect link.
void DiscordWaiting(Journey& h){
 using sf4e::netplay::IdentityOp;auto& id=h.view.identity;
 h.view.tournament.connect.bridge="brg_1";++h.view.tournament.connect.sequence;h.Frame(0,2);
 Check(h.until(IdentityOp::BridgeInspect),"The connect link did not read its service");
 Both(h);h.answer();
 Check(h.until(IdentityOp::DiscordStatus),"The connect link did not read Discord's account");
 id.discordUser.clear();id.discordName.clear();h.answer();
 Check(h.sent().back()->op==IdentityOp::DiscordConnect,"The connect link did not open Discord");
 h.answer();
 Check(h.row("dc-waiting")!=nullptr,"Discord is not waited for");
}

// Discord's change of account keeps the wait already running as it always has.
void DiscordKeepsItsWait(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);auto& id=h.view.identity;h.untilLimit=12;
 DiscordWaiting(h);
 h.Screen("linked-accounts");
 Check(h.until(IdentityOp::BridgeInspect),"Linked accounts did not read the service");
 id.inspected=id.bridges[0];id.inspectedDiscord=true;h.answer();
 Check(h.until(IdentityOp::DiscordStatus),"Linked accounts did not read Discord's account");
 h.answer();for(int i=0;i<4;++i)h.answer();
 Check(h.row("id-discord-connect")&&h.row("id-discord-connect")->enabled,"Discord's row offers no Connect while it waits");
 h.Choose("id-discord-connect");
 Check(h.sent().back()->op==IdentityOp::DiscordConnect&&h.sent().back()->bridge=="brg_1","Connect did not open Discord again");
 Check(h.count(IdentityOp::DiscordCancel)==0,"Opening Discord again cancelled its own sign-in");
 h.Screen(DiscordConnectScreen);
 Check(h.row("dc-waiting")&&!h.row("dc-progress"),"Opening Discord again stopped showing the wait");
 h.answer(false,"browser_unavailable");
 h.Frame(0,300);
 Check(h.sent().back()->op==IdentityOp::DiscordStatus&&h.sent().back()->bridge=="brg_1","The wait stopped reading the account");
 Check(h.count(IdentityOp::DiscordCancel)==0,"The wait was cancelled");
}

// Connect Discord started again while Discord's own page is waited for ends
// that sign-in on its service first.
void DiscordGoEndsItsWait(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);auto& id=h.view.identity;h.untilLimit=12;
 DiscordWaiting(h);
 // The service is forgotten, so Connect Discord offers to set it up again.
 id.bridges.clear();h.Screen("home");h.Screen(DiscordConnectScreen);
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Connect Discord did not look Ember's service up");
 id.inspected={"brg_1",ember,"Ember"};h.answer();for(int i=0;i<4;++i)h.answer();
 Check(h.row("dc-go")!=nullptr,"Connect Discord does not offer to start again");
 const auto cancels=h.count(IdentityOp::DiscordCancel);
 h.Choose("dc-go");h.Frame(0,2);
 Check(h.count(IdentityOp::DiscordCancel)==cancels+1,"Starting again did not end Discord's waiting sign-in");
}

// A link for the service Discord's page was opened for, from Linked
// accounts, shows that sign-in rather than opening a second page.
void LinkForTheWaitedService(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);auto& id=h.view.identity;h.untilLimit=12;
 h.Screen("linked-accounts");
 Check(h.until(IdentityOp::BridgeInspect),"Linked accounts did not read the service");
 id.inspected=id.bridges[0];id.inspectedDiscord=true;h.answer();
 Check(h.until(IdentityOp::DiscordStatus),"Linked accounts did not read Discord's account");
 id.discordUser.clear();id.discordName.clear();h.answer();for(int i=0;i<4;++i)h.answer();
 h.Choose("id-discord-connect");
 Check(h.sent().back()->op==IdentityOp::DiscordConnect,"Connect did not open Discord");
 h.answer();
 const auto opened=h.count(IdentityOp::DiscordConnect);
 h.view.tournament.connect.bridge="brg_1";h.view.tournament.connect.sequence=1;h.Frame(0,2);
 for(int i=0;i<8;++i)h.answer();
 Check(h.count(IdentityOp::DiscordConnect)==opened&&h.count(IdentityOp::DiscordCancel)==0,
  "A link for the service Discord's page waits on started the sign-in again");
}

// Connect Discord with an account connected on a service that keeps Discord
// accounts but does not offer Discord sign-in: the account can be unlinked,
// but another one cannot be connected. Where sign-in is offered, it can.
void DiscordChangeNeedsSignIn(){
 using namespace sf4e;using netplay::IdentityOp;
 for(const bool offered:{false,true}){
  Journey h;Ready(h);auto& id=h.view.identity;h.untilLimit=12;
  h.Screen(DiscordConnectScreen);
  Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Connect Discord did not read Ember's service");
  id.inspected=id.bridges[0];id.inspectedDiscord=offered;id.inspectedDiscordAccounts=true;h.answer();
  Check(h.until(IdentityOp::DiscordStatus),"Connect Discord did not read Discord's account");
  id.discordUser="274220342558756145";id.discordName="player1";h.answer();for(int i=0;i<4;++i)h.answer();
  Check(h.row("dc-connected")&&h.row("id-discord-remove")&&h.row("id-discord-remove")->enabled,"A connected Discord account cannot be unlinked");
  Check(h.row("id-discord-connect")&&h.row("id-discord-connect")->enabled==offered,
   offered?"Another Discord account cannot be connected where sign-in is offered":"Another Discord account is offered where sign-in is off");
 }
}

// Signing in again finishes at once: the service connects the account anew,
// which its read says, so the wait does not run to its deadline. So does
// another account that connected at the same time. A read of the connection
// the page started from does not.
void ConnectedAgain(){
 using namespace sf4e;using netplay::IdentityOp;
 for(const bool same:{true,false}){
  Journey h;Ready(h);auto& id=h.view.identity;h.untilLimit=12;
  const auto set=[&](const char* user,const char* name,std::uint64_t at){id.discordUser=user;id.discordName=name;id.discordConnectedAt=at;};
  h.Screen(DiscordConnectScreen);
  Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Connect Discord did not read Ember's service");
  id.inspected=id.bridges[0];id.inspectedDiscord=id.inspectedDiscordAccounts=true;h.answer();
  Check(h.until(IdentityOp::DiscordStatus),"Connect Discord did not read Discord's account");
  set("111","player1",10);h.answer();for(int i=0;i<4;++i)h.answer();
  Check(h.row("dc-connected")&&h.row("id-discord-connect")&&h.row("id-discord-connect")->enabled,"Another account is not offered");
  h.Choose("id-discord-connect");
  Check(h.sent().back()->op==IdentityOp::DiscordConnect,"Connect did not ask the helper to open the page");
  h.answer();
  Check(h.row("dc-waiting")!=nullptr,"The page is not waited for");
  h.Frame(0,300);
  Check(h.sent().back()->op==IdentityOp::DiscordStatus,"The account was not read while waiting");
  h.answer();
  Check(h.row("dc-waiting")!=nullptr,"The connection the page started from ended the wait");
  if(same)set("111","player1",20);else set("222","player2",10);
  h.Frame(0,300);
  Check(h.until(IdentityOp::DiscordStatus),"The account was not read again after the connection changed");
  h.answer();
  const char* name=same?"player1":"player2";
  Check(h.status==loc::Tf("connect.done",name)&&!h.row("dc-waiting")&&h.row("dc-connected"),
   same?"Signing in again with the same account did not finish":"Another account connected at the same time did not finish");
 }
}
// True when a hub read for `event` was sent.
bool HubReadOf(const Journey& h,const char* event){
 for(const auto* r:h.sent())if(r->op==sf4e::netplay::IdentityOp::HubRead&&r->target==event)return true;return false;}
// The organizer runs a tournament on the bracket site Ember's own service
// names, from the Tournaments area's Organize tab alone: offered once the
// service names a site, the invite asked for until it is redeemed, a
// tournament made from its title with its date, format, first-to and cap
// saved as they change, moved through its states as the site allows, its
// bracket started, a set held and a game decided, and a draft deleted.
// Tournaments on Online play opens Setup until it is done, then the matches; Setup's
// X does the first step left; LB / RB move along the tabs; on the run page
// X holds the set focused and Y opens it.
void TournamentsArea(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;auto& id=h.view.identity;id.known=true;id.state="disabled";h.Frame();
 h.Screen("online");h.Choose("tournaments");
 Check(h.trail()=="home>online>tm-setup"&&h.row("tm-id")&&h.row("tm-id")->value==loc::T("tm.setup.fix"),"Tournaments did not open Setup with the Ember ID to make");
 h.Press(MenuInput::Fighter);
 Check(h.until(IdentityOp::Enable),"Setup's X did not make the Ember ID");
 Ready(h);id.inspected=id.bridges[0];id.inspectedDesk="https://brackets.example";h.Screen("online");h.Choose("tournaments");
 Check(h.shell.Navigation().Screen()=="tournament-matches","Tournaments did not open the matches once set up");
 h.Press(MenuInput::NextTab);
 Check(h.shell.Navigation().Screen()=="tm-bracket","RB did not move to the bracket");
 h.Press(MenuInput::NextTab);
 Check(h.shell.Navigation().Screen()=="tournament-desk","RB did not move to Organize");
 h.Press(MenuInput::PrevTab);h.Press(MenuInput::PrevTab);
 Check(h.shell.Navigation().Screen()=="tournament-matches"&&h.trail()=="home>online>tournament-matches","LB did not move back, or a tab stacked on another");
 const auto& sent=[&]{return h.sent().back();};
 netplay::DeskEvent live;live.id="t1";live.title="Weekly";live.status="live";id.deskEvents={live};id.deskEvent="t1";
 netplay::DeskSet set;set.id="r1-1";set.round=1;set.players[0]="Kuro";set.players[1]="Velvet";set.state="waiting";set.revision="2";id.deskSets={set};
 id.deskAccess={true,false,true};
 // The hub as the helper reads it: the organizer's hub draws the desk.
 id.hub.event="t1";id.hub.title="Weekly";id.hub.status="live";id.hub.role="organizer";id.hub.sets={set};
 h.Screen("tournament-desk");Profile(h);for(int i=0;i<6;++i)h.answer();
 // A live tournament's desk opens by itself, in its hub, which reads the event.
 Check(h.shell.Navigation().Screen()=="tournament-hub","Organize did not open the live tournament's desk");
 for(int i=0;i<6&&!h.count(IdentityOp::HubRead);++i){h.Frame(0,12,1.f);h.answer();}
 Check(h.count(IdentityOp::HubRead)&&HubReadOf(h,"t1"),"The hub did not read its event");
 for(int i=0;i<3;++i)h.answer();
 h.Choose("dk-set:r1-1");
 Check(h.until(IdentityOp::DeskAct)&&sent()->target=="/tournaments/t1/sets/r1-1/call","Select on a waiting set did not call it");
 for(int i=0;i<3;++i)h.answer();
 h.FocusOn("dk-set:r1-1");h.Press(MenuInput::Fighter);
 Check(h.until(IdentityOp::DeskAct)&&sent()->target=="/tournaments/t1/sets/r1-1/hold"&&sent()->command==R"({"held":true})","X on a set did not hold it");
 for(int i=0;i<3;++i)h.answer();
 h.FocusOn("dk-set:r1-1");h.Press(MenuInput::Options);
 Check(h.shell.Navigation().Screen()=="tournament-hub"&&h.row("dk-close")&&!h.row("dk-set:r1-1"),"Y on a set did not open its card in place");
 // An organizer who also plays (gap 15): their own set says so, its decisions
 // warn, the run page leads back to it, and their matches lead to the desk.
 Check(!h.row("dk-own"),"Another's set was taken for the organizer's own");
 netplay::tournament::Assignment mine;mine.matchId="emt_own";mine.state="ready";mine.profile="ember-room-v1";mine.gamesToWin=2;
 h.view.tournament.list.bridge=id.bridges[0].id;h.view.tournament.list.items={mine};
 id.deskSets[0].matchId="emt_own";id.deskSets[0].state="needs_review";id.deskSets[0].games={{"att_1","","review"}};h.Frame(0,3);
 Check(h.row("dk-own")&&h.row("dk-own")->label==loc::T("desk.own_warning"),"The organizer's own set does not warn");
 Check(h.row("dk-win:0:att_1")&&h.row("dk-win:0:att_1")->detail==loc::T("desk.own_decide_detail"),"Deciding their own set does not warn the organizer");
 netplay::DeskSet other;other.id="r1-2";other.round=1;other.players[0]="Ash";other.players[1]="Minnow";other.state="waiting";other.revision="1";
 id.deskSets.push_back(other);
 // Close on the card (a toast about the organizer's own match may hold B here).
 h.Choose("dk-close");h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="tournament-hub"&&!h.row("dk-close"),"Close did not close the set's card");
 Check(h.row("dk-myset")&&h.index("dk-myset")==0,"The run page does not lead the organizer back to their set");
 // The drawn desk's columns: Right from what needs the organizer reaches the live sets, then Up next.
 Check(h.row("dk-myset")->right=="dk-set:r1-1"&&h.row("dk-set:r1-1")->left=="dk-myset"&&h.row("dk-set:r1-1")->right=="dk-set:r1-2",
  "Left and Right do not step between the desk's columns");
 Check(h.row("dk-set:r1-1")&&h.row("dk-set:r1-1")->value.find(loc::T("desk.own_set"))==0,"The organizer's own set is not marked on the run page");
 h.Choose("dk-myset");
 Check(h.shell.Navigation().Screen()=="tournament-matches","My set did not open the organizer's matches");
 Check(h.row("tm-desk"),"The organizer's matches do not lead to the desk");
 h.Choose("tm-desk");
 Check(h.shell.Navigation().Screen()=="tournament-hub","The desk switch did not open the live tournament");
}
// Organize with a tournament under way opens its desk and keeps it: refreshes do not move the
// organizer off it, and leaving for another tab and coming back to Organize shows the desk again.
void OrganizeKeepsTheDesk(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);auto& id=h.view.identity;
 id.inspectedDesk="https://brackets.example";id.deskAccess={true,true,true};
 netplay::DeskEvent live;live.id="larpscup";live.title="LarpsCup";live.status="live";live.actions={"reset","cancel"};
 netplay::DeskEvent soon;soon.id="org-test-1";soon.title="Org test";soon.status="sign_ups";
 id.deskEvents={soon,live};
 netplay::DeskSet done;done.id="r1-2";done.round=1;done.players[0]="Kuro";done.players[1]="Velvet";done.state="done";done.scored=true;done.score[0]=2;
 netplay::DeskSet open;open.id="r1-1";open.round=1;open.players[0]="FRaccie";open.players[1]="larps";open.state="playing";open.matchId="emt_215cf9be";
 id.deskEvent="larpscup";id.deskSets={open,done};
 id.hub.event="larpscup";id.hub.title="LarpsCup";id.hub.status="live";id.hub.role="organizer";id.hub.sets={open,done};
 h.Screen("online");h.shell.Navigation().Push("tournament-matches");h.Frame();
 Profile(h);
 h.Press(MenuInput::NextTab);h.Press(MenuInput::NextTab);h.Frame(0,4);
 Check(h.shell.Navigation().Screen()=="tournament-hub","Organize with a live tournament did not open its desk");
 for(int i=0;i<3;++i){h.Frame(0,12,1.f);for(int k=0;k<6;++k)h.answer();
  Check(h.shell.Navigation().Screen()=="tournament-hub","A refresh moved the organizer off the desk");}
 h.Press(MenuInput::PrevTab);h.Frame(0,4);
 Check(h.trail()=="home>online>tm-bracket","LB on the desk did not go to the Bracket tab in its place");
 h.Press(MenuInput::NextTab);h.Frame(0,4);
 Check(h.shell.Navigation().Screen()=="tournament-hub","Coming back to Organize did not show the desk again");
 h.Press(MenuInput::Back);h.Frame(0,4);
 Check(h.shell.Navigation().Screen()=="tournament-desk","Back from the desk did not go to Organize's list");
 h.Frame(0,12,1.f);for(int k=0;k<6;++k)h.answer();
 Check(h.shell.Navigation().Screen()=="tournament-desk","Organize's list opened the desk again after Back");
}
void DeskInGame(){
 using namespace sf4e;using netplay::IdentityOp;
 {Journey plain;Ready(plain);plain.Screen("tournament-desk");Profile(plain);for(int i=0;i<6;++i)plain.answer();
  Check(!plain.row("dk-new")&&plain.row("dk-checking"),"The desk was offered on a service without a bracket site");}
 Journey h;Ready(h);auto& id=h.view.identity;
 const auto settle=[&]{for(int i=0;i<6;++i)h.answer();};
 const auto& sent=[&]{return h.sent().back();};
 id.inspectedDesk="https://brackets.example";h.Screen("tournament-desk");Profile(h);
 Check(h.until(IdentityOp::DeskRead)&&sent()->target.empty(),"The desk did not read the tournaments");
 id.deskAccess={true,true,false};settle();
 Check(h.row("dk-invite")&&h.row("tm-ask")&&!h.row("dk-new"),"The invite, and who to ask for one, were not asked for first");
 h.Choose("dk-invite");h.type("ABCDE-FGHJK");
 Check(sent()->op==IdentityOp::DeskRedeem&&sent()->command=="ABCDE-FGHJK","The invite was not redeemed");
 id.deskAccess={true,true,true};settle();
 Check(h.row("dk-new")&&h.row("dk-new")->enabled&&h.row("dk-open"),"A new tournament cannot be made in the game");
 h.Choose("dk-new");settle();
 Check(h.shell.Navigation().Screen()=="desk-draft"&&h.row("dk-d-title")&&!h.row("dk-d-ft"),"A new tournament does not start with its title");
 h.Choose("dk-d-title");h.type("Thursday");
 Check(sent()->op==IdentityOp::DeskAct&&sent()->target=="/tournaments"&&sent()->command==R"({"title":"Thursday"})","The title did not make a tournament");
 id.deskMade="t9";h.answer();id.deskMade.clear();
 netplay::DeskEvent made;made.id="t9";made.title="Thursday";made.status="draft";made.actions={"plan","cancel"};id.deskEvents={made};
 for(int i=0;i<3&&!h.row("dk-d-ft");++i)h.answer();
 Check(h.row("dk-d-ft")&&h.row("dk-d-checkin")&&h.row("dk-d-discord")&&h.row("dk-d-delete"),"The draft does not offer its settings");
 h.FocusOn("dk-d-day");h.Press(MenuInput::Right);
 Check(sent()->target=="/tournaments/t9"&&sent()->command.find("\"starts_at\":")!=std::string::npos,"The date was not saved on the site");
 settle();
 h.FocusOn("dk-d-ft");h.Press(MenuInput::Right);
 Check(sent()->target=="/tournaments/t9"&&sent()->command==R"({"games_to_win":3})","The first-to was not saved on the site");
 settle();
 h.FocusOn("dk-d-format");h.Press(MenuInput::Right);
 Check(sent()->target=="/tournaments/t9"&&sent()->command==R"({"format":"double"})","The format was not saved on the site");
 settle();
 h.FocusOn("dk-d-cap");h.Press(MenuInput::Right);
 Check(sent()->target=="/tournaments/t9"&&sent()->command==R"({"cap":8})","The cap was not saved on the site");
 settle();
 h.Choose("dk-d-open");settle();
 Check(h.shell.Navigation().Screen()=="desk-event"&&h.row("dk-move:plan")&&h.row("dk-move:cancel")&&!h.row("dk-start"),
  "The tournament does not offer the moves the site allows");
 h.Choose("dk-move:plan");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(sent()->target=="/tournaments/t9/state"&&sent()->command==R"({"action":"plan"})","The move was not sent");
 id.deskEvents[0].status="sign_ups";id.deskEvents[0].actions={"close_sign_ups","start","cancel"};settle();
 Check(h.row("dk-start")&&h.row("dk-start")->enabled,"Start was not offered once the site allowed it");
 h.Choose("dk-start");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(sent()->target=="/tournaments/t9/state"&&sent()->command==R"({"action":"start"})","Start was not sent");
 id.deskEvents[0].status="live";id.deskEvents[0].actions={"reset","cancel"};
 {
  // Each poll reads the list of tournaments and the shown one's sets: the second read is not dropped as the same as the first.
  const auto before=h.sent().size();
  for(int i=0;i<8;++i)h.answer();
  bool listed=false,sets=false;
  for(auto i=before;i<h.sent().size();++i)if(h.sent()[i]->op==IdentityOp::DeskRead){
   if(h.sent()[i]->target.empty())listed=true;
   else if(h.sent()[i]->target=="t9"&&h.sent()[i]->command.empty())sets=true;
  }
  Check(listed&&sets,"The desk read its tournaments but never the live one's sets");
 }
 netplay::DeskSet set;set.id="r1-1";set.roundLabel="Final";set.round=1;set.players[0]="Kuro";set.players[1]="Velvet";set.state="needs_review";
 set.matchId="emt_1";set.revision="4";set.games={{"att_1","","review"}};set.entries[0]="emb_kuro";set.entries[1]="emb_velvet";
 id.deskEvent="t9";id.deskSets={set};settle();
 Check(!h.row("dk-edit")&&h.row("dk-set:r1-1"),"A live tournament's sets are not shown, or its settings still change");
 h.Choose("dk-set:r1-1");
 Check(h.until(IdentityOp::DeskRead)&&sent()->target=="t9"&&sent()->command=="r1-1","The set's games were not read");
 settle();
 // A set being played is held game by game, put on stream and watched; it is not called.
 Check(!h.row("dk-call")&&!h.row("dk-hold")&&h.row("dk-hold-start")&&h.row("dk-hold-start")->label==loc::T("desk.hold_start"),
  "A set being played does not offer to hold its next game");
 // On the card, an action that cannot be taken back asks once more on its own button.
 const auto sentBefore=h.sent().size();
 h.Choose("dk-hold-start");
 Check(h.sent().size()==sentBefore&&h.row("dk-hold-start")->label==loc::Tf("desk.card.confirm",loc::T("desk.hold_start")),"Hold start did not ask once more on its button");
 h.Choose("dk-hold-start");
 Check(sent()->target=="/tournaments/t9/sets/r1-1/hold"&&sent()->command==R"({"held":true})","Hold start was not sent");
 id.deskSets[0].startHeld=true;settle();
 Check(h.row("dk-hold-start")&&h.row("dk-hold-start")->label==loc::T("desk.release_start"),"A held start does not offer to let it go");
 id.deskBoard.event="t9";id.deskBoard.streamSet="r2-1";id.deskBoard.streamQueue={"r1-1","r3-1"};
 h.Choose("dk-stream-this");
 Check(sent()->target=="/tournaments/t9/stream"&&sent()->command==R"({"queue":["r3-1"],"set":"r1-1"})","Put on stream did not switch the stream set");
 settle();
 const auto plays=h.played().size();
 h.Choose("dk-watch");
 Check(sent()->target=="/tournaments/t9/sets/r1-1/watch"&&h.played().size()==plays,"Watch did not ask the site first, or watched before it said yes");
 h.answer();
 Check(h.played().size()==plays+1&&h.played().back()->op==netplay::tournament::Command::Op::Watch&&h.played().back()->matchId=="emt_1",
  "Watch did not watch the set's match once the site let the organizer in");
 Check(h.played().back()->event=="t9","A watch from the desk does not follow the event's stream");
 settle();
 h.Choose("dk-draw:att_1");h.Choose("dk-draw:att_1");
 const auto decided=nlohmann::json::parse(sent()->command);
 Check(sent()->target=="/tournaments/t9/sets/r1-1/adjudications"&&decided.value("kind","")=="game_result"&&decided.value("draw",false)&&
  decided.value("attempt_id","")=="att_1"&&decided.value("expected_revision","")=="4","A draw was not sent for the game");
 settle();
 // Fix result turns the card into its draft: a score stepped makes its player the winner, Save asks once more; B drops the draft.
 h.Choose("dk-fix");
 Check(h.row("dk-fix-score:0")&&h.row("dk-fix-save")&&!h.row("dk-fix-save")->enabled,"Fix result did not open its draft on the card");
 h.FocusOn("dk-fix-score:1");h.Press(MenuInput::Right);
 Check(h.row("dk-fix-score:1")->value=="1"&&h.row("dk-fix-score:1")->valueHighlighted&&h.row("dk-fix-save")->enabled,"A score step did not make its player the winner");
 h.Choose("dk-fix-dq:0");h.Choose("dk-fix-save");
 Check(h.row("dk-fix-save")->label==loc::Tf("desk.card.confirm",loc::Tf("desk.fix.change_dq","Kuro"))&&!h.row("dk-fix-score:0")->enabled,
  "A disqualification did not stop the score, or Save did not ask once more");
 h.Press(MenuInput::Back);h.Frame(0,3);
 Check(h.row("dk-fix")&&!h.row("dk-fix-save"),"B did not drop the draft");
 // Saved, the fix goes to the site's route, naming players by Ember ID, and the card closes.
 h.Choose("dk-fix");h.FocusOn("dk-fix-score:1");h.Press(MenuInput::Right);h.Press(MenuInput::Right);
 h.Choose("dk-fix-save");h.Choose("dk-fix-save");
 const auto fixed=nlohmann::json::parse(sent()->command);
 Check(sent()->target=="/tournaments/t9/sets/r1-1/fix"&&fixed.value("action","")=="score"&&fixed["scores"]==nlohmann::json({{"emb_kuro",0},{"emb_velvet",2}}),
  "The fixed score was not sent by the players' Ember IDs");
 settle();
 Check(!h.row("dk-fix-save")&&h.row("dk-set:r1-1"),"Saving the fix did not close the card");
 h.Choose("dk-set:r1-1");settle();h.Choose("dk-fix");h.Choose("dk-fix-dq:1");h.Choose("dk-fix-save");h.Choose("dk-fix-save");
 Check(nlohmann::json::parse(sent()->command)==nlohmann::json({{"action","dq"},{"player","emb_velvet"},{"reason","Fixed at the tournament desk"}}),
  "A disqualification was not sent by the player's Ember ID");
 settle();
 // On deck: Go now asks the site to let go of the stream's held set; the break steps from 1 min to 2 min.
 id.deskBoard.onDeck.set="r1-1";id.deskBoard.onDeck.breakSeconds=60;settle();
 h.Choose("dk-go-now");
 Check(sent()->target=="/tournaments/t9/streams/0/go"&&sent()->command=="{}","Go now did not let the set on deck start");
 settle();
 h.FocusOn("dk-break");h.Press(MenuInput::Right);
 Check(sent()->target=="/tournaments/t9/stream"&&sent()->command==R"({"break_secs":120})","The break was not stepped on the site");
 settle();
 // The break Off: the set on stream ended and the table moved on to the next, which waits
 // there held with nothing on deck. Go now starts it; a set on stream not held offers none.
 id.deskBoard.onDeck={};id.deskBoard.streamSet="r1-1";id.deskSets[0].state="waiting";id.deskSets[0].startHeld=false;settle();
 Check(!h.row("dk-go-now"),"Go now was offered with no set held for the stream");
 id.deskSets[0].startHeld=true;settle();
 Check(h.row("dk-go-now")&&h.row("dk-go-now")->enabled,"Go now was not offered for the held set on stream");
 h.Choose("dk-go-now");
 Check(sent()->target=="/tournaments/t9/streams/0/go"&&sent()->command=="{}","Go now did not let the held set on stream start");
 settle();
 id.deskBoard.streamSet.clear();id.deskSets[0].state="needs_review";settle();
 // A draft is deleted from its setup.
 netplay::DeskEvent other;other.id="t10";other.title="Friday";other.status="draft";id.deskEvents={other};
 h.Screen("tournament-desk");settle();
 h.Choose("dk-event:t10");settle();
 h.Choose("dk-d-delete");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(sent()->op==IdentityOp::DeskStop&&sent()->target=="t10","Deleting the draft was not asked for");
 Check(h.shell.Navigation().Screen()=="tournament-desk","Deleting the draft did not go back to the tournaments");
}
// Every set queued on a stream table is held, not only the one on deck, so a
// set whose start is held asks the site where it stands for as long as the hold
// lasts: its screen says "next on stream" from that answer alone.
void HeldSetAsksItsSeat(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);
 const auto asks=[&]{std::size_t n=0;for(const auto* r:h.sent())n+=r->op==IdentityOp::HubRead&&r->target.empty()&&r->command=="emt_held";return n;};
 const auto run=[&](int seconds){for(int i=0;i<seconds;++i){h.Frame(0,1,1.f);if(!h.sent().empty())h.answer();}};
 // What Home reads by itself is answered first.
 run(8);
 auto& t=h.view.tournament;t.phase=netplay::tournament::Phase::InRoom;t.bridgeId=h.view.identity.bridges[0].id;t.matchId="emt_held";
 run(8);
 Check(!asks(),"A set that is not held asked the site for its seat");
 t.heldForStream=true;h.view.identity.linkSeatMatch="emt_held";
 run(3);
 Check(asks()==1,"A held set did not ask the site where it stands");
 run(12);
 Check(asks()>=2&&asks()<=4,"A held set did not ask again every few seconds");
 // Another service's match has no hub to ask.
 t.heldForStream=false;run(2);
 const auto before=asks();
 t.heldForStream=true;t.bridgeId="brg_other";run(8);
 Check(asks()==before,"A set of another service asked Ember's site for its seat");
 // The hold let go: nothing more is asked.
 t.bridgeId=h.view.identity.bridges[0].id;t.heldForStream=false;run(12);
 Check(asks()==before,"A set no longer held still asked for its seat");
}

// A table's streamer reads their real table on the event's card: the site's
// word, else the hub's once it was read for that event. Never a guessed table 2.
void StreamerCardNamesTheRealTable(){
 using namespace sf4e;
 Journey h;Ready(h);auto& id=h.view.identity;
 id.hubEvents={{"t3","Weekly","live","streamer"}};
 h.Screen("tournament-matches");h.Frame(0,3);
 const auto word=[&]{h.Frame(0,2);const auto* card=h.row("hb-event:t3");return card?card->detail:std::string("no card");};
 Check(word()==loc::T("hub.role_streamer_any"),"A streamer's card guessed a table nobody named");
 id.hubEvents[0].stream=2;
 Check(word()==loc::Tf("hub.role_streamer",3),"A streamer's card did not name the table the site gave");
 id.hubEvents[0].stream=-1;id.hub.event="t3";id.hub.role="streamer";id.hub.myStream=3;
 Check(word()==loc::Tf("hub.role_streamer",4),"A streamer's card did not name the table its hub gave");
 id.hub.event="other";
 Check(word()==loc::T("hub.role_streamer_any"),"Another event's hub named this event's table");
}
// Go now on a table's card starts the set that waits on the table, not only the one on deck:
// with the break Off the table moves on to the next set at once and it waits there held.
// The game asks the site's table route, which picks the held set (on the table first).
void TableGoNowStartsTheHeldSet(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;Ready(h);auto& id=h.view.identity;
 const auto settle=[&]{for(int i=0;i<6;++i)h.answer();};
 // Go now pressed: the path and body of the desk action it sent, once a read in flight was answered.
 const auto go=[&]{
  const auto before=h.count(IdentityOp::DeskAct);h.Choose("hb-tgo:1");
  for(int i=0;i<6&&h.count(IdentityOp::DeskAct)==before;++i)h.answer();
  const auto all=h.sent();
  if(h.count(IdentityOp::DeskAct)==before)return std::string("none");
  for(auto it=all.rbegin();it!=all.rend();++it)if((*it)->op==IdentityOp::DeskAct)return (*it)->target+" "+(*it)->command;
  return std::string("none");
 };
 id.hubEvents={{"t3","Weekly","live","streamer",1}};
 h.Screen("tournament-matches");h.Frame(0,3);
 h.Choose("hb-event:t3");settle();
 auto& hub=id.hub;hub.event="t3";hub.role="streamer";hub.myStream=1;hub.title="Weekly";
 netplay::DeskSet on;on.id="s2";on.state="waiting";on.players[0]="Kuro";on.players[1]="Velvet";
 netplay::DeskSet next=on;next.id="s3";next.startHeld=true;next.onDeck=true;
 hub.sets={on,next};
 netplay::HubStream first;first.n=0;first.table=1;
 netplay::HubStream mine;mine.n=1;mine.table=2;mine.current=netplay::ParseHubItem("s2");
 hub.streams={first,mine};
 h.Frame(0,3);
 if(!h.row("hb-tgo:1"))h.Choose("hb-table:1");
 Check(h.row("hb-tgo:1")&&!h.row("hb-tgo:1")->enabled,"Go now was offered with no set held at the table");
 hub.sets[0].startHeld=true;h.Frame(0,3);
 Check(h.row("hb-tgo:1")&&h.row("hb-tgo:1")->enabled,"Go now was not offered for the held set on the table");
 Check(go()=="/tournaments/t3/streams/1/go {}","Go now did not ask the site to start the table's held set");
 settle();
 // A third set on deck: still the table's route, never the hold of the set on deck.
 hub.streams[1].onDeck=netplay::ParseHubItem("s3");h.Frame(0,3);
 Check(go()=="/tournaments/t3/streams/1/go {}","Go now let go of the set on deck instead of asking the table");
 settle();
 // Nothing held on the table, a set on deck: Go now still offered, for that one.
 hub.sets[0].startHeld=false;h.Frame(0,3);
 Check(h.row("hb-tgo:1")&&h.row("hb-tgo:1")->enabled,"Go now was not offered for the set on deck");
}
}

void RunSignInSiteJourneys(){
 DiscordKeepsItsWait();DiscordGoEndsItsWait();LinkForTheWaitedService();DiscordChangeNeedsSignIn();ConnectedAgain();DeskInGame();OrganizeKeepsTheDesk();TournamentsArea();
 HeldSetAsksItsSeat();StreamerCardNamesTheRealTable();TableGoNowStartsTheHeldSet();
}
