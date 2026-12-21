// The tournament set screen's rows (TournamentSetView.hxx), in the order the
// pad walks them: Ready (or Cancel ready), Change fighter, Set options and
// Leave room in Your set, then the chat's message box and the people in the
// set. They are the board's own rows by id, so RoomAction does what the board
// does with each, and LB and RB step between Your set and the chat. Also the
// view the screen draws this frame, and the history the shell keeps of the set.
#include "ApplicationShell.hxx"
#include "LatencyMark.hxx"
#include "MenuRows.hxx"
#include "RoomControls.hxx"
#include "RoomFeedback.hxx"
#include "RoomPanelBoard.hxx"
#include "../common/Localization.hxx"
#include <algorithm>

namespace sf4e { namespace ui {
using namespace room_controls;
namespace {
// The bound opponent of this PC's slot in the room, or null.
const room::Member* BoundOpponent(const room::Snapshot& room) {
    const auto* local = room::FindMember(room, room.localMember);
    const int slot = local ? room.tournament.SlotOf(local->connection.user) : -1;
    if (slot < 0) return nullptr;
    const auto& endpoint = room.tournament.fighters[static_cast<std::size_t>(1 - slot)].endpoint;
    const auto found = std::find_if(room.members.begin(), room.members.end(), [&](const room::Member& m) { return m.connection.user == endpoint; });
    return found == room.members.end() ? nullptr : &*found;
}
// How this PC reaches the opponent now: the connection check's figure on the
// match's own path when it has one, else the room's measure.
tournament_set::PingNow PingNowOf(const ShellView& v, const room::Member* opponent) {
    using tournament_set::Route;
    if (!opponent) return {Route::Gone};
    const auto decision = DecidePing(session::CurrentLatency(v.memberLatency, *opponent),
        session::LastPingOf(v.memberLatency, v.knownPings, *opponent), CheckedPingOf(v, opponent->id));
    using Kind = PingDecision::Kind;
    switch (decision.kind) {
    case Kind::Direct: case Kind::CheckedDirect: return {Route::Direct, decision.ms};
    case Kind::Relay: case Kind::CheckedRelay: return {Route::Relayed, decision.ms};
    case Kind::Pending: return {Route::Measuring};
    default: return {};
    }
}
}

tournament_set::SetView ApplicationShell::TournamentSetOf(const ShellView& v) const {
    tournament_set::SetInputs in;
    in.room = &v.room;
    in.phase = v.tournament.phase;
    in.waitingForPermit = v.tournament.waitingForPermit;
    in.heldForStream = v.tournament.heldForStream;
    in.streamSeat = identity_.HeldSeat(v);
    in.history = &setHistory_;
    // The bridge's own word on the match, as fresh as the last list.
    const auto& items = v.tournament.list.items;
    const auto match = std::find_if(items.begin(), items.end(), [&](const netplay::tournament::Assignment& a) { return a.matchId == v.room.tournament.matchId; });
    if (v.room.tournament.Active() && match != items.end()) in.assignmentState = match->state;
    return tournament_set::DescribeSet(in);
}

void ApplicationShell::ObserveTournamentSet(const ShellView& v) {
    setHistory_.Observe(v.room, PingNowOf(v, BoundOpponent(v.room)));
}

void ApplicationShell::TournamentSetRows(std::vector<MenuEntry>& rows, const ShellView& v) {
    const auto set = TournamentSetOf(v);
    const auto& s = v.room;
    auto& nav = menu_.navigation;
    // Your set: the one Ember button first, then the fighter and the rest.
    if (set.readyOffered && set.localSlot >= 0) {
        const auto ready = ReadyButtonOf(DescribeReady(v, s.tables[room::TournamentTable], set.localSlot));
        rows.push_back(Row("ready", ready.label, ready.detail, ready.enabled));
    }
    if (set.fighterOpen) {
        const bool canChange = RoomActionsAvailable(v) && v.canEditSelection && !s.localTerminalPending;
        rows.push_back(Row("selection", loc::T("tournament.set.change_fighter"),
            canChange ? std::string(loc::T("room.change_fighter.detail")) + "\n" + v.selectionSummary : SelectionBlocker(v), canChange));
        rows.back().value = v.fighterName;
    }
    // Set options: the table's options (input delay, the rules) and the
    // controllers, which a fighter may want between games.
    if (s.roomEpoch) {
        MenuEntry more = Row("room-more", loc::T("tournament.set.options"), loc::T("tournament.set.options_detail"));
        more.popout = true;
        const auto options = TableOptionsButton(v, room::TournamentTable);
        more.choices.push_back({"options", options.label, options.detail, options.enabled});
        more.choices.push_back({"room-controls", loc::T("player.controllers"), loc::T("room.controls_detail")});
        // An organizer who also plays: the desk of the event they run, and Back returns here (gap 15).
        if (identity_.OrganizedLive(v)) more.choices.push_back({"tm-desk", loc::T("desk.open"), loc::T("desk.open_detail")});
        rows.push_back(std::move(more));
    }
    rows.push_back(ConfirmRow("leave", loc::T(v.session.room == netplay::RoomState::Closing ? "room.leaving" : "room.leave"),
        LeaveRoomDetail(v), v.session.room != netplay::RoomState::Closing));
    // The side column: the chat's message box, then everyone in the set.
    if (s.roomEpoch) {
        // No message row: Chat itself takes what is typed here.
        ChatPanelRows(rows, transcript_.Unread(muted_), true, v.CanEditRoomSettings(), nullptr, false);
        rows.erase(std::remove_if(rows.begin(), rows.end(), [](const MenuEntry& e) { return e.id == "room-hide-chat"; }), rows.end());
        MembersPanelRows(rows, s, true, v.CanEditRoomSettings());
        rows.erase(std::remove_if(rows.begin(), rows.end(), [](const MenuEntry& e) { return e.id == "room-hide-members"; }), rows.end());
    }
    SettleRoomBoard(v, rows, nav);
}

} }
