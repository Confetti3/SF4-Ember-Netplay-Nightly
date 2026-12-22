#pragma once
#ifndef SF4E_EMBER_SERVICE
#define SF4E_EMBER_SERVICE "https://bridge.embernetplay.link"
#endif
#ifndef SF4E_TOURNAMENT_SERVICE
#define SF4E_TOURNAMENT_SERVICE SF4E_EMBER_SERVICE
#endif
#include "ShellAction.hxx"
#include "MenuNavigation.hxx"
#include "MatchAnnouncements.hxx"
#include "Notifications.hxx"
#include "PublicRoomsSetup.hxx"
#include "SignInSites.hxx"
#include "../netplay/DiscordLink.hxx"
#include "../netplay/IdentityRequest.hxx"
#include "../netplay/IdentityView.hxx"
#include "../netplay/TournamentStatus.hxx"
#include <nlohmann/json_fwd.hpp>
#include <optional>
#include <cstdint>
#include <deque>
#include <map>
#include <functional>
#include <iterator>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace sf4e { namespace ui {
struct ShellView;
enum class Tone;

// The Ember ID screens: the identity itself, its backup and restore, the
// accounts linked through tournament services, the matches those services
// assigned, which the player can play from here, Connect Discord, which
// takes a player from no Ember ID to a connected Discord account step by
// step, and the tournament desk. It holds the passphrases the
// player types until they are sent, and wipes them when the player leaves
// these screens. One request is in flight at a time; the rest wait in order.
class IdentityPanel {
public:
    using Submit = std::function<bool(ShellAction)>;
    // Ember's own tournament service, the one most players trust.
    // A test
    // build may name another (CMake SF4E_EMBER_SERVICE), such as the
    // tournament desk's nightly bridge.
    static constexpr const char* EmberService = SF4E_EMBER_SERVICE;
    // The service the Tournaments area (desk, hub, bracket, My matches)
    // uses; Ember's own unless the build names another (CMake
    // SF4E_TOURNAMENT_SERVICE). Accounts, public rooms, points and friends
    // stay on EmberService.
    static constexpr const char* TournamentService = SF4E_TOURNAMENT_SERVICE;
    static bool Owns(const std::string& screen);
    // The Tournaments area's screens (ApplicationShell__Tournaments.cxx): its
    // tabs and the organizer's pages under Organize. This panel builds their
    // rows, as it holds the requests and the desk they read.
    static bool TournamentScreen(const std::string& screen);
    // The area's first tab: Setup until a tournament can be played, else the matches.
    std::string TournamentsEntry(const ShellView& view) const;
    // X and Y on the organizer's set cards and the bracket (IdentityDesk.cxx):
    // X holds or lets go of the focused set, Y opens it; on the bracket X
    // shows the next tournament.
    void DeskShortcut(const MenuAction& action, const ShellView& view, MenuNavigation& navigation);
    // The set card open on the desk (IdentityDeskCard.cxx): its set, and
    // whether its result is being fixed; an empty set when none is open.
    // While one is open the desk takes Back, to close it.
    struct DeskCardOpen { std::string set; bool fixing = false; };
    DeskCardOpen DeskCard() const { return {deskOpen_, !deskOpen_.empty() && fix_.set == deskOpen_}; }
    // The tournament the Bracket tab and an organizer's pages show, or null.
    const netplay::DeskEvent* DeskShown(const ShellView& view) const;
    // An organizer who also plays (gap 15): the live tournament they run, once
    // the desk has read it, or null; and the way from their set to its desk.
    const netplay::DeskEvent* OrganizedLive(const ShellView& view) const;
    void OpenDesk(const ShellView& view, MenuNavigation& navigation);
    // Organize opens on the desk of the organizer's live tournament, once for
    // each tournament that goes live; Back from it shows the list. True when it opened.
    bool EnterLiveDesk(const ShellView& view, MenuNavigation& navigation);
    // Organize's own pages (its list, a tournament's desk and setup); on any
    // other page the live desk opens again the next time Organize is shown.
    static bool OrganizePage(const std::string& screen) {
        return screen == "tournament-desk" || screen == "desk-event" || screen == "desk-draft" || screen == HubScreenId;
    }
    // The tournament hub (IdentityHub.cxx): one place for everyone in an
    // event, its streams, sets, chat and, for organizers, the desk in place.
    static constexpr const char* HubScreenId = "tournament-hub";
    // Opens the hub of `event`, which the player returns to after a set.
    void OpenHub(const std::string& event, MenuNavigation& navigation);
    // Every frame: a set the player played, or a stream they followed, has
    // ended with a hub to return to: it shows. True when it navigated.
    bool ReturnToHub(const ShellView& view, MenuNavigation& navigation);
    // Every frame: what to tell of the sets whose two players both became
    // ready at their table since the last call, one line each. An organizer
    // hears of every set of their event, a streamer of the sets on their own
    // table, anyone else of none.
    std::vector<std::string> ReadyNews(const ShellView& view);
    // The hub's own X and Y (Watch only on a set, arm Delete on a message): true when taken.
    bool HubShortcut(const MenuAction& action, const ShellView& view, MenuNavigation& navigation);
    // The hub's event while one is open, else empty.
    const std::string& HubEvent() const { return hubEvent_; }
    // Station mode (ApplicationShell__Station.cxx): the stream table (0..3)
    // this game follows by itself, -1 off. Turned on from the player's own
    // table card; it stays on while the hub's event is the same.
    int StationTable() const { return stationTable_; }
    void StopStation() { stationTable_ = -1; }
    // The station watches a live set of its table, following that table.
    void StationWatch(const ShellView& view, const std::string& set, const std::string& match, int table) { HubWatch(view, hubEvent_, set, match, table); }
    // The station's table moves on from `token` (a replay played, or missing from the archive).
    void StationAdvance(const ShellView& view, int table, const std::string& token);
    void LeaveOrganize() { deskEntered_.clear(); }
    // Whether a desk set is the organizer's own (tournament_matches::OwnMatch).
    bool OwnSet(const ShellView& view, const netplay::DeskSet& set) const;
    // The tournament's own page on the bracket site, to pass on; empty without one.
    std::string DeskShareLink() const;
    // Setup's first step known to be still to do, as a row id; empty when none is. A Discord
    // account not read yet, or whose latest read failed, is unknown and not reported as a step.
    std::string SetupNext(const ShellView& view) const;
    // Why a tournament match stopped, from its stable code, in words.
    static std::string TournamentFailure(const std::string& code);
    // A tournament's state on the bracket site in words (Live, Sign-ups, ...).
    static std::string EventState(const netplay::DeskEvent& event);
    // A match link named this match: the matches screen selects its service,
    // refreshes the list and focuses the match's Play row. `playNow`: the
    // player just clicked or pasted the link while free, so the match plays by
    // itself once the list shows it playable, while the matches screen is
    // shown: for a browser link (`linkSequence`, its OpenedLink::sequence) as
    // long as the runtime says it is direct, for a pasted one LinkPlaySeconds.
    // A service the player does not trust, or a match not in their list, is
    // said instead.
    void OpenMatch(const std::string& bridge, const std::string& match, bool playNow = false, std::uint64_t linkSequence = 0);
    // A match link from the browser (IdentityHubSeat.cxx): the site first says
    // where its set stands at the stream tables. Queued behind other sets on
    // a table, the hub opens and the player waits there until it is their
    // turn; anything else, or no answer within 5 s, is OpenMatch as before.
    void OpenLink(const std::string& bridge, const std::string& match, bool playNow, std::uint64_t linkSequence);
    // Every frame (from ReturnToHub): the link's answer, and a wait in a
    // table's queue that ends when the set is up.
    void SeatTick(const ShellView& view, MenuNavigation& navigation);
    // Where the site says the set whose start is held stands at the stream
    // tables: asked every few seconds while the hold lasts (HubPoll), null
    // until an answer came during it. The set screen says "next on stream"
    // only from it, since every set queued on a table is held.
    const netplay::HubSeat* HeldSeat(const ShellView& view) const;
    // Where the player stands for playing a match from the list: free (no room,
    // and no tournament match played or watched); in a room Ember leaves by
    // itself (one closing, or the room of the match that just ended, which
    // TournamentPlay holds until its last battle closes); or in a room they
    // must leave first (any other, the room of a match under way included).
    enum class RoomForPlay { Free, LeftByItself, LeaveFirst };
    static RoomForPlay RoomForPlayOf(const ShellView& v);
    // Whether a match link arriving now may play its match by itself: free
    // (RoomForPlayOf) and in no game (OpenMatch's playNow).
    static bool LinkMayPlay(const ShellView& v);
    // A tournament site asked the player to connect Discord on `bridge`: the
    // Connect Discord screen shows that service, from wherever the player is
    // in the steps. Nothing is sent to Discord until the player presses Connect.
    // `automatic`: the player just clicked the link at the menus, so the
    // steps run by themselves up to Discord's page; otherwise the screen
    // waits for Connect. A link for the sign-in already waited for only
    // shows it.
    void OpenDiscord(const std::string& bridge, bool automatic = false);
    // The service the Ember ID screens have selected, when the ID is ready and
    // the service is one the player trusts; empty otherwise. Public rooms use it.
    std::string UsableBridge(const ShellView& view) const;
    // Whether a Discord account is linked to the Ember ID on the usable service: this panel's read of the account,
    // else the ranking standing, the player's points and the friends, by netplay::LinkOf's one rule. Every screen
    // that needs it asks here.
    netplay::DiscordLink Discord(const ShellView& view) const;
    // Asks for the ID's status and the trusted services, for a screen outside
    // these that needs to know them.
    void Probe();
    // The panel is waiting for an answer from the helper.
    bool Waiting() const { return sent_ != 0 || !queue_.empty(); }
    // Public rooms, in one press: reads the Ember ID, creates it when nothing must
    // be typed, finds Ember's own service and trusts it. Where the setup stands is
    // PublicSetup(); the player's screens say it, since this panel's own status
    // line is silent off the Ember ID screens. The setup's requests are its own,
    // and so are their answers (see Owner).
    void SetUpPublicRooms(const ShellView& view);
    PublicSetupView PublicSetup() const { return setup_.View(); }
    // The setup's end (Done, NeedsId or Failed) has been shown.
    void ClearPublicSetup() { setup_.Clear(); }
    // The row the matches screen should focus, once it is among `rows`.
    std::string TakeFocus(const std::vector<MenuEntry>& rows);
    // The Ember ID row's line (on Online play): where to start, how many
    // matches are ready to play, or what the screens hold.
    std::string EntryDetail(const ShellView& view) const;
    // Settings > Discord's Discord account row: the account linked to the
    // Ember ID on the selected service, read again each time that screen
    // opens ("Linked · name"), or Not linked without a ready Ember ID or a
    // service. It opens Connect Discord for that service, or for Ember's own
    // without one, which switches the account or unlinks it.
    MenuEntry DiscordAccountRow(const netplay::DiscordLink& link) const;
    void OpenDiscordAccount(const ShellView& view, MenuNavigation& navigation);
    // Tournament matches ready to play on the service the matches are read
    // from; 0 without a ready ID and a service. Home shows a row while any are.
    int ReadyMatches(const ShellView& view) const;
    // The matches ready to play, as notices of the source MatchNoticeSource,
    // published every frame: each waits behind the bell, with Play and Later,
    // while it can be played and this PC does not play it already. One the
    // player has not been told of yet is a card on any screen, in a room too;
    // except while the matches screen already shows it, unless a match that
    // ended for a lost connection is being set up again (MatchAnnouncements
    // remembers those told across restarts). True when a card came up.
    static constexpr const char* MatchNoticeSource = "tournament";
    bool PublishReady(const ShellView& view, const std::string& screen, Notifications& notices, double now);
    // A ready match's notice or row answered with Play (`key` is the notice's):
    // My matches opens on it, and it plays as a match link's does when nothing holds the player.
    void PlayNotice(const ShellView& view, const std::string& key, MenuNavigation& navigation);
    // The hint bar's words while a match is ready and nothing else is said there; empty for none.
    std::string ReadyStatus(const ShellView& view) const;
    // Where the matches told are kept; the platform store unless a test supplies its own.
    using AnnouncedLoader = MatchAnnouncements::Loader;
    using AnnouncedSaver = MatchAnnouncements::Saver;
    void SetAnnouncedStore(AnnouncedLoader loader, AnnouncedSaver saver) { announced_.SetStore(std::move(loader), std::move(saver)); }
    // The tournament service's origin: the build's TournamentService unless
    // a test names one apart from Ember's own.
    void SetTournamentService(std::string origin) { tournamentService_ = std::move(origin); }
    // Every frame, before the rows: notes answers, sends the next request,
    // and wipes what the player typed once they leave these screens.
    void Update(const ShellView& view, const std::string& screen, const Submit& submit, double now);
    std::vector<MenuEntry> Rows(const ShellView& view, const std::string& screen, std::string& title) const;
    void Activate(const MenuAction& action, const ShellView& view, MenuNavigation& navigation);
    // A text row's accepted text or a choice's option.
    void Accept(const MenuAction& action, const ShellView& view);
    // The panel's own status line while one of its screens shows.
    bool Status(std::string& status, Tone& tone, double now) const;
    // The shell is hidden: wipes what was typed, as leaving the screens does,
    // drops requests not yet sent, and asks for a fresh status when the
    // screens show again.
    // Hiding Ember stops a Connect Discord setup, as
    // leaving its screen does; a wait for the browser goes on.
    // Ember is hidden (after Conceal): the answer in flight is still taken,
    // and a cancelled sign-in is still ended on its service.
    void Hidden(const ShellView& view, const Submit& submit, double now);
    void Conceal() {
        if (Starting()) CancelAttempt();
        Wipe(); queue_.clear(); play_.reset(); onScreens_ = false; lastScreen_.clear(); setup_.Stop();
    }
private:
    // Whose answer a request's is. The Ember ID screens, Connect Discord and
    // Home's reads in the background are one flow, whose answer is handled for
    // whichever of them is open when it comes (Finish). The one-press setup of
    // public rooms owns its requests: only it moves on their answers, which no
    // screen sees, and it sees no other answer (SetupFinish).
    enum class Owner { Screens, PublicSetup };
    // Which accounts a service's profile leads to reading: none, or Discord's.
    struct AccountReads {
        enum class Of { None, Discord };
        Of of = Of::None;
        static AccountReads Discord() { return {Of::Discord}; }
        bool ReadsDiscord() const { return of == Of::Discord; }
        bool operator==(const AccountReads& o) const { return of == o.of; }
    };
    // A request waiting to be sent. A look-up's answer is a service the
    // player may trust, not the selected one's profile. Every request names
    // the run of its owner it was queued in: for the screens, the Connect
    // Discord journey; once a new journey starts, an earlier read (or
    // Connect) is retired without effect, and an earlier change still
    // finishes but leaves the new journey's requests. For the setup, its own
    // run, which a restart or hiding Ember retires.
    // What a desk action is for, where its answer does more than say done:
    // a Watch starts watching once the site lets this Ember ID in, and a
    // refused chat message says why in the chat's words.
    enum class DeskActKind { Other, Watch, Chat };
    struct Queued {
        netplay::IdentityRequest request;
        bool lookUp = false;
        std::uint64_t journey = 0;
        // An inspection only to read these accounts on this service, which
        // leaves the selected service as it is.
        std::string account;
        AccountReads reads;
        Owner owner = Owner::Screens;
        DeskActKind deskAct = DeskActKind::Other;
    };
    bool Busy(const ShellView& view) const;
    bool Answered(const ShellView& view) const;
    void Finish(const ShellView& view);
    // The answer to the setup's own request in flight.
    void SetupFinish(const ShellView& view);
    void Queue(netplay::IdentityRequest request, bool lookUp, std::string account, AccountReads reads,
        DeskActKind deskAct);
    // Overloads instead of default arguments: clang (the laptop's cross build) rejects a default argument of a
    // nested type with default member initializers inside the enclosing class.
    void Queue(netplay::IdentityRequest request) { Queue(std::move(request), false, std::string(), AccountReads{}, DeskActKind::Other); }
    void Queue(netplay::IdentityRequest request, bool lookUp) { Queue(std::move(request), lookUp, std::string(), AccountReads{}, DeskActKind::Other); }
    void Queue(netplay::IdentityRequest request, bool lookUp, std::string account) { Queue(std::move(request), lookUp, std::move(account), AccountReads{}, DeskActKind::Other); }
    void Queue(netplay::IdentityRequest request, bool lookUp, std::string account, AccountReads reads) {
        Queue(std::move(request), lookUp, std::move(account), std::move(reads), DeskActKind::Other);
    }
    void QueueSetup(netplay::IdentityRequest request);
    // A request of the setup's is waiting or out.
    bool SetupPending() const;
    // The match `id` in the selected service's list is one the player can play now.
    bool CanPlay(const ShellView& view, const std::string& id) const;
    // The read in flight failed: its service's accounts are not trusted, and a
    // sign-in waiting on it pauses its polls.
    void ReadFailed();
    // Reads the accounts `reads` names on `bridge` (its profile first),
    // leaving the selected service as it is.
    void ReadAccount(const netplay::IdentityBridge& bridge, AccountReads reads);
    // A service's profile was read: each account `reads` names that it keeps
    // is asked for, and whether it names a bracket site for the desk is noted.
    void ReadSiteAccounts(const netplay::IdentityView& id, const std::string& bridge, const AccountReads& reads);
    // Reading those accounts failed: none of them is trusted.
    void AccountReadsFailed(const std::string& bridge, const AccountReads& reads);
    // The account last read from `bridge` as the row's value: its name, or
    // Not connected; nothing while it is unread or its latest read failed.
    void ShowAccount(MenuEntry& row, const SignInTarget& target, const std::string& bridge) const;
    // Drops the requests waiting to be sent after the one in flight failed,
    // unless it came from an earlier journey: those are not its to drop.
    void DropQueue();
    void Collect(const ShellView& view, double now);
    void Send(const ShellView& view, const Submit& submit, double now);
    void Say(std::string text, Tone tone, double seconds = 6);
    void Wipe();
    void Refresh(const ShellView& view, const std::string& screen);
    void SelectBridge(const ShellView& view, const std::string& bridge);
    // Sends a waiting Play or Stop, or the assignment refresh the matches screen wants.
    void SendTournament(const ShellView& view, const std::string& screen, const Submit& submit);
    // The tournament matches screen's rows, and its own rows' presses (IdentityMatches.cxx).
    void MatchesRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    bool MatchesActivate(const MenuAction& a, const ShellView& view);
    // The tournament desk's screens (IdentityDesk.cxx), on the bracket site
    // Ember's own service names: their rows, presses and Left/Right, and the
    // read every few seconds while one is open.
    static bool DeskScreen(const std::string& screen);
    // Whether Ember's own service names a bracket site.
    bool DeskOffered(const ShellView& view) const;
    const netplay::DeskSet* DeskSelected(const ShellView& view) const;
    void DeskPoll(const ShellView& view, const std::string& screen);
    void DeskRows(const ShellView& view, const std::string& screen, std::vector<MenuEntry>& rows, std::string& title) const;
    // Organize's own rows: Setup first, the invite, or the organizer's tournaments.
    void OrganizeRows(const ShellView& view, std::vector<MenuEntry>& rows, bool busy) const;
    // The Setup tab's checks, each with the one press that fixes it.
    void SetupRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    // A tournament's sets, grouped by what they need, or as the bracket.
    void SetRows(const ShellView& view, const std::string& screen, std::vector<MenuEntry>& rows) const;
    void DraftRows(const ShellView& view, std::vector<MenuEntry>& rows, std::string& title, bool busy) const;
    bool DeskActivate(const MenuAction& a, const ShellView& view, MenuNavigation& navigation);
    bool DeskAccept(const MenuAction& a, const ShellView& view);
    // The hub's read every few seconds while it shows (the chat after the
    // last message heard), and the events the player is in on the
    // Tournaments area; its rows, presses and typed text.
    void HubPoll(const ShellView& view, const std::string& screen);
    // Whether the player streams one of tables 2 to 4 of the hub's event: their
    // game reads the hub now and then wherever they are, so they count as there.
    bool KeepsTable(const ShellView& view) const;
    void HubRows(const ShellView& view, std::vector<MenuEntry>& rows, std::string& title) const;
    // One card per event the player is in, on the Tournaments area.
    void HubEventRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    bool HubActivate(const MenuAction& action, const ShellView& view, MenuNavigation& navigation);
    bool HubAccept(const MenuAction& action, const ShellView& view);
    // The stream tables (IdentityHubTables.cxx): each table a card that opens
    // in place with its queue, Go now, Skip, the break, Copy OBS link, Watch
    // and Station mode; the event's replays, each sent to a table from its
    // row. Their presses, Left/Right and Y.
    void TableRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    // An organizer's Needs you card per table without its streamer and with live sets
    // waiting, with Play off stream and Move to table M in place.
    void AwayRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    void ReplayRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    // An organizer's open set card on the hub: Send to table N in place of the desk's stream row.
    void SendRows(const ShellView& view, std::vector<MenuEntry>& rows) const;
    bool TableActivate(const MenuAction& action, const ShellView& view, MenuNavigation& navigation);
    bool TableAdjust(const MenuAction& action, const ShellView& view);
    bool TableShortcut(const MenuAction& action, const ShellView& view, const std::string& focus);
    // Whether the asker may change stream table `n` (organizers any, a streamer their own).
    bool MayRunTable(const netplay::Hub& hub, int n) const;
    // Adds `token` to table `n` (`at`: end, next or now).
    void SendItem(const ShellView& view, int n, const std::string& token, const char* at);
    // Asks the site to let this player watch `set` (its match `match`), then
    // watches it following `stream` of `event`.
    void HubWatch(const ShellView& view, const std::string& event, const std::string& set, const std::string& match, int stream);
    // A set's actions (call, hold, watch, stream, decide or void a game),
    // as desk-set lists them and the desk's open card shows them.
    void SetActionRows(const ShellView& view, const netplay::DeskSet& set, std::vector<MenuEntry>& rows, bool busy) const;
    // The open set card (IdentityDeskCard.cxx): its actions in place, or its
    // result being fixed. Opening keeps the row it came from, to go back to.
    void OpenCard(const std::string& set, const std::string& from, MenuNavigation& navigation);
    void CardRows(const ShellView& view, const netplay::DeskSet& set, std::vector<MenuEntry>& rows, bool busy) const;
    bool CardActivate(const MenuAction& a, const ShellView& view, MenuNavigation& navigation);
    bool FixAdjust(const MenuAction& a);
    void StartFix(const netplay::DeskSet& set, int gamesToWin);
    // A desk action at `path` with `command` as its body, for `kind`.
    void DeskSend(const ShellView& view, const std::string& path, const nlohmann::json& command, DeskActKind kind);
    void DeskSend(const ShellView& view, const std::string& path, const nlohmann::json& command) {
        DeskSend(view, path, command, DeskActKind::Other);
    }
    // Says so when the list a link's refresh brought back lacks its match.
    void CheckOpenedMatch(const netplay::tournament::AssignmentList& list);
    // Reads the service list again after the helper answered for a dormant
    // built-in service, which that use made one of the player's.
    void ReadIfFirstUse(const ShellView& view, const std::string& bridge);
    // The service row of Linked accounts or My matches: `chosen` is that screen's own selection.
    MenuEntry ServiceRow(const ShellView& view, const netplay::IdentityBridge& bridge, const std::string& chosen) const;
    std::optional<MenuEntry> DiscordRow(const ShellView& view, bool busy) const;
    // Ember's own service, once trusted; null before.
    const netplay::IdentityBridge* EmberBridge(const ShellView& view) const;
    // The tournament service, once trusted; null before.
    const netplay::IdentityBridge* TournamentBridge(const ShellView& view) const;
    // My matches' service when none is chosen: the tournament service once
    // trusted, else the player's first; empty for none.
    std::string DefaultMatchesBridge(const ShellView& view) const;
    // The trusted service the Connect Discord screen is for: the one its link
    // named, or Ember's own; null until the player trusts it.
    const netplay::IdentityBridge* ConnectTarget(const ShellView& view) const;
    void ConnectRows(const ShellView& view, std::vector<MenuEntry>& rows, bool busy) const;
    // Connect Discord's next request once the service list is known.
    void ConnectNext(const ShellView& view);
    // The press of Connect Discord: runs the steps from wherever they stand.
    void ConnectGo(const ShellView& view);
    // Ember's own service, found by its look-up, may be trusted now; the
    // player has not removed it (the helper remembers removals).
    bool EmberOffered() const;
    bool Removed(const ShellView& view, const std::string& bridge) const;
    // Connect Discord's own rows: true when `a` was one of them.
    bool ConnectActivate(const MenuAction& a, const ShellView& view);
    // Connect Discord's steps start, or start again, from wherever they stand,
    // ending a sign-in under way on its service first.
    void StartSteps();
    // A Discord account was read: running steps open Discord's page for a
    // service with none connected, and stop for one already connected.
    void ConnectAccountRead(const ShellView& view);

    // Discord's browser sign-in (IdentitySignIn.cxx).
    // `screen` is the target's Connect screen.
    bool AtScreenOf(const SignInTarget& target, const std::string& screen) const;
    // Opens the target's page for `bridge`, noting the account connected now.
    // Another sign-in under way ends on its service first.
    void OpenSignIn(const SignInTarget& target, const std::string& bridge);
    // Stops the attempt: what it queued and has not sent goes too, and an
    // answer already out no longer advances it.
    void CancelAttempt();
    // Ends another sign-in under way on its service, before `target` starts one.
    void EndOtherSignIn(const SignInTarget& target);
    // A new Connect Discord journey starts: what becomes of the sign-in under way.
    void RetireSignIn();
    // Connect Discord's steps run, or a sign-in's page is being opened.
    bool Starting() const;
    // The target has steps or a sign-in under way, which Cancel stops.
    bool ActiveFor(const SignInTarget& target) const;
    // The target's sign-in on `bridge` waits for the browser, and its last read worked.
    bool WaitingOn(const SignInTarget& target, const std::string& bridge) const;
    // The Discord account read in flight failed: it is not trusted,
    // and a sign-in waiting on it pauses its polls.
    void SiteReadFailed();
    // The Discord row of the Ember ID screen (on Ember's own service) or of
    // Tournaments > Setup (on the tournament service); `service` is null until trusted.
    MenuEntry DiscordIdentityRow(const netplay::IdentityBridge* service) const;
    // The site on `target`: waiting for the browser, connected, off, or Connect.
    void SignInRows(const ShellView& view, const SignInTarget& site, const netplay::IdentityBridge& target, std::vector<MenuEntry>& rows, bool busy) const;
    // Connect, Unlink, Cancel and Try again for Discord: true when `a` was one of them.
    bool SignInActivate(const MenuAction& a, const ShellView& view);
    // The answer to a Discord read, Connect or Disconnect.
    void SignInFinish(const ShellView& view);
    // While the site's page is open, its account is read again every few
    // seconds on the screens that show it.
    void SignInPoll(const std::string& screen, double now);
    // `screen` shows the account the attempt waits for.
    bool ShowsWait(const std::string& screen) const;
    // Connect Discord starts over: Discord's sign-in from an earlier visit is
    // no longer waited for, and its late answers start no wait (RetireSignIn).
    void NewJourney();
    // The answer in flight is a read or Connect from a journey since replaced.
    bool Superseded() const;

    std::deque<Queued> queue_;
    // Cancelled sign-ins to end on their services, sent before anything
    // else. Held apart from the queue, which failures and hiding clear.
    std::deque<netplay::IdentityRequest> cleanup_;
    std::uint64_t nextTicket_ = 0, sent_ = 0;
    netplay::IdentityOp sentOp_ = netplay::IdentityOp::None;
    Owner sentOwner_ = Owner::Screens;
    bool sentLookUp_ = false;
    std::string sentAccount_;
    AccountReads sentReads_;
    // The Connect Discord journey, and the one the request in flight was
    // queued in. While its answer is handled, what it queues belongs to that
    // journey too: an earlier journey's follow-up reads are not queued.
    std::uint64_t journey_ = 1, sentJourney_ = 1;
    bool finishing_ = false;
    double sentAt_ = 0, now_ = 0;
    bool onScreens_ = false;
    std::string lastScreen_;
    std::string message_;
    Tone messageTone_{};
    double messageUntil_ = 0;
    // What the player typed. The passphrase fields are secrets.
    std::string newPassphrase_, newConfirm_, backupPassphrase_, backupConfirm_, restorePassphrase_;
    // The address starts as Ember's own tournament service, the one most
    // players trust; any other can be typed over it.
    std::string restorePath_, origin_ = EmberService, code_;
    // The selected service and site, and the service whose links the view lists.
    std::string bridge_, connection_, listedBridge_, sentBridge_, sentOrigin_, sentTarget_, sentCommand_;
    // My matches' service, apart from `bridge_` so that a match link or the
    // tournament service never moves the player's accounts, public rooms or
    // friends, and the reverse.
    std::string matchesBridge_;
    std::string tournamentService_ = TournamentService;
    // Each account last read, by sign-in and service: its
    // user ID (empty when none is connected), name and when it connected,
    // whether it was ever read, and whether the latest read of the service
    // or the account failed (then the Connect screen trusts none of it until
    // Try again succeeds).
    struct SiteAccount : netplay::IdentityAccount {
        bool read = false, failed = false;
        void Set(const netplay::IdentityAccount& now) { IdentityAccount::operator=(now); read = true; failed = false; }
    };
    std::map<std::pair<SignInSource, std::string>, SiteAccount> accounts_;
    // The desk's event and set on screen, and when the desk is read next.
    std::string deskEvent_, deskSet_, deskEntered_;
    // The match a desk Watch asked the site to let this organizer watch, and
    // its service: watched once the site says yes.
    std::string deskWatch_, deskWatchBridge_;
    DeskActKind sentDeskAct_ = DeskActKind::Other;
    // A watch from the hub follows its event's stream `deskWatchStream_`
    // (deskWatchEvent_, empty for the desk's own event and stream 0).
    std::string deskWatchEvent_;
    int deskWatchStream_ = 0;
    // The hub: its event (returned to after a set), when it is read next,
    // when the events the player is in are read next, and whether its last
    // read failed. The People row open in place and its Make streamer armed
    // to confirm, and the chat message whose Delete is armed. The play and
    // the followed stream seen last, to tell when one ends, and a return
    // waiting for the post-match prompt to close. Why the last chat message did not go
    // (too fast, too long), said under the chat's box until chatNoteUntil_.
    std::string hubEvent_, chatNote_, promoteOpen_, promoteArmed_, chatArmed_, hubFollowed_;
    double chatNoteUntil_ = 0;
    // The stream tables: the card open in place (-1 none), the queue item
    // whose Remove is armed ("<n>:<i>"), the replay row open with its Send
    // rows and each replay row's game pick (0 all, else the game), and the
    // table Station mode follows (-1 off).
    int tableOpen_ = -1, stationTable_ = -1;
    std::string tableArmed_, replayOpen_;
    // The queue item open in place with its Move to table N chips ("<n>:<i>").
    std::string queueOpen_;
    // A match link's seat asked of the site (until when, and whether its
    // answer came), and a set waited for in a table's queue (its event).
    struct SeatWait {
        std::string bridge, match, event;
        bool direct = false;
        std::uint64_t linkSequence = 0;
        double until = 0;
        bool answered = false;
    };
    std::optional<SeatWait> seatAsk_, seatWait_;
    // The held match whose seat the site answered during its hold, and when
    // the seat is asked again.
    std::string heldSeat_;
    double heldSeatAt_ = 0;
    std::map<std::string, int> replayGame_;
    double hubReadAt_ = 0, hubEventsAt_ = 0;
    bool hubFailed_ = false, hubReturn_ = false;
    // The ready sets already told, by event (desk_board::ReadyTold).
    std::map<std::string, std::set<std::string>> readyTold_;
    netplay::tournament::Phase hubPhase_ = netplay::tournament::Phase::Idle;
    // Fix result's draft: each side's games (at most `most`; the one ahead
    // wins) and what they were, a disqualified slot (-1 none), or a reset to replay.
    struct ResultFix { std::string set; int score[2] = {0, 0}, from[2] = {0, 0}; int most = 2, dq = -1; bool reset = false; };
    ResultFix fix_;
    // The set card open on the desk, the row it was opened from, and the
    // action that asks once more before it acts (its button says Confirm).
    std::string deskOpen_, deskOpenFrom_, deskArmed_;
    double deskReadAt_ = 0;
    // The desk's last read of the bracket site, or of the service that names
    // it, failed or timed out: Organize and Bracket say so with a retry instead of waiting.
    bool deskFailed_ = false;
    // Ember's own service, when it names a bracket site for the desk, and that site.
    std::string deskBridge_, deskSite_;
    SiteAccount& Account(const SignInTarget& target, const std::string& bridge);
    const SiteAccount* FindAccount(const SignInTarget& target, const std::string& bridge) const;
    // The service a connect link named, empty for Ember's own, and the one
    // Discord's page last opened for in this journey: a link for either
    // shows the journey rather than starting it again. Whether this visit
    // already looked Ember's own service up.
    std::string connectBridge_, discordService_;
    bool connectLookedUp_ = false;
    // A Connect opened from the Tournaments area for the tournament service
    // selects it while it runs; leaving it puts back the selection it found.
    std::optional<std::string> connectReturn_;
    // The sign-in under way, one at a time (IdentitySignIn.cxx): the
    // sign-in and service it is for, the account
    // connected when its page was opened (only a connection since then
    // finishes it, another account's or the same one's again), and its phase.
    // Steps: Connect Discord's own steps up to Discord's page
    // (IdentityConnect.cxx), Discord only and with no service yet. Opening:
    // its page is being opened. Waiting: the page is open and waited for.
    // Stopped: by a failure, Cancel or its deadline; only Connect or Try
    // again starts it again. Its wait for the browser: until when it can
    // finish (0 when none runs), when its account is read next, and whether
    // a failed read paused the reads until Try again; a new page for the same
    // site and service keeps the wait running. Replaced as a whole, never
    // edited field by field into another site's or service's sign-in.
    struct SignInAttempt {
        enum class Phase { Steps, Opening, Waiting, Stopped };
        SignInTarget target;
        std::string bridge;
        netplay::IdentityAccount before;
        Phase phase = Phase::Opening;
        double until = 0, pollAt = 0;
        bool paused = false;
    };
    std::optional<SignInAttempt> signIn_;
    // The backup the view's preview describes, while the path still names it.
    std::string previewPath_;
    // A service the player looked up and may now trust.
    netplay::IdentityBridge found_;
    PublicRoomsSetup setup_;
    // Away from these screens, Home learns the Ember ID's state and the
    // services (again after a failure, quietly), then the matches every
    // minute: whether the services are known, when to read next, and the
    // matches told.
    bool servicesKnown_ = false;
    double backgroundAt_ = 0, assignmentsAt_ = 0;
    // Until when the matches are watched for one the bridge sets up again
    // after a lost connection (RestartWatchSeconds).
    double restartWatchUntil_ = 0;
    MatchAnnouncements announced_;
    // The assignment list is wanted for the selected service; a Play or Stop
    // waiting to be sent; and what the last refresh said, to report a failure once.
    bool wantAssignments_ = false, loadingAssignments_ = false;
    std::optional<netplay::tournament::Command> play_;
    std::string assignmentsError_;
    netplay::tournament::Phase phase_ = netplay::tournament::Phase::Idle;
    // The match a link named, until its row is focused or found missing: its
    // service, its row, and the refreshes finished before its own was sent.
    struct OpenedMatch {
        std::string bridge, row;
        std::optional<std::uint64_t> finishedBefore;
        std::string match;
    };
    std::optional<OpenedMatch> opened_;
    // The match a fresh link plays by itself, and until when (OpenMatch).
    struct LinkedPlay { std::string match; double until = 0; std::uint64_t linkSequence = 0; };
    std::optional<LinkedPlay> linkedPlay_;
    // The match a link named that the player may only watch: it is not in their
    // list, or its service is not trusted. Its row stays until another link opens.
    std::string watchBridge_, watchMatch_;
    // The player can start watching a match now (CanWatch).
    bool CanWatch(const ShellView& v) const;
    // The row for the match a link named that the player may only watch: Watch itself, or why
    // it cannot be used yet. None when no link named one, or it names another service than the one shown.
    std::optional<MenuEntry> WatchEntry(const ShellView& v) const;
    // How the watch is going, and Stop while it is under way (IdentityPanel__Watch.cxx).
    void AppendWatchState(const ShellView& v, std::vector<MenuEntry>& rows) const;
    // True when `action` is Watch on the Watch row, which then starts the watch if it still can.
    bool ActivateWatch(const MenuAction& action, const ShellView& v);
};
} }
