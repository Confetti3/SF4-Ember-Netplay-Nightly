// The Tournaments area's rows (ApplicationShell__Tournaments.cxx draws them):
// Setup, which checks what playing in a tournament needs and fixes each part
// with one press, and the organizer's desk on the bracket site Ember's own
// service names: the invite that makes the player an organizer there, the
// tournaments they run, one tournament's sets grouped by what they need or as
// its bracket, and the desk's actions on a set (call again, hold, decide or
// void a game). A tournament is made and set up here (desk-draft) and moved
// through its states as the site allows, starting its bracket among them. The
// reads repeat every few seconds while a desk screen is open.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "BracketLayout.hxx"
#include "NetworkFeedback.hxx"
#include "TournamentDeskBoard.hxx"
#include "TournamentMatchesView.hxx"
#include "../common/Localization.hxx"
#include "../common/JsonDump.hxx"
#include "../common/LocalTime.hxx"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <ctime>
#include <iterator>

namespace sf4e { namespace ui {
using netplay::IdentityOp;
using netplay::IdentityRequest;
namespace {
constexpr double DeskReadSeconds = 10;
constexpr const char* TournamentsPath = "/tournaments";
// Its column on the drawn desk: 0 what needs the organizer, 1 the sets under
// way, 2 what is called next, the stream and the event's own rows.
int DeskColumn(const MenuEntry& e, const std::vector<netplay::DeskSet>& sets) {
    if (e.id == "dk-myset" || e.id.compare(0, 8, "dk-need:") == 0) return 0;
    if (e.id.compare(0, 7, "dk-set:") != 0) return 2;
    const auto* set = desk_board::FindSet(sets, e.id.substr(7));
    return set && desk_board::PaneOf(*set) == 1 ? 1 : 2;
}
// The set a need's row is about ("dk-need:<kind>:<set>"), empty for one about entrants.
// A need's kind in words, as the desk's card says it.
std::string NeedWord(desk_board::NeedKind kind) {
    switch (kind) {
    case desk_board::NeedKind::Review: return loc::T("desk.need.review");
    case desk_board::NeedKind::NotCheckedIn: return loc::T("desk.need.not_checked_in");
    case desk_board::NeedKind::Waiting: return loc::T("desk.need.waiting");
    case desk_board::NeedKind::NotReached: return loc::T("desk.need.not_reached");
    case desk_board::NeedKind::Held: return loc::T("desk.need.held");
    default: return loc::T("desk.need.no_ember_id");
    }
}
std::string JoinedNames(const std::vector<std::string>& names) {
    std::string text;
    for (const auto& n : names) text += (text.empty() ? "" : ", ") + n;
    return text;
}
std::string NeedSet(const std::string& row) {
    if (row.compare(0, 8, "dk-need:") != 0) return {};
    const auto colon = row.find(':', 8);
    return colon == std::string::npos ? std::string() : row.substr(colon + 1);
}
// The helper's or the site's word in the player's language, or as it came
// when this build does not know it.
std::string DeskWord(const std::string& code, std::initializer_list<std::pair<const char*, const char*>> words) {
    for (const auto& word : words) if (code == word.first) return loc::T(word.second);
    return code;
}
std::string StateText(const netplay::DeskSet& s) {
    return DeskWord(s.state.empty() ? "waiting" : s.state, {{"waiting", "desk.state.waiting"}, {"not_ready", "desk.state.not_ready"},
        {"playing", "desk.state.playing"}, {"needs_review", "desk.state.needs_review"}, {"done", "desk.state.done"},
        {"held", "desk.state.held"}});
}
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
std::string Players(const netplay::DeskSet& s) { return loc::Tf("desk.players", Name(s.players[0]), Name(s.players[1])); }
// Drawn games are replayed and never scored: said beside the score.
std::string Score(const netplay::DeskSet& s) {
    if (!s.scored) return {};
    const auto draws = std::count_if(s.games.begin(), s.games.end(),
        [](const netplay::DeskGame& g) { return g.state == "accepted" && g.outcome == "draw"; });
    return draws ? loc::Tf("desk.score_draws", s.score[0], s.score[1], static_cast<int>(draws)) : loc::Tf("desk.score", s.score[0], s.score[1]);
}
const netplay::DeskEvent* FindEvent(const netplay::IdentityView& id, const std::string& event) {
    const auto it = std::find_if(id.deskEvents.begin(), id.deskEvents.end(), [&](const netplay::DeskEvent& e) { return e.id == event; });
    return it == id.deskEvents.end() ? nullptr : &*it;
}
bool Allows(const netplay::DeskEvent& e, const char* action) {
    return std::find(e.actions.begin(), e.actions.end(), action) != e.actions.end();
}
// Before the bracket is made its settings may change.
bool Settable(const netplay::DeskEvent& e) {
    return e.status == "draft" || e.status == "planned" || e.status == "sign_ups" || e.status == "check_in";
}
std::string EventStatus(const std::string& status) {
    return DeskWord(status, {{"draft", "desk.site.draft"}, {"planned", "desk.site.planned"}, {"sign_ups", "desk.site.sign_ups"},
        {"check_in", "desk.site.check_in"}, {"live", "desk.site.live"}, {"finished", "desk.site.finished"},
        {"archived", "desk.site.archived"}, {"cancelled", "desk.site.cancelled"}});
}
// The site's moves this build has words for; starting the bracket has a row of its own.
constexpr std::pair<const char*, const char*> Moves[] = {
    {"plan", "desk.move.plan"}, {"open_sign_ups", "desk.move.open_sign_ups"}, {"close_sign_ups", "desk.move.close_sign_ups"},
    {"open_check_in", "desk.move.open_check_in"}, {"reopen_sign_ups", "desk.move.reopen_sign_ups"},
    {"archive", "desk.move.archive"}, {"cancel", "desk.move.cancel"}};
constexpr int FirstTo[] = {1, 2, 3, 4, 5, 7, 10};
// The most players a tournament takes; 0 is no limit.
constexpr int Caps[] = {0, 8, 16, 32, 64, 128};
std::string CapText(std::uint64_t cap) { return cap ? std::to_string(cap) : std::string(loc::T("tm.draft.no_limit")); }
std::string FormatText(bool doubleElimination) { return loc::T(doubleElimination ? "tm.format.double" : "tm.format.single"); }
// The set a waiting card's Select calls.
bool Callable(const netplay::DeskSet& s) { return s.state == "waiting" && !s.held; }
// A set whose Ember match is being played: watched, put on stream and held
// for it on the bridge, game by game.
bool Played(const netplay::DeskSet& s) { return !s.matchId.empty() && s.state != "done"; }
// `at` moved by `days` on the player's calendar, the same clock time across
// a summer time change; 0 (not set) starts tomorrow at 20:00.
std::uint64_t DaysLater(std::uint64_t at, int days) {
    std::tm local = {};
    if (!LocalTm(at ? static_cast<std::time_t>(at) : std::time(nullptr), local)) return 0;
    local.tm_mday += at ? days : 1; local.tm_isdst = -1;
    if (!at) { local.tm_hour = 20; local.tm_min = 0; local.tm_sec = 0; }
    return static_cast<std::uint64_t>(std::mktime(&local));
}
}

bool IdentityPanel::DeskOffered(const ShellView& v) const {
    const auto* ember = TournamentBridge(v);
    return ember && deskBridge_ == ember->id;
}

bool IdentityPanel::DeskScreen(const std::string& screen) {
    return screen == "tournament-desk" || screen == "desk-event" || screen == "desk-draft" || screen == "tm-bracket";
}

const netplay::DeskEvent* IdentityPanel::DeskShown(const ShellView& v) const {
    const auto& events = v.identity.deskEvents;
    if (const auto* open = FindEvent(v.identity, deskEvent_)) return open;
    // None opened yet: the one live, else the first.
    const auto live = std::find_if(events.begin(), events.end(), [](const netplay::DeskEvent& e) { return e.status == "live"; });
    return live != events.end() ? &*live : events.empty() ? nullptr : &events.front();
}

const netplay::DeskEvent* IdentityPanel::OrganizedLive(const ShellView& v) const {
    if (!DeskOffered(v)) return nullptr;
    const auto& events = v.identity.deskEvents;
    const auto live = std::find_if(events.begin(), events.end(), [](const netplay::DeskEvent& e) { return e.status == "live"; });
    return live == events.end() ? nullptr : &*live;
}

std::string IdentityPanel::EventState(const netplay::DeskEvent& event) { return EventStatus(event.status); }

bool IdentityPanel::EnterLiveDesk(const ShellView& v, MenuNavigation& nav) {
    const auto* live = OrganizedLive(v);
    if (!live || deskEntered_ == live->id) return false;
    deskEntered_ = deskEvent_ = live->id; deskReadAt_ = 0;
    // The live tournament's desk is in its hub, with the streams and the chat.
    OpenHub(live->id, nav);
    return true;
}

void IdentityPanel::OpenDesk(const ShellView& v, MenuNavigation& nav) {
    const auto* live = OrganizedLive(v);
    if (!live) return;
    deskEvent_ = live->id; deskReadAt_ = 0;
    // Back from the desk (in the hub) returns to the set the organizer plays.
    nav.Push("tournament-desk"); OpenHub(live->id, nav);
}

bool IdentityPanel::OwnSet(const ShellView& v, const netplay::DeskSet& s) const {
    const auto& t = v.tournament;
    return tournament_matches::OwnMatch(s.matchId, t.list.items, v.room.tournament.matchId,
        netplay::tournament::PlayUnderWay(t.phase) ? t.matchId : std::string());
}

std::string IdentityPanel::DeskShareLink() const {
    return deskSite_.empty() || deskEvent_.empty() ? std::string() : deskSite_ + "/t/" + deskEvent_;
}

std::string IdentityPanel::TournamentsEntry(const ShellView& v) const {
    return SetupNext(v).empty() ? "tournament-matches" : "tm-setup";
}

std::string IdentityPanel::SetupNext(const ShellView& v) const {
    if (v.identity.state != "ready") return "tm-id";
    const auto* ember = TournamentBridge(v);
    if (!ember) return "tm-service";
    // A Discord account not read yet, or whose latest read failed, is not asked for.
    const auto* discord = FindAccount(SignInTarget::Discord(), ember->id);
    return discord && discord->read && !discord->failed && discord->user.empty() ? DiscordConnectScreen : std::string();
}

// Each check says Done, or what its one press does; a done one is information only.
void IdentityPanel::SetupRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const auto& id = v.identity;
    const auto setup = setup_.View();
    const auto check = [&](const char* rowId, std::string label, bool done, std::string detail) {
        auto row = Row(rowId, std::move(label), setup.step == PublicSetupStep::Failed && !done ? setup.failure : std::move(detail));
        row.value = loc::T(done ? "tm.setup.done" : setup.Running() ? "tm.setup.working" : "tm.setup.fix");
        row.info = done;
        row.enabled = done || !setup.Running();
        rows.push_back(std::move(row));
    };
    const bool ready = id.state == "ready";
    check("tm-id", loc::T("screen.identity"), ready,
        loc::T(ready ? "tm.setup.id_done" : id.state == "locked" ? "identity.state.locked_detail" : "tm.setup.id_detail"));
    check("tm-service", loc::T("identity.service"), TournamentBridge(v) != nullptr, loc::T("tm.setup.service_detail"));
    rows.push_back(DiscordIdentityRow(TournamentBridge(v)));
    rows.push_back(InfoRow("tm-network", loc::T("network.status"), DescribeNat(v.netReport.nat), DescribeNatDetail(v.netReport)));
    rows.push_back(Row("linked-accounts", loc::T("screen.linked_accounts"), loc::T("tm.setup.linked_detail"), ready));
}

void IdentityPanel::OrganizeRows(const ShellView& v, std::vector<MenuEntry>& rows, bool busy) const {
    const auto& id = v.identity;
    const auto next = SetupNext(v);
    if (next == DiscordConnectScreen) { rows.push_back(NeedsDiscordRow()); return; }
    // A failed read is said where the screen would wait, with a retry.
    if (deskFailed_ && (!DeskOffered(v) || !id.deskAccess.known) && next.empty()) {
        rows.push_back(Row("dk-retry", loc::T("desk.read_failed"), loc::T("desk.read_failed_detail")));
        return;
    }
    if (!DeskOffered(v)) {
        // Organizing needs what playing needs; Ember's own service is then read for its bracket site.
        if (!next.empty()) rows.push_back(Row("tm-setup", loc::T("tm.organize.setup"), loc::T("tm.organize.setup_detail")));
        else rows.push_back(InfoRow("dk-checking", loc::T("tm.organize.checking"), {}, loc::T("tm.organize.checking_detail")));
        return;
    }
    if (!id.deskAccess.known) { rows.push_back(InfoRow("dk-checking", loc::T("tm.organize.checking"), {}, {})); return; }
    // Organizing is by invitation while it is new: who to ask, then the invite.
    if (id.deskAccess.inviteOnly && !id.deskAccess.allowed) {
        rows.push_back(Row("tm-ask", loc::T("tm.organize.ask"), loc::T("tm.organize.ask_detail")));
        rows.push_back(TextRow("dk-invite", loc::T("desk.invite_code"), {}, 11, !busy));
        rows.back().detail = loc::T("desk.mode_invite_detail");
        return;
    }
    rows.push_back(Row("dk-new", loc::T("desk.draft.new"), loc::T("desk.draft.new_detail"), !busy));
    for (const auto& event : id.deskEvents) {
        auto row = Row("dk-event:" + event.id, event.title,
            event.startsAt ? loc::Tf("desk.event.starts", LocalTime(event.startsAt)) : std::string(loc::T("common.not_set")));
        row.value = EventStatus(event.status);
        row.userText = true;
        rows.push_back(std::move(row));
    }
    if (id.deskEvents.empty()) rows.push_back(InfoRow("dk-none", loc::T("desk.none"), {}, loc::T("desk.none_detail")));
    rows.push_back(Row("dk-open", loc::T("desk.open_browser"), loc::T("desk.open_browser_detail"), !busy));
}

// The run page groups the sets by what they need; the bracket lists them
// round by round down each side, and the pad moves over its cards where
// they are drawn (MenuNavigation::Place).
void IdentityPanel::SetRows(const ShellView& v, const std::string& screen, std::vector<MenuEntry>& rows) const {
    const auto* event = DeskShown(v);
    if (!event) return;
    if (v.identity.deskEvent != event->id) { rows.push_back(InfoRow("dk-loading", loc::T("desk.loading"), {}, {})); return; }
    const auto setRow = [&](const netplay::DeskSet& s) {
        // Its detail, which is also what is spoken, says when both players are ready at their table.
        const bool ready = s.bothReady && s.state != "done";
        auto row = Row("dk-set:" + s.id, Players(s), s.roundLabel + "\n\n" + StateText(s) + (ready ? " \xC2\xB7 " + std::string(loc::T("desk.live.both_ready")) : std::string()));
        row.value = Score(s).empty() ? StateText(s) : Score(s);
        // The organizer's own set says so, so they never take it for another.
        if (OwnSet(v, s)) { row.value = std::string(loc::T("desk.own_set")) + " \xC2\xB7 " + row.value; row.valueHighlighted = true; }
        row.userText = true;
        if (Callable(s)) row.hint = loc::T("desk.call_short");
        return row;
    };
    const auto& sets = v.identity.deskSets;
    // Before Start there is no bracket: said with the event's state, not as an empty one.
    if (sets.empty() && Settable(*event)) {
        rows.push_back(InfoRow("dk-empty", loc::T("desk.not_started"), EventStatus(event->status), loc::T("desk.not_started_detail")));
        return;
    }
    if (sets.empty()) { rows.push_back(InfoRow("dk-empty", loc::T("desk.no_sets"), {}, {})); return; }
    // The desk: the live sets, then what to call next, as drawn; decided sets are the bracket's.
    if (screen == "desk-event") {
        for (const auto& live : desk_board::LiveSets(v.identity.deskBoard, sets)) { rows.push_back(setRow(*live.set)); rows.back().group = loc::T("desk.pane.live"); }
        for (const auto& next : desk_board::UpNext(v.identity.deskBoard, sets)) { rows.push_back(setRow(*next.set)); rows.back().group = loc::T("desk.group.next"); }
        return;
    }
    const int rounds = [&] {
        std::vector<int> played;
        for (const auto& s : sets) played.push_back(s.round);
        return bracket::WinnersRounds(played, event->doubleElimination);
    }();
    struct Placed { const netplay::DeskSet* set; bracket::Place at; };
    std::vector<Placed> placed;
    for (const auto& s : sets)
        if (const int position = bracket::PositionOf(s.id); position >= 0) placed.push_back({&s, bracket::PlaceOf(s.round, position, rounds)});
    std::stable_sort(placed.begin(), placed.end(), [](const Placed& a, const Placed& b) {
        return std::tie(a.at.losers, a.at.column, a.at.row) < std::tie(b.at.losers, b.at.column, b.at.row);
    });
    for (const auto& p : placed) rows.push_back(setRow(*p.set));
}

void IdentityPanel::DeskSend(const ShellView& v, const std::string& path, const nlohmann::json& command, DeskActKind kind) {
    const auto* ember = TournamentBridge(v);
    if (!ember) return;
    IdentityRequest r; r.op = IdentityOp::DeskAct; r.bridge = ember->id; r.target = path; r.command = DumpJson(command);
    message_.clear(); Queue(std::move(r), false, std::string(), AccountReads{}, kind);
}

const netplay::DeskSet* IdentityPanel::DeskSelected(const ShellView& v) const {
    if (v.identity.deskEvent != deskEvent_) return nullptr;
    const auto it = std::find_if(v.identity.deskSets.begin(), v.identity.deskSets.end(),
        [&](const netplay::DeskSet& s) { return s.id == deskSet_; });
    return it == v.identity.deskSets.end() ? nullptr : &*it;
}

void IdentityPanel::DeskPoll(const ShellView& v, const std::string& screen) {
    // An organizer's hub reads the desk of its event too.
    const bool hub = screen == HubScreenId && v.identity.hub.role == "organizer" && v.identity.hub.event == hubEvent_;
    if ((!DeskScreen(screen) && !hub) || now_ < deskReadAt_ || sent_ || !queue_.empty()) return;
    const auto* ember = TournamentBridge(v);
    // The site knows players by Discord and refuses every read without it (discord_required): none is sent until it is connected.
    if (!ember || SetupNext(v) == DiscordConnectScreen) return;
    deskReadAt_ = now_ + DeskReadSeconds;
    IdentityRequest read; read.op = IdentityOp::DeskRead; read.bridge = ember->id;
    // The tournaments (each one's state, settings and moves), and the sets
    // of the one open, with the games of the set open.
    // A set card open in place reads its set's games first, then the rest.
    const bool card = !deskOpen_.empty();
    IdentityRequest list = read;
    if (!card) Queue(IdentityRequest(list));
    const auto* shown = DeskShown(v);
    if ((screen == "desk-event" || screen == "tm-bracket" || hub) && shown) {
        read.target = shown->id;
        read.command = deskOpen_;
        Queue(std::move(read));
    }
    if (card) Queue(std::move(list));
}

void IdentityPanel::DeskRows(const ShellView& v, const std::string& screen, std::vector<MenuEntry>& rows, std::string& title) const {
    const auto& id = v.identity;
    const bool busy = sent_ != 0 || !queue_.empty();
    if (screen == "tournament-desk") { title = loc::T("tm.tab.organize"); OrganizeRows(v, rows, busy); return; }
    if (screen == "desk-draft") { DraftRows(v, rows, title, busy); return; }
    const auto* event = DeskShown(v);
    title = !event ? std::string(loc::T("desk.view.bracket")) : event->title;
    // A set card open in place, on the desk or the bracket: only its own rows, the rest drawn still.
    if (!deskOpen_.empty() && event && id.deskEvent == event->id)
        if (const auto* open = desk_board::FindSet(id.deskSets, deskOpen_)) { CardRows(v, *open, rows, busy); return; }
    if (screen == "tm-bracket") {
        if (SetupNext(v) == DiscordConnectScreen) { rows.push_back(NeedsDiscordRow()); return; }
        if (!event && deskFailed_) rows.push_back(Row("dk-retry", loc::T("desk.read_failed"), loc::T("desk.read_failed_detail")));
        else if (!event) rows.push_back(InfoRow("dk-no-bracket", loc::T("tm.bracket.none"), {}, loc::T("tm.bracket.none_detail")));
        SetRows(v, screen, rows);
        return;
    }
    if (screen == "desk-event") {
        // An organizer who plays: back to their own set, first.
        if (event && id.deskEvent == event->id)
            for (const auto& s : id.deskSets)
                if (s.state != "done" && OwnSet(v, s)) {
                    auto mine = Row("dk-myset", loc::T("desk.my_set"), Players(s) + "\n" + s.roundLabel);
                    mine.userText = true; mine.group = loc::T("desk.own_set");
                    rows.push_back(std::move(mine));
                    break;
                }
        // What needs the organizer, each need a row (the desk's Needs you), most urgent first.
        if (event && id.deskEvent == event->id)
            for (const auto& need : desk_board::Needs(id.deskBoard, id.deskSets)) {
                const auto* set = need.set.empty() ? nullptr : desk_board::FindSet(id.deskSets, need.set);
                auto row = Row(desk_board::NeedRowId(need), set ? Players(*set) : JoinedNames(need.names),
                    set ? set->roundLabel : std::string(loc::T("desk.open_browser_detail")));
                row.value = NeedWord(need.kind);
                row.userText = true; row.group = loc::T("desk.group.needs_you");
                rows.push_back(std::move(row));
            }
        // The sets, then the stream and the event's own rows: on the drawn desk they close its right column.
        SetRows(v, screen, rows);
        // The stream's held set, the one on it (the break Off) or on deck: started now. The set
        // on deck also starts after the break the organizer sets.
        const bool ours = event && id.deskEvent == event->id;
        if (ours && (!id.deskBoard.onDeck.set.empty() || desk_board::StartHeld(id.deskSets, id.deskBoard.streamSet))) {
            rows.push_back(Row("dk-go-now", loc::T("desk.stream.go_now"), loc::T("desk.stream.go_now_detail"), !busy));
            rows.back().group = loc::T("desk.pane.stream");
        }
        if (ours && !id.deskBoard.onDeck.set.empty()) {
            const auto seconds = id.deskBoard.onDeck.breakSeconds;
            rows.push_back(Value("dk-break", loc::T("desk.stream.break"),
                seconds ? loc::Tf("desk.stream.seconds", seconds) : std::string(loc::T("desk.stream.break_off")), loc::T("desk.stream.break_detail")));
            rows.back().group = loc::T("desk.pane.stream");
        }
        if (ours && !id.deskBoard.streamQueue.empty()) {
            rows.push_back(Row("dk-stream-next", loc::T("desk.stream.next"), loc::T("desk.stream.next_detail"), !busy));
            rows.back().group = loc::T("desk.pane.stream");
        }
        if (event) {
            const auto group = [&] { rows.back().group = loc::T("desk.group.event"); };
            rows.push_back(InfoRow("dk-e-status", loc::T("desk.event.state"), EventStatus(event->status), loc::T("desk.site.detail"))); group();
            rows.push_back(InfoRow("dk-e-signed", loc::T("desk.event.signed_up"), std::to_string(event->signedUp), loc::T("desk.event.signed_up_detail"))); group();
            for (const auto& [key, text] : Moves)
                if (Allows(*event, key)) { rows.push_back(ConfirmRow(std::string("dk-move:") + key, loc::T(text), loc::T("desk.move.detail"), !busy)); group(); }
            if (Allows(*event, "start")) { rows.push_back(ConfirmRow("dk-start", loc::T("desk.start"), loc::T("desk.start_detail"), !busy)); group(); }
            if (Settable(*event)) { rows.push_back(Row("dk-edit", loc::T("desk.event.edit"), loc::T("desk.event.edit_detail"))); group(); }
            if (!DeskShareLink().empty()) { rows.push_back(InfoRow("dk-share", loc::T("tm.share"), {}, loc::T("tm.share_detail"))); group(); }
        }
        // Left and Right step between the desk's columns, to the first card of the next.
        std::string first[3];
        for (const auto& e : rows) if (auto& f = first[DeskColumn(e, id.deskSets)]; f.empty() && !e.info) f = e.id;
        for (auto& e : rows) {
            const int column = DeskColumn(e, id.deskSets);
            for (int k = column - 1; k >= 0 && e.left.empty(); --k) e.left = first[k];
            for (int k = column + 1; k < 3 && e.right.empty(); ++k) e.right = first[k];
        }
        return;
    }
}

void IdentityPanel::SetActionRows(const ShellView& v, const netplay::DeskSet& set, std::vector<MenuEntry>& rows, bool busy) const {
    const auto& id = v.identity;
    const auto* s = &set;
    const bool own = OwnSet(v, *s);
    const auto decides = [&](std::string detail) { return own ? std::string(loc::T("desk.own_decide_detail")) : detail; };
    if (Played(*s)) {
        // Being played: watch it, put it on stream, hold its next game for the stream.
        const bool free = v.session.room == netplay::RoomState::Idle && !v.tournament.MatchRoomActive();
        if (!own) rows.push_back(Row("dk-watch", loc::T("desk.watch"), loc::T("desk.watch_detail"), !busy && free));
        if (id.deskBoard.streamSet != s->id) rows.push_back(Row("dk-stream-this", loc::T("desk.stream_this"), loc::T("desk.stream_this_detail"), !busy));
        rows.push_back(ConfirmRow("dk-hold-start", loc::T(s->startHeld ? "desk.release_start" : "desk.hold_start"),
            loc::T(s->startHeld ? "desk.release_start_detail" : "desk.hold_start_detail"), !busy));
    } else {
        rows.push_back(Row("dk-call", loc::T("desk.call"), loc::T("desk.call_detail"), !busy && !s->held));
        rows.push_back(ConfirmRow("dk-hold", loc::T(s->held ? "desk.release" : "desk.hold"),
            loc::T(s->held ? "desk.release_detail" : "desk.hold_detail"), !busy));
    }
    // A set with an Ember match: each game the organizer can decide or void,
    // and a game they add when one was played outside Ember's count.
    if (s->matchId.empty() || s->revision.empty()) return;
    int number = 0;
    for (const auto& game : s->games) {
        ++number;
        if (game.state == "review") {
            for (int slot = 0; slot < 2; ++slot)
                rows.push_back(ConfirmRow("dk-win:" + std::to_string(slot) + ":" + game.attempt,
                    loc::Tf("desk.decide", number, Name(s->players[slot])), decides(loc::T("desk.decide_detail")), !busy));
            rows.push_back(ConfirmRow("dk-draw:" + game.attempt, loc::Tf("desk.decide_draw", number), decides(loc::T("desk.decide_draw_detail")), !busy));
        } else if (game.state == "accepted") {
            rows.push_back(ConfirmRow("dk-void:" + game.attempt, loc::Tf("desk.void", number), decides(loc::T("desk.void_detail")), !busy));
        }
    }
    if (s->state != "done")
        for (int slot = 0; slot < 2; ++slot)
            rows.push_back(ConfirmRow("dk-add:" + std::to_string(slot), loc::Tf("desk.add", Name(s->players[slot])), decides(loc::T("desk.add_detail")), !busy));
}

// A tournament's setup: its title first, which makes it; then its date,
// sets and check-in, each saved on the site as it is changed; then its
// Discord channel, set on the site's page.
void IdentityPanel::DraftRows(const ShellView& v, std::vector<MenuEntry>& rows, std::string& title, bool busy) const {
    const auto& id = v.identity;
    title = loc::T("desk.draft.new");
    const auto* e = FindEvent(id, deskEvent_);
    if (!e) {
        rows.push_back(TextRow("dk-d-title", loc::T("desk.draft.title"), {}, 60, !busy && deskEvent_.empty()));
        rows.push_back(InfoRow("dk-d-first", loc::T(deskEvent_.empty() ? "desk.draft.title_first" : "desk.loading"), {}, loc::T("desk.draft.saved")));
        return;
    }
    title = e->title;
    const bool can = !busy && Settable(*e);
    auto name = TextRow("dk-d-title", loc::T("desk.draft.title"), e->title, 60, can);
    name.userText = true; rows.push_back(std::move(name));
    // Four steps, each a group of Left / Right choices: when, the format, the players, and publishing it.
    const auto in = [&](const char* group, MenuEntry row) { row.group = loc::T(group); rows.push_back(std::move(row)); };
    const auto day = e->startsAt ? LocalTime(e->startsAt, "%Y-%m-%d") : std::string();
    in("tm.draft.when", Value("dk-d-day", loc::T("desk.draft.date"), day, loc::T("desk.draft.date_detail"), can));
    if (!day.empty()) in("tm.draft.when", Value("dk-d-time", loc::T("desk.draft.time"), LocalTime(e->startsAt, "%H:%M"), loc::T("desk.draft.time_detail"), can));
    auto format = Value("dk-d-format", loc::T("tm.draft.format"), FormatText(e->doubleElimination),
        loc::T(e->doubleElimination ? "tm.format.double_detail" : "tm.format.single_detail"), can);
    format.segments = {{"single", FormatText(false)}, {"double", FormatText(true)}};
    in("tm.draft.format", std::move(format));
    in("tm.draft.format", Value("dk-d-ft", loc::T("desk.draft.first_to"), loc::Tf("desk.draft.ft", e->gamesToWin), loc::T("desk.draft.first_to_detail"), can));
    in("tm.draft.players", Value("dk-d-cap", loc::T("tm.draft.cap"), CapText(e->cap), loc::T("tm.draft.cap_detail"), can));
    in("tm.draft.players", Toggle("dk-d-checkin", loc::T("desk.field.check_in"), e->checkIn, {}, can));
    in("tm.draft.publish", InfoRow("dk-d-discord", loc::T("desk.draft.discord"), loc::T(e->webhook ? "desk.draft.discord_set" : "desk.draft.discord_unset"),
        loc::T("desk.draft.discord_detail")));
    // Publishing is the site's first move from here: planned, then sign-ups.
    for (const char* move : {"plan", "open_sign_ups"})
        if (Allows(*e, move)) {
            const auto* words = std::find_if(std::begin(Moves), std::end(Moves), [&](const auto& m) { return std::string(m.first) == move; });
            in("tm.draft.publish", ConfirmRow(std::string("dk-move:") + move, loc::T(words->second), loc::T("desk.move.detail"), !busy));
        }
    in("tm.draft.publish", Row("dk-d-open", loc::T("desk.draft.open_event"), loc::T("desk.draft.open_event_detail")));
    if (e->status == "draft") in("tm.draft.publish", ConfirmRow("dk-d-delete", loc::T("desk.stop.draft"), {}, !busy));
}

bool IdentityPanel::DeskActivate(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    if (CardActivate(a, v, nav)) return true;
    if (a.id.compare(0, 9, "dk-event:") == 0) {
        deskEvent_ = a.id.substr(9); deskReadAt_ = 0;
        const auto* e = FindEvent(v.identity, deskEvent_);
        nav.Push(e && e->status == "draft" ? "desk-draft" : "desk-event"); return true;
    }
    // Try the service and its bracket site again.
    if (a.id == "dk-retry") {
        deskFailed_ = false; deskReadAt_ = 0;
        IdentityRequest list; list.op = IdentityOp::BridgeList; Queue(std::move(list));
        return true;
    }
    if (a.id == "dk-new") { deskEvent_.clear(); nav.Push("desk-draft"); return true; }
    // My set: its room when the organizer is in it, else My matches on it, where Play starts it.
    if (a.id == "dk-myset") {
        const auto& sets = v.identity.deskSets;
        const auto own = std::find_if(sets.begin(), sets.end(), [&](const netplay::DeskSet& s) { return s.state != "done" && OwnSet(v, s); });
        if (own == sets.end()) return true;
        if (v.session.room != netplay::RoomState::Idle && v.room.tournament.matchId == own->matchId) { nav.Home(); nav.Push("room"); return true; }
        nav.Push("online"); nav.Push("tournament-matches"); nav.Prefer("tm-play:" + own->matchId);
        return true;
    }
    // The one-press setup makes the ID when nothing must be typed, and trusts
    // Ember's own service; a passphrase, a lock or a recovery is the Ember ID screen's.
    if (a.id == "tm-id" || a.id == "tm-service") {
        const auto& id = v.identity;
        if (id.state == "ready" || (id.state == "disabled" && !id.passphraseRequired)) SetUpPublicRooms(v);
        else nav.Push("identity");
        return true;
    }
    if (a.id == "tm-setup") { nav.Replace(a.id); return true; }
    if (a.id == "dk-edit") { nav.Push("desk-draft"); return true; }
    if (a.id == "dk-d-open") {
        // Back to the tournament when its setup was opened from there.
        if (nav.Parent() == "desk-event") nav.Return(); else nav.Replace("desk-event");
        deskReadAt_ = 0; return true;
    }
    const auto* ember = TournamentBridge(v);
    if (a.id == "dk-d-delete" && ember) {
        IdentityRequest stop; stop.op = IdentityOp::DeskStop; stop.bridge = ember->id; stop.target = deskEvent_;
        message_.clear(); Queue(std::move(stop));
        while (nav.Screen() != "tournament-desk" && nav.Screen() != nav.Root()) nav.Replace({});
        return true;
    }
    const std::string event = std::string(TournamentsPath) + "/" + deskEvent_;
    if (a.id == "dk-start") { DeskSend(v, event + "/state", {{"action", "start"}}); return true; }
    if (a.id.compare(0, 8, "dk-move:") == 0) { DeskSend(v, event + "/state", {{"action", a.id.substr(8)}}); return true; }
    // A need about a set opens the set, to decide, call or hold it; one about entrants, the bracket site.
    if (a.id.compare(0, 8, "dk-need:") == 0) {
        const auto set = NeedSet(a.id);
        if (set.empty()) return DeskActivate({MenuAction::Activate, "dk-open"}, v, nav);
        if (const auto* shown = DeskShown(v)) deskEvent_ = shown->id;
        deskSet_ = set; deskReadAt_ = 0;
        OpenCard(set, a.id, nav);
        return true;
    }
    // Go now: the site lets go of the stream's held set (table 1), the one on it first, else the
    // one on deck. Select on the break steps it, as Right does.
    if (a.id == "dk-go-now") {
        DeskSend(v, event + "/streams/0/go", nlohmann::json::object());
        deskReadAt_ = 0; return true;
    }
    if (a.id == "dk-break") return DeskAccept({MenuAction::Adjust, "dk-break", {}, 1}, v);
    // The next set in the stream's queue goes on stream.
    if (a.id == "dk-stream-next") {
        const auto& queue = v.identity.deskBoard.streamQueue;
        if (queue.empty()) return true;
        DeskSend(v, event + "/stream", {{"set", queue.front()}, {"queue", std::vector<std::string>(queue.begin() + 1, queue.end())}});
        deskReadAt_ = 0; return true;
    }
    if (a.id.compare(0, 7, "dk-set:") == 0) {
        if (const auto* shown = DeskShown(v)) deskEvent_ = shown->id;
        deskSet_ = a.id.substr(7); deskReadAt_ = 0;
        // A set waiting for its players is called from the run page, in the hub too; any other opens.
        if (const auto* s = DeskSelected(v); s && Callable(*s) && (nav.Screen() == "desk-event" || nav.Screen() == HubScreenId)) return DeskActivate({MenuAction::Activate, "dk-call"}, v, nav);
        OpenCard(deskSet_, a.id, nav);
        return true;
    }
    if (a.id == "dk-open" && ember) {
        IdentityRequest open; open.op = IdentityOp::DeskOpen; open.bridge = ember->id;
        message_.clear(); Queue(std::move(open));
        return true;
    }
    const auto* s = DeskSelected(v);
    if (!ember || !s) return a.id.compare(0, 3, "dk-") == 0;
    const std::string set = event + "/sets/" + s->id;
    if (a.id == "dk-call") { DeskSend(v, set + "/call", nlohmann::json::object()); return true; }
    if (a.id == "dk-hold") { DeskSend(v, set + "/hold", {{"held", !s->held}}); return true; }
    // The site holds a set under way on the bridge, game by game.
    if (a.id == "dk-hold-start") { DeskSend(v, set + "/hold", {{"held", !s->startHeld}}); return true; }
    if (a.id == "dk-stream-this") {
        // This set goes on stream; the rest of the stream queue stays in order.
        std::vector<std::string> queue;
        for (const auto& next : v.identity.deskBoard.streamQueue) if (next != s->id) queue.push_back(next);
        DeskSend(v, event + "/stream", {{"set", s->id}, {"queue", queue}});
        return true;
    }
    if (a.id == "dk-watch") {
        // The site lets this organizer's Ember ID into the match's room; the
        // watch itself starts when it says so.
        if (v.session.room != netplay::RoomState::Idle || v.tournament.MatchRoomActive()) return true;
        deskWatch_ = s->matchId; deskWatchBridge_ = ember->id;
        DeskSend(v, set + "/watch", nlohmann::json::object(), DeskActKind::Watch);
        return true;
    }
    if (a.id.compare(0, 7, "dk-win:") != 0 && a.id.compare(0, 8, "dk-void:") != 0 && a.id.compare(0, 7, "dk-add:") != 0 &&
        a.id.compare(0, 8, "dk-draw:") != 0)
        return false;
    nlohmann::json command = {{"reason", "Decided at the tournament desk"}, {"expected_revision", s->revision}};
    if (a.id.compare(0, 8, "dk-void:") == 0) {
        command["kind"] = "void_game"; command["attempt_id"] = a.id.substr(8);
    } else if (a.id.compare(0, 8, "dk-draw:") == 0) {
        command["kind"] = "game_result"; command["draw"] = true; command["attempt_id"] = a.id.substr(8);
    } else {
        command["kind"] = "game_result"; command["winner_slot"] = a.id[7] - '0';
        if (a.id.compare(0, 7, "dk-win:") == 0) command["attempt_id"] = a.id.substr(9);
    }
    DeskSend(v, set + "/adjudications", command);
    return true;
}

bool IdentityPanel::DeskAccept(const MenuAction& a, const ShellView& v) {
    if (a.kind == MenuAction::TextAccepted && a.id == "dk-invite") {
        const auto* ember = TournamentBridge(v);
        if (!ember || a.text.empty()) return true;
        IdentityRequest redeem; redeem.op = IdentityOp::DeskRedeem; redeem.bridge = ember->id; redeem.command = a.text;
        message_.clear(); Queue(std::move(redeem));
        return true;
    }
    if (a.kind == MenuAction::TextAccepted && a.id == "dk-d-title") {
        if (a.text.empty()) return true;
        // The first title makes the tournament; its answer is its ID.
        DeskSend(v, deskEvent_.empty() ? std::string(TournamentsPath) : std::string(TournamentsPath) + "/" + deskEvent_, {{"title", a.text}});
        return true;
    }
    if (a.kind != MenuAction::Adjust) return false;
    if (FixAdjust(a)) return true;
    // The break between stream sets: Off (wait for Go), 30 s, 1 min or 2 min, in turn.
    if (a.id == "dk-break") {
        constexpr unsigned breaks[] = {0, 30, 60, 120};
        const auto now = v.identity.deskBoard.onDeck.breakSeconds;
        int at = 0;
        while (at < 3 && breaks[at + 1] <= now) ++at;
        at = (std::max)(0, (std::min)(3, at + (a.delta > 0 ? 1 : -1)));
        DeskSend(v, std::string(TournamentsPath) + "/" + deskEvent_ + "/stream", {{"break_secs", breaks[at]}});
        deskReadAt_ = 0;
        return true;
    }
    if (a.id.compare(0, 5, "dk-d-") == 0) {
        const auto* e = FindEvent(v.identity, deskEvent_);
        if (!e) return true;
        const auto change = [&](const nlohmann::json& command) { DeskSend(v, std::string(TournamentsPath) + "/" + deskEvent_, command); };
        const int step = a.delta > 0 ? 1 : -1;
        if (a.id == "dk-d-day") change({{"starts_at", DaysLater(e->startsAt, step)}});
        else if (a.id == "dk-d-time") change({{"starts_at", e->startsAt + step * 900}});
        else if (a.id == "dk-d-checkin") change({{"check_in", !e->checkIn}});
        else if (a.id == "dk-d-ft") {
            const auto at = std::find(std::begin(FirstTo), std::end(FirstTo), e->gamesToWin);
            const auto index = at == std::end(FirstTo) ? 1 : static_cast<int>(at - std::begin(FirstTo));
            const int count = static_cast<int>(std::size(FirstTo));
            change({{"games_to_win", FirstTo[(index + step + count) % count]}});
        }
        else if (a.id == "dk-d-format") change({{"format", a.delta > 0 ? "double" : "single"}});
        else if (a.id == "dk-d-cap") {
            int cap = static_cast<int>(e->cap);
            Step(cap, std::vector<int>(std::begin(Caps), std::end(Caps)), step);
            change({{"cap", cap ? nlohmann::json(cap) : nlohmann::json()}});
        }
        return true;
    }
    return false;
}

void IdentityPanel::DeskShortcut(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    const std::string screen = nav.Screen(), focus = nav.Focus();
    if (screen == HubScreenId && HubShortcut(a, v, nav)) return;
    // X on Setup: the first step still to do.
    if (screen == "tm-setup" && a.delta == MenuInput::Fighter) {
        if (const auto next = SetupNext(v); !next.empty()) Activate({MenuAction::Activate, next}, v, nav);
        return;
    }
    // X on the bracket: the next tournament's.
    if (screen == "tm-bracket" && a.delta == MenuInput::Fighter) {
        const auto& events = v.identity.deskEvents;
        if (const auto* shown = DeskShown(v); shown && events.size() > 1) {
            deskEvent_ = events[(static_cast<std::size_t>(shown - events.data()) + 1) % events.size()].id;
            deskReadAt_ = 0;
        }
        return;
    }
    const std::string target = focus.compare(0, 7, "dk-set:") == 0 ? focus.substr(7) : NeedSet(focus);
    if ((screen != "desk-event" && screen != "tm-bracket" && screen != HubScreenId) || target.empty()) return;
    if (const auto* shown = DeskShown(v)) deskEvent_ = shown->id;
    deskSet_ = target;
    // Y opens the set, to decide its games; X on the run page holds it or lets it go.
    if (a.delta == MenuInput::Options) {
        deskReadAt_ = 0;
        OpenCard(target, focus, nav);
    }
    else if (screen == "desk-event" || screen == HubScreenId) DeskActivate({MenuAction::Activate, "dk-hold"}, v, nav);
}
} }
