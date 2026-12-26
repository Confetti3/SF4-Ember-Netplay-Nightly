// The Ember ID and tournament journeys: identity requests, the matches screen,
// match links, a tournament room and room links from the browser. Connect
// Discord and the onboarding journeys are in discord_connect_journey_test.cxx.
#include "identity_journey_support.hxx"
#include "../ui/RoomControls.hxx"
namespace {
// The Ember ID screens: what each request carries, that one is in flight at a
// time, that passphrases open empty and masked, and that answers and refusals
// reach the status line.
void IdentityJourneys() {
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;auto& id=h.view.identity;id.known=true;id.state="disabled";id.passphraseRequired=true;h.Frame();
 // An answer to the newest identity request sent so far, which must exist.
 const auto answer=[&](bool ok=true,const char* failure=""){Check(!h.sent().empty(),"No identity request to answer");h.answer(ok,failure);};
 h.Screen("online");h.Choose("identity");Check(h.shell.Navigation().Screen()=="identity","Online play does not open the Ember ID screen");
 Check(h.sent().size()==1&&h.sent().back()->op==IdentityOp::Status,"Opening the Ember ID screen did not ask for its status");
 answer();
 // Under Wine the key needs a passphrase, typed twice, before it can be created.
 h.Frame();Check(h.row("id-enable")&&!h.row("id-enable")->enabled,"Create was offered before a passphrase");
 Check(h.row("id-enable")->detail==loc::T("identity.enable_passphrase_detail"),"Create under Wine does not point to the passphrase");
 // On Windows the key is tied to the Windows account and needs no passphrase.
 id.passphraseRequired=false;h.Frame();
 Check(!h.row("id-new-passphrase")&&h.row("id-enable")&&h.row("id-enable")->detail==loc::T("identity.enable_detail"),"Create on Windows does not describe the Windows account");
 id.passphraseRequired=true;h.Frame();
 h.Choose("id-new-passphrase");
 Check(h.shell.Navigation().EditingSecret()&&h.shell.Navigation().Draft().empty(),"The passphrase editor is not secret or did not open empty");
 h.type("correct horse");
 Check(h.row("id-new-passphrase")->value==loc::T("identity.secret_set"),"An entered passphrase is not shown as entered");
 h.Choose("id-new-confirm");h.type("correct hose");h.Frame();
 Check(!h.row("id-enable")->enabled&&h.row("id-new-confirm")->detail==loc::T("identity.passphrases_differ"),"Differing passphrases did not hold Create back");
 h.Choose("id-new-confirm");h.type("correct horse");h.Frame();Check(h.row("id-enable")->enabled,"Matching passphrases did not offer Create");
 h.Choose("id-enable");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(h.sent().back()->op==IdentityOp::Enable&&h.sent().back()->passphrase=="correct horse","Create did not send the passphrase once");
 // One request in flight: nothing else goes out until it is answered.
 const auto inFlight=h.sent().size();h.Frame(0,5);Check(h.sent().size()==inFlight&&h.status==loc::T("identity.working_key"),"Key work is not shown as in progress");
 id.state="ready";id.passphraseRequired=false;h.identify();
 answer();Check(h.status==loc::T("identity.done.enabled"),"A created ID was not announced");
 Check(h.row("id-status")->value==id.fingerprint,"The ready ID does not show its fingerprint");
 // A refusal names its reason, and a helper failure is a sentence.
 h.Choose("identity-backup");answer();
 h.Choose("id-backup-passphrase");h.type("backup words");h.Choose("id-backup-confirm");h.type("backup words");
 h.Choose("id-export");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(h.sent().back()->op==IdentityOp::Export&&h.sent().back()->passphrase=="backup words"&&h.sent().back()->path.empty(),
  "Export did not leave the file to the runtime");
 h.view.identityTicket=h.sent().back()->ticket;h.view.identityRequest=0;h.view.identityRefusal="identity.refused.match";h.Frame(0,2);
 Check(h.status==loc::T("identity.refused.match"),"A refused request did not say why");
 h.Choose("id-export");h.Press(MenuInput::Right);h.Press(MenuInput::Select);answer(false,"io");
 Check(h.status==loc::T("identity.failure.storage"),"A helper failure was not put in words");
 // Leaving the screens wipes what was typed.
 h.Screen("home");h.Screen("identity-backup");h.Frame();
 Check(h.row("id-backup-passphrase")->value==loc::T("identity.secret_empty"),"A passphrase survived leaving the screens");
 // So does hiding the overlay, even with the editor open.
 h.Choose("id-backup-passphrase");h.type("hidden words");h.Choose("id-backup-confirm");ImGui::GetIO().AddInputCharactersUTF8("half");h.Frame();
 h.shell.Conceal();Check(!h.shell.Navigation().Editing(),"Hiding the overlay left a passphrase editor open");h.Frame();
 Check(h.row("id-backup-passphrase")->value==loc::T("identity.secret_empty"),"A passphrase survived hiding the overlay");
 // Linked accounts list the services, then inspect and list the first one.
 id.bridges={{"brg_1","https://tournaments.example","Example Tournaments"}};
 // Earlier statuses are still in flight; answer them and this screen's status and list.
 h.Screen("linked-accounts");
 for(int i=0;i<8&&h.sent().back()->op!=IdentityOp::BridgeInspect;++i)answer();
 Check(h.sent().back()->op==IdentityOp::BridgeInspect&&h.sent().back()->origin=="https://tournaments.example","The trusted service was not inspected");
 id.inspected=id.bridges[0];id.connections={{"blumint","BluMint"},{"mock-local","Mock provider"}};answer();
 Check(h.sent().back()->op==IdentityOp::LinkList&&h.sent().back()->bridge=="brg_1","The service's links were not listed");
 id.links={{"lnk_1","blumint","BluMint","PlayerOne"}};answer();
 Check(h.row("id-unlink:lnk_1")&&h.row("id-connection"),"Links and sites are not shown");
 Check(h.row("id-unlink:lnk_1")->detail.find(id.bridges[0].origin)!=std::string::npos,"Site unlink omitted the service address");
 h.Choose("id-code");h.type("ABCDE-12345");h.Choose("id-claim");
 Check(h.sent().back()->op==IdentityOp::LinkClaim&&h.sent().back()->bridge=="brg_1"&&h.sent().back()->connection=="blumint"&&
  h.sent().back()->code=="ABCDE-12345","A claim did not carry its service, site and code");
 id.claimFingerprint="j25zrhe6-pmdhvlja";answer();
 Check(h.status==loc::Tf("identity.done.claimed",id.claimFingerprint)&&h.sent().back()->op==IdentityOp::LinkList,
  "A claim did not show the fingerprint to check, or did not refresh the links");
 // Tournament matches: the list is asked for from the matches' own service
 // (the first trusted one here) once the screen has read the services, a
 // playable match sends Play with its service, one the organizer enters cannot
 // be played, and a match that stops says why wherever the player is.
 using netplay::tournament::Command;
 answer();const auto listed=h.played().size();h.Screen("tournament-matches");
 for(int i=0;i<6&&h.played().size()==listed;++i)answer();
 Check(h.played().size()>listed&&h.played().back()->op==Command::Op::Refresh&&h.played().back()->bridgeId=="brg_1",
  "The matches screen did not ask the selected service for the list");
 for(int i=0;i<4;++i)answer();
 auto& t=h.view.tournament;t.list.bridge="brg_1";
 netplay::tournament::Assignment playable;playable.matchId="emt_1";playable.state="ready";playable.profile="ember-room-v1";
 playable.slot=1;playable.gamesToWin=3;playable.wins={2,1};playable.roundLabel="Winners R1";playable.opponentFingerprint="abcd1234-efgh5678";
 auto organizer=playable;organizer.matchId="emt_2";organizer.profile="organizer-reported-v1";
 t.list.items={playable,organizer};h.Frame();
 Check(h.row("tm-play:emt_1")&&h.row("tm-play:emt_1")->enabled&&h.row("tm-play:emt_1")->label==loc::Tf("tournament.play_round","Winners R1")&&h.row("tm-play:emt_1")->value==loc::Tf("tournament.score",1u,2u,3),
  "A playable match is not a Play row with its round and the score from the player's side");
 Check(h.row("tm-play:emt_2")&&!h.row("tm-play:emt_2")->enabled,"A match the organizer enters can be played");
 // A match that expired shows as information, by the bridge's word or by this PC's clock, and cannot be played.
 {
  h.view.unixNow=5000;
  auto expired=playable;expired.matchId="emt_3";expired.state="expired";expired.expiresAt=100;
  auto lapsed=playable;lapsed.matchId="emt_4";lapsed.expiresAt=4000;
  auto skewed=playable;skewed.matchId="emt_5";skewed.expiresAt=4800;
  t.list.items={playable,organizer,expired,lapsed,skewed};h.Frame();
  for(const char* id:{"tm-play:emt_3","tm-play:emt_4"}){
   Check(h.row(id)&&h.row(id)->info&&!h.row(id)->enabled,"An expired match can be played");
   Check(h.row(id)->value==loc::T("tournament.expired")&&h.row(id)->detail.find(loc::T("tournament.expired_detail"))!=std::string::npos,"An expired match is not labelled Expired");
  }
  Check(h.row("tm-play:emt_5")->enabled&&h.row("tm-play:emt_5")->value!=loc::T("tournament.expired"),"A match within the clock skew was taken for expired");
  Check(h.row("tm-play:emt_1")->enabled,"A match with no expiry cannot be played");
  // Running, awaiting reports, in review, or a state Ember does not know: the bridge's
  // state stands, with no Play, and past the match's time too, which the bridge holds it beyond.
  // One in review says its organizer is checking a result; the others that it is set up or under way.
  std::vector<netplay::tournament::Assignment> busy;
  for(const char* state:{"running","awaiting_reports","needs_review","created"})
   for(const std::uint64_t expires:{std::uint64_t(0),std::uint64_t(4000)}){
    auto m=playable;m.matchId="emt_"+std::string(state)+std::to_string(expires);m.state=state;m.expiresAt=expires;busy.push_back(m);
   }
  t.list.items=busy;h.Frame();
  for(const auto& m:busy){
   const auto* row=h.row(("tm-play:"+m.matchId).c_str());
   Check(row&&row->info&&!row->enabled,"A match running or in review can be played");
   const char* waits=m.state=="needs_review"?"tournament.review_detail":"tournament.busy_detail";
   Check(row->value==loc::Tf("tournament.score",1u,2u,3)&&row->detail.find(loc::T(waits))!=std::string::npos,
    "A match running or in review does not show its score and what it waits for");
   Check(row->detail.find(loc::T("tournament.expired_detail"))==std::string::npos,"A match the bridge holds past its time is labelled Expired");
  }
  t.list.items={playable,organizer};h.view.unixNow=0;h.Frame();
 }
 h.Choose("tm-play:emt_1");h.Frame();
 Check(h.played().back()->op==Command::Op::Play&&h.played().back()->matchId=="emt_1"&&h.played().back()->bridgeId=="brg_1",
  "Play did not name its match and service");
 // On the way to the room, each step has its own words, and Cancel stops it at once: there is no room to leave yet.
 t.matchId="emt_1";
 const std::pair<bool,const char*> steps[]={{false,"tournament.flow.asking"},{true,"tournament.flow.waiting"}};
 for(const auto& step:steps){
  t.phase=netplay::tournament::Phase::Claiming;t.waitingForOpponent=step.first;h.Frame();
  Check(h.row("tm-current")&&h.row("tm-current")->label==loc::T(step.second)&&h.row("tm-current")->value=="abcd1234-efgh5678","A step to the room is not named");
  Check(h.row("tm-stop")&&h.row("tm-stop")->label==loc::T("tournament.cancel")&&!h.row("tm-stop")->confirm&&!h.has("tm-play:emt_1"),
   "Before the room, the started match does not offer a plain Cancel");
  const auto sent=h.played().size();
  h.Choose("tm-stop");h.Frame();
  Check(h.played().size()==sent+1&&h.played().back()->op==Command::Op::Stop,"Cancel did not stop the match on its way to the room");
 }
 t.phase=netplay::tournament::Phase::InRoom;t.waitingForOpponent=true;h.Frame();
 Check(h.row("tm-current")&&h.row("tm-current")->label==loc::T("tournament.flow.in_room")&&h.row("tm-room")&&h.row("tm-stop")&&h.row("tm-stop")->confirm&&
  h.row("tm-stop")->label==loc::T("tournament.leave_set_room"),"The match being played is not shown");
 Check(!h.has("tm-play:emt_1")&&!h.row("tm-play:emt_2")->enabled,"A second match can start while one is played");
 h.Choose("tm-stop");h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 Check(h.played().back()->op==Command::Op::Stop,"Stop playing did not stop the match");
 // A room that did not open says so, with Try again and Cancel.
 t.phase=netplay::tournament::Phase::Failed;t.reason="room_unavailable";h.Frame();
 Check(h.row("tm-current")&&h.row("tm-current")->label==loc::T("tournament.flow.failed")&&h.row("tm-play:emt_1")&&
  h.row("tm-play:emt_1")->label==loc::T("tournament.try_again")&&h.row("tm-stop")&&!h.row("tm-stop")->confirm,"A room that did not open offers no Try again");
 t.phase=netplay::tournament::Phase::Idle;t.reason.clear();h.Frame();
 h.Screen("home");
 t.phase=netplay::tournament::Phase::Failed;t.reason="incompatible_build";h.Frame(0,2);
 Check(h.status==loc::Tf("tournament.stopped_notice",loc::T("tournament.failure.build")),"A stopped match was not announced");
 // A match link from the browser opens the matches screen on its match and,
 // for a player who is free, plays it by itself once the list shows it playable.
 t=netplay::tournament::Status{};t.list.bridge="brg_1";t.list.items={playable};
 const auto before=h.played().size();
 t.link.bridge="brg_1";t.link.match="emt_1";t.link.sequence=1;t.link.direct=true;h.Frame(0,3);h.seat("emt_1");
 Check(h.shell.Navigation().Screen()=="tournament-matches"&&h.shell.Navigation().Focus()=="tm-play:emt_1",
  "A match link did not open its match's row");
 std::size_t plays=0;for(std::size_t i=before;i<h.played().size();++i)plays+=h.played()[i]->op==Command::Op::Play&&h.played()[i]->matchId=="emt_1";
 Check(plays==1,"A match link did not play its match by itself, once");
 for(int i=0;i<4;++i)answer();
 // A link that arrives while a tournament match is being claimed waits for
 // Play, even once that match stops.
 {
  t.phase=netplay::tournament::Phase::Claiming;const auto mark=h.played().size();
  t.link.sequence=10;h.Frame(0,3);h.seat("emt_1");t.phase=netplay::tournament::Phase::Idle;h.Frame(0,30);
  bool played=false;for(std::size_t i=mark;i<h.played().size();++i)played|=h.played()[i]->op==Command::Op::Play;
  Check(!played,"A match link that came during another tournament match played by itself later");
 }
 // A link whose match is not playable yet reads the list again every few
 // seconds and plays it once it is.
 {
  auto later=playable;later.state="running";t.list.items={later};const auto mark=h.played().size();
  t.link.sequence=11;h.Frame(0,3);h.seat("emt_1");
  for(int i=0;i<12;++i)h.Frame(0,1,1.f);
  std::size_t refreshes=0;for(std::size_t i=mark;i<h.played().size();++i)refreshes+=h.played()[i]->op==Command::Op::Refresh;
  Check(refreshes>=2,"A link waiting for its match did not read the list again");
  t.list.items={playable};h.Frame(0,3);
  Check(h.played().back()->op==Command::Op::Play&&h.played().back()->matchId=="emt_1","A link's match did not play once the list showed it playable");
 }
 // A link the runtime judged busy when it arrived (clicked during a fight,
 // say) waits for Play, and one whose two minutes from arrival run out
 // before its match is playable stops waiting.
 {
  const auto mark=h.played().size();
  t.link.sequence=12;t.link.direct=false;h.Frame(0,3);h.seat("emt_1");
  auto later=playable;later.state="running";t.list.items={later};
  t.link.sequence=13;t.link.direct=true;h.Frame(0,3);h.seat("emt_1");t.link.direct=false;h.Frame(0,3);
  t.list.items={playable};h.Frame(0,3);
  bool played=false;for(std::size_t i=mark;i<h.played().size();++i)played|=h.played()[i]->op==Command::Op::Play;
  Check(!played,"A match link the runtime judged busy, or past its time, played by itself");
 }
 // The player's own Play replaces what a link was waiting to play: the
 // link's match does not start by itself afterwards.
 {
  auto later=playable;later.state="running";auto other=playable;other.matchId="emt_7";
  t.list.items={later,other};const auto mark=h.played().size();
  t.link.sequence=14;t.link.direct=true;h.Frame(0,3);h.seat("emt_1");
  h.Choose("tm-play:emt_7");h.Frame();
  Check(h.played().back()->op==Command::Op::Play&&h.played().back()->matchId=="emt_7","The player's own Play did not go out");
  t.list.items={playable,other};h.Frame(0,3);
  std::size_t linked=0;for(std::size_t i=mark;i<h.played().size();++i)linked+=h.played()[i]->op==Command::Op::Play&&h.played()[i]->matchId=="emt_1";
  Check(linked==0,"A link's match played by itself after the player chose another");
  t.link.direct=false;t.list.items={playable};
 }
 // A match the refreshed list does not hold is not the player's.
 t.link.match="emt_9";t.link.sequence=2;h.Frame(0,2);h.seat("emt_9");
 Check(h.played().back()->op==Command::Op::Refresh&&h.played().back()->bridgeId=="brg_1","A match link did not refresh its service's list");
 ++t.list.finished;h.Frame(0,2);
 Check(h.status==loc::T("tournament.failure.not_yours"),"A match missing from the player's list was not said");
 for(int i=0;i<4;++i)answer();
 // Pasted text that is not a match link says so; a pasted page link opens
 // like one from the browser, and a service the player does not trust says so.
 auto& clipboard=ImGui::GetPlatformIO();
 static std::string pastedLink;pastedLink="hello";
 clipboard.Platform_GetClipboardTextFn=[](ImGuiContext*){return pastedLink.c_str();};
 h.Choose("tm-paste");h.Frame();
 Check(h.status==loc::T("tournament.failure.link"),"Pasting something else did not say it is no match link");
 pastedLink="https://embernetplay.link/m#brg_0dbc0598-2312-4ce3-9df8-e160330565e6/emt_6f1c0d2a-6a9c-4f30-9c5e-0d8f4f0b9a12";
 h.Choose("tm-paste");h.Frame();
 for(int i=0;i<4&&h.sent().back()->op!=IdentityOp::BridgeList;++i)answer();
 Check(h.sent().back()->op==IdentityOp::BridgeList,"A pasted match link did not check its service");
 answer();
 Check(h.status==loc::T("tournament.failure.link_service"),"A link to an untrusted service did not say so");
 clipboard.Platform_GetClipboardTextFn=nullptr;
 // In a room, a link only says where to find the match.
 h.view.session.room=netplay::RoomState::Joined;h.Screen("home");
 t.link.sequence=3;h.Frame(0,2);
 Check(h.status==loc::T("tournament.link_waiting")&&h.shell.Navigation().Screen()!="tournament-matches",
  "A match link moved a player who is in a room");
 h.view.session.room=netplay::RoomState::Idle;
}
}
// Play looks at the match again when pressed: a row older than the list, for a
// match no longer waiting for its players, past its time or gone, or pressed while
// the player is in a room, sends nothing; a match that can be played sends Play.
void PlayRechecks(){
 using namespace sf4e;using netplay::tournament::Command;
 IdentityPanel panel;ShellView v;MenuNavigation nav;std::vector<ShellAction> sent;double now=0;
 const auto submit=[&](ShellAction a){sent.push_back(std::move(a));return true;};
 v.identity.known=true;v.identity.state="ready";v.identity.bridges={{"brg_1","https://bridge.example","Example"}};v.unixNow=5000;
 panel.OpenMatch("brg_1","emt_1");
 netplay::tournament::Assignment match;match.matchId="emt_1";match.profile="ember-room-v1";match.gamesToWin=2;
 v.tournament.list.bridge="brg_1";
 const auto press=[&](const char* state,std::uint64_t expires,bool listed){
  match.state=state;match.expiresAt=expires;v.tournament.list.items.clear();if(listed)v.tournament.list.items.push_back(match);
  MenuAction a;a.kind=MenuAction::Activate;a.id="tm-play:emt_1";panel.Activate(a,v,nav);
  sent.clear();panel.Update(v,"tournament-matches",submit,now+=1);
  return std::any_of(sent.begin(),sent.end(),[](const ShellAction& s){return TournamentIs(s,Command::Op::Play);});
 };
 for(const char* state:{"running","awaiting_reports","needs_review","created","expired","completed"})
  Check(!press(state,0,true),"Play went out for a match that is not waiting for its players");
 Check(!press("running",4000,true),"Play went out for a match the bridge holds past its time");
 Check(!press("ready",4000,true),"Play went out for a match past its time");
 Check(!press("ready",0,false),"Play went out for a match the list no longer holds");
 v.session.room=netplay::RoomState::Joined;Check(!press("ready",0,true),"Play went out while the player is in a room");
 v.session.room=netplay::RoomState::Idle;
 Check(press("between_games",9000,true)&&Is<commands::Tournament>(sent.back(),[](const auto& t){return t.tournament.matchId=="emt_1"&&t.tournament.bridgeId=="brg_1";}),"Play did not go out for a match that can be played");
}
// A match that ended for a lost connection says so, and that the tournament
// is setting up a new one (Ember does not start it), and its service is read
// every few seconds for a few minutes,
// from any screen, so a match the bridge sets up again is told at once, on the
// matches screen too. Past that the matches screen is read only when asked.
void RestartWatch(){
 using namespace sf4e;using netplay::tournament::Command;using netplay::tournament::Phase;
 Journey h;auto& id=h.view.identity;id.known=true;h.ready();
 id.bridges={{"brg_1",SF4E_EMBER_SERVICE,"Ember"}};
 h.Screen("home");h.Frame(0,2);h.answer();h.Frame(0,2);
 const auto reads=[&]{const auto all=h.played();return std::count_if(all.begin(),all.end(),[](const Command* c){return c->op==Command::Op::Refresh;});};
 Check(reads()>=1,"Home did not read the matches");
 auto& t=h.view.tournament;t.list.bridge="brg_1";t.bridgeId="brg_1";t.matchId="emt_1";
 t.phase=Phase::InRoom;h.Frame(0,2);
 const auto before=reads();
 t.phase=Phase::Finished;t.reason=netplay::tournament::ConnectionLostReason;h.Frame(0,2);
 Check(h.status==loc::T("tournament.connection_lost_notice"),"A match ended for a lost connection was announced as complete");
 Check(reads()==before+1,"The matches were not read when the match ended for a lost connection");
 h.Screen("tournament-matches");for(int i=0;i<6;++i)h.answer();
 Check(h.row("tm-current")&&h.row("tm-current")->value==loc::T("tournament.state.connection_lost")&&
  h.row("tm-current")->detail==loc::T("tournament.connection_lost_notice"),
  "The matches screen does not say the connection was lost, and what comes next");
 const auto onScreen=reads();h.Frame(0,6,1.f);
 Check(reads()>onScreen,"The matches screen was not read again within seconds");
 netplay::tournament::Assignment next;next.matchId="emt_2";next.state="ready";next.profile="ember-room-v1";next.gamesToWin=2;
 t.list.items={next};h.Frame(0,2);
 Check(h.status==loc::T("tournament.assigned_notice"),"The match set up again was not told on the matches screen");
 h.Frame(0,200,1.f);
 // Past the watch it is read on the half-minute timer, as every screen is.
 const auto later=reads();h.Frame(0,30,1.f);
 Check(reads()<=later+1,"The matches screen was still read every few seconds minutes later");
}
// A set the organizer calls is told wherever the player is (gap 18 of the
// 3 December test): the matches are read every half minute on the
// organizer's own screens too, and a ready match is a card in a room as well,
// naming the round, the opponent, the event and its organizer. It then waits
// behind the bell, the hint bar names it, and its Play opens My matches on it.
void CalledSet(){
 using namespace sf4e;using netplay::tournament::Command;
 Journey h;auto& id=h.view.identity;id.known=true;h.ready();
 id.bridges={{"brg_1",SF4E_EMBER_SERVICE,"Ember"}};
 h.Screen("home");h.Frame(0,2);h.answer();h.Frame(0,2);
 const auto reads=[&]{const auto all=h.played();return std::count_if(all.begin(),all.end(),[](const Command* c){return c->op==Command::Op::Refresh;});};
 h.Screen("tm-setup");for(int i=0;i<4;++i)h.answer();
 const auto before=reads();h.Frame(0,35,1.f);
 Check(reads()>before,"The organizer's screens never read the matches again");
 h.view.session.room=netplay::RoomState::Joined;h.Screen("home");h.Frame(0,2);
 auto& t=h.view.tournament;t.list.bridge="brg_1";
 netplay::tournament::Assignment m;m.matchId="emt_9";m.state="ready";m.profile="ember-room-v1";m.gamesToWin=2;
 m.roundLabel="Winners semifinal";m.opponentName="Velvet Fox";m.eventName="Ember Winter Cup #4";m.organizerName="Taelman";
 t.list.items={m};h.Frame(0,2);
 const auto notice=[&]()->const ui::Notifications::Item*{for(const auto* i:h.shell.Notices().Listed())if(i->key=="tournament:brg_1:emt_9")return i;return nullptr;};
 Check(notice()&&notice()->until>notice()->at,"A called set was not told in a room");
 Check(notice()->text.find("Winners semifinal vs Velvet Fox")!=std::string::npos&&notice()->text.find("Ember Winter Cup #4")!=std::string::npos&&
  notice()->text.find(loc::Tf("tournament.organized_by","Taelman"))!=std::string::npos,"The notice does not say which match, event and organizer");
 Check(notice()->actions.size()==2&&notice()->actions[0].label==loc::T("tournament.play"),"The notice has no Play");
 // In a room, the line also says to leave it first (Nightly's RoomForPlayOf).
 Check(h.status==loc::T("tournament.assigned_in_room"),"The status line did not tell the called set");
 h.view.session.room=netplay::RoomState::Idle;h.Frame(0,2);h.Wait(20);h.Frame(0,2);
 Check(h.status==loc::Tf("tournament.ready_status","Winners semifinal vs Velvet Fox"),"The hint bar does not name the ready match");
 Check(notice()&&notice()->Waits(),"The ready match does not wait behind the bell");
 h.Screen("notifications");h.Frame(0,2);
 Check(h.row("tournament:brg_1:emt_9"),"Notifications does not list the ready match");
 h.Choose("tournament:brg_1:emt_9");h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="tournament-matches","Play on the notice did not open My matches");
 // Once this PC plays it, it is no longer told: its own steps say it.
 t.matchId="emt_9";t.bridgeId="brg_1";t.phase=netplay::tournament::Phase::Opening;h.Frame(0,2);
 Check(!notice()||!notice()->Waits(),"A match this PC plays is still told as ready");
 t.phase=netplay::tournament::Phase::Idle;t.matchId.clear();
}
// A room bound to a tournament match offers no seat, rules or kick changes at
// its table, and its status says what the next game waits for.
void TournamentRoom(){
 using namespace sf4e;
 Journey h;
 h.view.session.generation.room=1;h.view.session.room=netplay::RoomState::Joined;h.view.session.control=netplay::Health::Healthy;
 h.view.room.roomEpoch=10;h.view.room.localMember=1;h.view.room.host=1;h.view.room.name="Match";h.view.room.revision=3;
 for(int i=0;i<4;++i){h.view.room.tables[i].id=i;h.view.room.tables[i].revision=7;}
 room::Member local;local.id=1;local.name="Local";local.table=0;local.seat=0;h.view.room.members.push_back(local);
 room::Member peer;peer.id=2;peer.name="Peer";peer.table=0;peer.seat=1;h.view.room.members.push_back(peer);
 h.view.room.tables[0].p1=1;h.view.room.tables[0].p2=2;
 h.Screen("room");h.FocusOn("table-0");h.Press(MenuInput::Options);h.Frame();
 Check(h.has("unqueue")&&h.has("rounds"),"A casual table lost its seat or rules rows");
 h.view.room.tournament.matchId="emt_6f1c0d2a-6a9c-4f30-9c5e-0d8f4f0b9a12";h.view.room.tournament.gamesToWin=2;
 h.Frame();
 Check(h.has("ready")&&!h.has("unqueue")&&!h.has("rounds")&&h.has("rules"),"A tournament table offers seat or rules changes");
 // Its set has a length only, as its two fighters play it all: no rotation, and the
 // tournament is named once, on the rules row.
 h.view.room.tables[0].rules.format=room::SetFormat::Ft2;h.view.room.tables[0].rules.rotation=room::RotationMode::WinnerStays;h.Frame();
 Check(h.row("set-rules")&&h.row("set-rules")->value==loc::Tf("rules.set_length.first_to",2)&&
  h.row("set-rules")->detail==loc::T("rules.set_length.detail")&&h.row("rules")->detail==loc::T("room.rules.tournament"),
  "A tournament table's set shows a rotation, or names the tournament twice");
 h.view.tournament.phase=netplay::tournament::Phase::InRoom;h.view.tournament.waitingForPermit=true;h.Frame(0,2);
 Check(h.status==loc::T("tournament.state.waiting_permit"),"A tournament table does not say it waits for the service");
 // Waiting for the other fighter says who to tell if they never come.
 h.view.tournament.waitingForPermit=false;h.view.tournament.waitingForOpponent=true;h.Frame(0,2);
 Check(h.status==loc::T("tournament.waiting_opponent_status"),"A tournament table does not say what to do while the opponent is away");
 // Leave room says it stops the match while one is played, and only then.
 Check(room_controls::LeaveRoomDetail(h.view).find(loc::T("room.leave.tournament"))!=std::string::npos,"Leave room does not say it stops the match");
 // On the board: the room says it is a tournament match, offers no
 // invitation, and B on the fighter's own seat does not try to leave it.
 h.view.tournament=netplay::tournament::Status{};h.Screen("room");h.Frame(0,2);
 Check(h.status==loc::Tf("room.tournament_status",2)&&!h.has("invite"),"A tournament room reads like a casual one");
 Check(room_controls::LeaveRoomDetail(h.view).find(loc::T("room.leave.tournament"))==std::string::npos,"Leave room says it stops a match nobody plays");
 const auto sent=h.actions.size();h.FocusOn("table-0");h.Press(MenuInput::Back);
 for(std::size_t i=sent;i<h.actions.size();++i)
  Check(!RoomActionIs(h.actions[i],room::ActionKind::Unqueue),"B on a tournament seat tried to leave it");
 // A member's actions are the choices on their row.
 h.Screen("room");h.Choose("room-members");h.Frame();
 {const auto* member=h.row("member-2");
  const auto offers=[&](const char* id){return member&&std::any_of(member->choices.begin(),member->choices.end(),[&](const MenuChoice& c){return c.id==id;});};
  Check(offers("mute")&&!offers("kick"),"A tournament room offers Kick");}
}
// Settings > Account > Connections leads with the Discord account linked to the Ember ID: the one on
// the selected service, read again each time the screen opens ("Linked · name"), or Not
// linked without an Ember ID or a service; the community server is its last row. Right leaves it alone and Left steps out to the rail; Select
// opens Connect Discord for that service, and Back returns to Settings > Account > Connections.
void DiscordAccount(){
 using namespace sf4e;using netplay::IdentityOp;
 const std::string ember=SF4E_EMBER_SERVICE,other="https://tournaments.example";
 Journey h;auto& id=h.view.identity;id.known=true;id.state="disabled";
 const auto account=[&]{return h.row("discord-account");};
 const auto open=[&]{h.Screen("tab-account/connections");};
 open();
 Check(account()&&h.index("discord-account")<h.index("presence")&&h.index("link-discord")==h.index("invites")+1,"Settings > Account > Connections has no Discord account row before its settings, or no server row after them");
 Check(account()->value==loc::T("discord.account_none")&&!account()->adjustable&&!account()->info,"Without an Ember ID the Discord account is not Not linked");
 const auto before=h.actions.size();
 h.FocusOn("discord-account");h.Press(MenuInput::Right);
 Check(h.actions.size()==before&&account()&&account()->value==loc::T("discord.account_none"),"Right changed the Discord account");
 h.Press(MenuInput::Select);
 Check(h.trail()=="home>tab-account/connections>discord-connect"&&h.row("dc-go"),"The Discord account did not open Connect Discord");
 h.Press(MenuInput::Back);
 Check(h.shell.Navigation().Screen()=="tab-account/connections","Back from Connect Discord did not return to Settings > Connections");
 // With an ID and Ember's service: the account on it.
 h.ready();id.bridges={{"brg_1",ember,"Ember"},{"brg_2",other,"Other"}};
 open();
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Settings > Discord did not read the selected service");
 id.inspected=id.bridges[0];id.inspectedDiscord=true;h.answer();
 Check(h.until(IdentityOp::DiscordStatus)&&h.sent().back()->bridge=="brg_1","Settings > Discord did not read the Discord account");
 id.discordUser="274220342558756145";id.discordName="kate";h.answer();
 Check(account()->value==loc::Tf("discord.account_linked","kate")&&account()->userText&&account()->detail==loc::T("discord.account_linked_detail"),"The Discord account does not name the linked account");
 h.Choose("discord-account");h.until(IdentityOp::DiscordStatus);h.answer();
 Check(h.row("dc-connected")&&h.row("dc-connected")->value=="kate","Connect Discord does not show the same account");
 // Each visit reads it again.
 h.Press(MenuInput::Back);id.discordUser.clear();id.discordName.clear();
 Check(h.until(IdentityOp::DiscordStatus),"Settings > Discord did not read the account again");
 h.answer();
 Check(account()->value==loc::T("discord.account_none")&&!account()->userText&&account()->detail==loc::T("discord.account_detail"),"An unlinked account is still named");
 // Another selected service: its own account, and Connect Discord for it.
 h.Screen("linked-accounts");for(int i=0;i<8;++i)h.answer();
 h.FocusOn("id-bridge");h.Press(MenuInput::Select);h.Press(MenuInput::Right);h.Press(MenuInput::Select);
 id.inspected=id.bridges[1];h.until(IdentityOp::DiscordStatus);
 id.discordUser="111";id.discordName="sam";h.answer();
 open();
 Check(h.until(IdentityOp::DiscordStatus)&&h.sent().back()->bridge=="brg_2","Settings > Discord did not read the other selected service");
 h.answer();
 Check(account()->value==loc::Tf("discord.account_linked","sam"),"The Discord account does not show the selected service's account");
 h.Choose("discord-account");h.until(IdentityOp::DiscordStatus);h.answer();
 Check(h.row("dc-service")&&h.row("dc-service")->value=="Other"&&h.row("dc-connected")&&h.row("dc-connected")->value=="sam",
  "Connect Discord did not open for the selected service");
 // No service: nothing is linked.
 id.bridges.clear();open();for(int i=0;i<4;++i)h.answer();
 Check(account()->value==loc::T("discord.account_none"),"Without a service the Discord account is not Not linked");
}
// Copy short link copies the link once the helper has one, and the full
// invitation when it reports a failure. A room link from the browser joins
// by itself when the player is free; one that arrived during a room fills
// the Join screen once no room is open, and sends nothing by itself.
std::string g_clipboard;
void RoomLinks(){
 using namespace sf4e;
 Harness h;
 auto& platform=ImGui::GetPlatformIO();
 platform.Platform_SetClipboardTextFn=[](ImGuiContext*,const char* text){g_clipboard=text?text:"";};
 platform.Platform_GetClipboardTextFn=[](ImGuiContext*){return g_clipboard.c_str();};
 const std::string full="sf4e3:full-invitation",link="https://embernetplay.link/j#7K3M-0X1R-T9PZ";
 h.view.session.room=netplay::RoomState::Joined;h.view.invitation=full;
 h.Screen("room");
 auto before=h.actions.size();g_clipboard.clear();h.Pick("invite","copy-short");
 Check(h.actions.size()==before+1&&Is<commands::ShortInvitation>(h.actions.back()),"Copy short link did not ask for the link");
 Check(g_clipboard.empty(),"Copy short link copied before the link existed");
 h.view.shortInvitation=link;h.Frame();
 Check(g_clipboard==link,"The short link was not copied when it arrived");
 // Once known, it is copied at once and nothing is asked.
 before=h.actions.size();g_clipboard.clear();h.Pick("invite","copy-short");
 Check(h.actions.size()==before&&g_clipboard==link,"A known short link was not copied at once");
 // A failure copies the full invitation instead.
 h.view.shortInvitation.clear();g_clipboard.clear();h.Pick("invite","copy-short");
 h.Frame();Check(g_clipboard.empty(),"Copy short link gave up before any answer");
 ++h.view.shortInvitationFailures;h.Frame();
 Check(g_clipboard==full,"A failed short link did not copy the full invitation");
 // A room link waits while the room is open, then fills the Join screen.
 h.view.pendingJoinLink=link;h.view.pendingJoinSequence=1;h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="room","A room link moved the player out of the room");
 before=h.actions.size();
 h.view.session.room=netplay::RoomState::Idle;h.view.invitation.clear();h.view.room=room::Snapshot{};h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="join","A room link did not open the Join screen");
 Check(h.actions.size()==before,"A room link sent a command by itself");
 {
  std::vector<MenuEntry> rows;SetMenuEntriesProbe([&](const std::vector<MenuEntry>& r){rows=r;});h.Frame();SetMenuEntriesProbe({});
  const auto text=std::find_if(rows.begin(),rows.end(),[](const MenuEntry& e){return e.id=="invite-text";});
  const auto join=std::find_if(rows.begin(),rows.end(),[](const MenuEntry& e){return e.id=="join-now";});
  Check(text!=rows.end()&&text->value==link,"The Join screen does not hold the room link");
  Check(join!=rows.end()&&join->enabled,"Join room is not available for the room link");
 }
 h.Choose("join-now");
 Check(h.actions.size()==before+1&&Is<commands::JoinRoom>(h.actions.back(),[&](const auto& j){return j.invitation==link;}),
  "Join room did not join with the room link");
 // The same link is not offered twice.
 h.shell.Navigation().Home();h.Frame(0,3);Check(h.shell.Navigation().Screen()=="home","A used room link came back");
 // A link that arrives while the player is free joins by itself, once a
 // room can be opened.
 const std::string second="https://embernetplay.link/j#0X1R-7K3M-T9PZ";
 before=h.actions.size();h.view.canOpenRoom=false;
 h.view.pendingJoinLink=second;h.view.pendingJoinSequence=2;h.view.pendingJoinDirect=true;h.Frame(0,3);
 Check(h.actions.size()==before&&h.shell.Navigation().Screen()=="home","A room link joined before a room could be opened");
 h.view.canOpenRoom=true;h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="join","A room link did not open the Join screen while joining");
 Check(h.actions.size()==before+1&&Is<commands::JoinRoom>(h.actions.back(),[&](const auto& j){return j.invitation==second;}),
  "A room link did not join its room");
 h.Frame(0,3);Check(h.actions.size()==before+1,"A room link joined twice");
 // It never interrupts an Ember ID screen, and once the runtime stops
 // offering the direct join it only fills the Join screen.
 const std::string third="https://embernetplay.link/j#T9PZ-0X1R-7K3M";
 h.Screen("identity");before=h.actions.size();
 h.view.pendingJoinLink=third;h.view.pendingJoinSequence=3;h.Frame(0,3);
 Check(h.actions.size()==before&&h.shell.Navigation().Screen()=="identity","A room link interrupted the Ember ID screen");
 h.Screen("linked-accounts");h.Frame(0,3);
 Check(h.actions.size()==before&&h.shell.Navigation().Screen()=="linked-accounts","A room link interrupted the linked accounts");
 h.view.pendingJoinDirect=false;h.shell.Navigation().Home();h.Frame(0,3);
 Check(h.shell.Navigation().Screen()=="join"&&h.actions.size()==before,"A stale room link did not just fill the Join screen");
}
// Organize and Bracket read Ember's own service for its bracket site
// themselves: opened straight from the main menu they used to wait on a read
// only My matches made, saying Checking the service for good. A read that
// fails or times out offers a retry, and a tournament still taking sign-ups
// says its bracket comes at Start.
void OrganizeReadsService(){
 using namespace sf4e;using netplay::IdentityOp;
 const std::string ember=SF4E_EMBER_SERVICE;
 {
  Journey h;auto& id=h.view.identity;id.known=true;h.ready();id.bridges={{"brg_1",ember,"Ember"}};
  h.Screen("tournament-desk");
  Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Organize did not read Ember's service for its bracket site");
  h.Wait(121);h.Frame(0,2);
  Check(h.has("dk-retry"),"A read that timed out left Organize waiting with no retry");
  h.Choose("dk-retry");
  Check(h.until(IdentityOp::BridgeInspect),"Retry did not read the service again");
  h.answer(false,"bridge_unreachable");
  Check(h.has("dk-retry"),"A failed read left Organize waiting with no retry");
  h.Choose("dk-retry");
  Check(h.until(IdentityOp::BridgeInspect),"Retry did not read the service again");
  id.inspected=id.bridges[0];id.inspectedDesk="https://brackets.example";h.answer();
  Check(h.until(IdentityOp::DeskRead),"Organize did not read the bracket site");
  id.deskAccess={true,true,true};
  netplay::DeskEvent e;e.id="org-test-1";e.title="Organizer test 1";e.status="sign_ups";e.actions={"close_sign_ups","start","cancel"};
  id.deskEvents={e};h.answer();
  Check(h.has("dk-event:org-test-1")&&!h.has("dk-retry")&&!h.has("dk-checking"),"Organize does not list the organizer's tournament");
 }
 {
  Journey h;auto& id=h.view.identity;id.known=true;h.ready();id.bridges={{"brg_1",ember,"Ember"}};
  h.Screen("tm-bracket");
  Check(h.until(IdentityOp::BridgeInspect),"Bracket did not read Ember's service for its bracket site");
  id.inspected=id.bridges[0];id.inspectedDesk="https://brackets.example";h.answer();
  netplay::DeskEvent e;e.id="org-test-1";e.title="Organizer test 1";e.status="sign_ups";
  id.deskAccess={true,true,true};id.deskEvents={e};id.deskEvent="org-test-1";
  for(int i=0;i<6&&!h.has("dk-empty");++i)h.answer();
  Check(h.row("dk-empty")&&h.row("dk-empty")->label==loc::T("desk.not_started"),"Bracket does not say a tournament in sign-ups has no bracket until Start");
 }
}
// The Tournaments area uses the tournament service and the player's accounts
// stay on Ember's own. The journeys name a tournament service apart from
// Ember's own, so every build runs them as a Nightly build does.
const std::string TournamentsOrigin="https://tournaments.ember.example";
void SplitServices(Journey& h){
 h.shell.SetTournamentService(TournamentsOrigin);
 auto& id=h.view.identity;id.known=true;h.ready();
 id.bridges={{"brg_1",SF4E_EMBER_SERVICE,"Ember"},{"brg_t",TournamentsOrigin,"Ember tournaments"}};
}
void TournamentServiceSplit(){
 using namespace sf4e;using netplay::IdentityOp;
 const std::string ember=SF4E_EMBER_SERVICE;
 {
  // Organize finds the desk on the tournament service's profile.
  Journey h;SplitServices(h);auto& id=h.view.identity;
  h.Screen("tournament-desk");
  Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==TournamentsOrigin,"Organize did not read the tournament service");
  id.inspected=id.bridges[1];id.inspectedDesk="https://brackets.example";h.answer();
  Check(h.until(IdentityOp::DeskRead)&&h.sent().back()->bridge=="brg_t","Organize did not read the tournament service's bracket site");
 }
 {
  // After Home's own read, Settings > Discord reads Ember's own service and
  // My matches the tournament service, and neither moves the other.
  Journey h;SplitServices(h);auto& id=h.view.identity;
  h.Screen("home");h.Frame(0,2);
  Check(h.until(IdentityOp::BridgeList),"Home did not learn the services");
  h.answer();h.Frame(0,300);
  // The matches come from the tournament service; the points, rankings and
  // other records of the player's own from Ember's own.
  using netplay::tournament::Command;
  for(const auto* played:h.played())
   Check(played->bridgeId==(played->op==Command::Op::Refresh?"brg_t":"brg_1"),"Home read the matches or the player's own records from the wrong service");
  const auto refreshes=[&]{std::vector<std::string> out;for(const auto* p:h.played())if(p->op==Command::Op::Refresh)out.push_back(p->bridgeId);return out;};
  const auto settings=[&]{
   h.Screen("tab-account/connections");
   Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"Settings > Discord did not read Ember's own service");
   id.inspected=id.bridges[0];id.inspectedDiscord=true;h.answer();
   Check(h.until(IdentityOp::DiscordStatus)&&h.sent().back()->bridge=="brg_1","Settings > Discord read the account on another service");
   h.answer();
  };
  settings();
  const auto before=refreshes().size();
  h.Screen("tournament-matches");for(int i=0;i<6;++i)h.answer();
  Check(refreshes().size()>before&&refreshes().back()=="brg_t","My matches did not read the tournament service");
  Check(h.row("id-bridge")&&h.row("id-bridge")->chosen=="brg_t","My matches does not show the tournament service");
  settings();
 }
 // Tournaments > Setup asks for Discord on the tournament service, and its
 // Connect links it there; leaving it, Settings still reads Ember's own.
 Journey h;SplitServices(h);auto& id=h.view.identity;
 h.Screen("tm-setup");
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==TournamentsOrigin,"Setup did not read the tournament service");
 id.inspected=id.bridges[1];id.inspectedDiscord=true;h.answer();
 Check(h.until(IdentityOp::DiscordStatus)&&h.sent().back()->bridge=="brg_t","Setup did not read the Discord account on the tournament service");
 id.discordUser.clear();id.discordName.clear();h.answer();
 Check(h.row("discord-connect")&&h.row("discord-connect")->value==loc::T("identity.discord_none"),"Setup does not show the tournament service's Discord account");
 h.Choose("discord-connect");
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==TournamentsOrigin,"Connect from Setup is not for the tournament service");
 h.answer();h.Press(MenuInput::Back);
 h.Screen("tab-account/connections");
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==ember,"A Connect for the tournament service moved Settings > Discord");
}
// With no Discord account on the tournament service its site refuses the player
// (discord_required) and it assigns them nothing: My matches, Bracket and
// Organize say to connect Discord and lead there. A service that cannot be
// reached keeps its own message and retry.
void TournamentsNeedDiscord(){
 using namespace sf4e;using netplay::IdentityOp;
 Journey h;SplitServices(h);auto& id=h.view.identity;h.untilLimit=14;
 const auto drain=[&]{for(int i=0;i<14;++i)h.answer();};
 const auto leadsThere=[&](const char* detail){const auto* row=h.row("discord-connect");return row&&row->enabled&&!row->info&&row->detail==loc::T(detail);};
 h.Screen("tm-bracket");
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==TournamentsOrigin,"Bracket did not read the tournament service");
 id.inspected=id.bridges[1];id.inspectedDesk="https://brackets.example";id.inspectedDiscord=true;h.answer();
 Check(h.until(IdentityOp::DiscordStatus),"Bracket did not read the Discord account");
 id.discordUser.clear();id.discordName.clear();h.answer();
 // The site would refuse every read and each refusal would show as an error: none is sent, past the desk's own timer too.
 const auto unasked=[&]{drain();h.Wait(11);h.Frame(0,2);return h.count(IdentityOp::DeskRead)==0;};
 Check(unasked(),"Bracket asked the site for what it refuses");
 Check(leadsThere("identity.connect_discord_detail")&&!h.has("dk-retry"),"Bracket took a missing Discord account for a site that cannot be reached");
 h.Screen("tournament-desk");
 Check(unasked(),"Organize asked the site for what it refuses");
 Check(leadsThere("identity.connect_discord_detail")&&!h.has("dk-checking")&&!h.has("dk-retry"),"Organize did not lead to Connect Discord");
 // The service out of reach: what was read before is not trusted, so the retry shows.
 h.Screen("tm-bracket");
 Check(h.until(IdentityOp::BridgeInspect),"Bracket did not read the tournament service again");
 h.answer(false,"bridge_unreachable");
 Check(h.has("dk-retry")&&!h.has("discord-connect"),"A service out of reach was taken for a missing Discord account");
 Check(h.until(IdentityOp::DeskRead),"With the account unknown, the bracket site was not tried");
 h.answer(false,"bridge_unreachable");
 h.view.tournament.list.bridge="brg_t";
 h.Screen("tournament-matches");drain();
 Check(leadsThere("tournament.needs_discord_detail")&&!h.has("tm-none"),"My matches said only that there are no matches");
 h.Choose("discord-connect");
 Check(h.shell.Navigation().Screen()=="discord-connect","The row did not open Connect Discord");
 Check(h.until(IdentityOp::BridgeInspect)&&h.sent().back()->origin==TournamentsOrigin,"Connect is not for the tournament service");
 id.inspected=id.bridges[1];h.answer();
 Check(h.until(IdentityOp::DiscordStatus),"Connect Discord did not read the account");
 drain();h.Choose("id-discord-connect");
 Check(h.sent().back()->op==IdentityOp::DiscordConnect,"Connect did not open Discord");
 h.answer();h.Frame(0,300);
 id.discordUser="274220342558756145";id.discordName="kate";
 Check(h.until(IdentityOp::DiscordStatus),"The account was not read again");
 h.answer();
 // Connected: the failure from the earlier visit is not shown, and the site is read.
 h.Screen("tm-bracket");h.Frame(0,2);
 Check(!h.has("discord-connect")&&!h.has("dk-retry"),"A connected player is still refused, or told the site was not reached");
 Check(h.until(IdentityOp::DeskRead),"The bracket site was not read once connected");
 h.answer(false,"bridge_unreachable");
 Check(h.has("dk-retry")&&!h.has("discord-connect"),"A site that cannot be reached lost its retry");
}
// A match that arrives while My matches is open leaves the focus where the
// player had it, in the right column; Left from there reaches the large card's
// Play, which stands higher up, past any finished match beside the column.
void LeftReachesPlay(){
 using namespace sf4e;using netplay::tournament::Assignment;
 Journey h;SplitServices(h);
 h.view.tournament.list.bridge="brg_t";
 h.Screen("tournament-matches");for(int i=0;i<6;++i)h.answer();
 h.FocusOn("id-bridge");
 Assignment playable;playable.matchId="emt_1";playable.state="ready";playable.profile="ember-room-v1";playable.gamesToWin=2;
 playable.roundLabel="Winners R1";playable.eventName="Weekly";playable.organizerName="Ember";
 auto done=playable;done.matchId="emt_0";done.state="completed";
 for(const bool finished:{false,true}){
  h.view.tournament.list.items={playable};if(finished)h.view.tournament.list.items.push_back(done);
  h.Frame(0,3);
  Check(h.shell.Navigation().Focus()=="id-bridge","An arriving match moved the player's focus");
  h.Press(MenuInput::Left);
  Check(h.shell.Navigation().Focus()=="tm-play:emt_1","Left from the right column did not reach Play");
  h.shell.Navigation().Prefer("id-bridge");h.Frame(0,2);
 }
}
int main(){try{IdentityJourneys();OrganizeReadsService();TournamentServiceSplit();TournamentsNeedDiscord();LeftReachesPlay();PlayRechecks();RestartWatch();CalledSet();TournamentRoom();DiscordAccount();RoomLinks();RunDiscordConnectJourneys();RunBuiltInServiceJourneys();RunSignInSiteJourneys();std::cout<<"Identity and tournament journeys passed.\n";return 0;}
catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}}
