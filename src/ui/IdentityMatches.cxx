// The tournament matches screen: the matches a service assigned, which the
// player plays from here, the match a link named, and the reads that keep the
// list fresh (every half minute on any screen but those choosing the service,
// and every few seconds after a match ended for a lost connection, when the
// bridge may set it up again), and the notice of a match ready to play.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "TournamentMatchesView.hxx"
#include "../common/Localization.hxx"
#include "../common/TournamentLink.hxx"
#include <imgui.h>
#include <algorithm>

namespace sf4e { namespace ui {
using netplay::IdentityOp;
using netplay::IdentityRequest;
namespace {
// The assigned matches are read this often, so a set the organizer calls is
// told within it wherever the player is (gap 18: a minute, and never on the
// tournament screens, left an organizer on the desk untold).
constexpr double AssignmentsSeconds = 30;
// After a match ended for a lost connection, the bridge may set up a new one:
// the matches are read this often, from any screen, for this long.
constexpr double RestartPollSeconds = 5, RestartWatchSeconds = 180;
// How long after a fresh link its match may still play by itself.
constexpr double LinkPlaySeconds = 120;

bool Playing(const netplay::tournament::Status& t) { return netplay::tournament::PlayUnderWay(t.phase); }
using tournament_matches::Flow;
using tournament_matches::Opponent;
// The started match's card: what is happening, in its own words.
std::string FlowTitle(Flow flow) {
    switch (flow) {
    case Flow::Asking: return loc::T("tournament.flow.asking");
    case Flow::WaitingForRoom: return loc::T("tournament.flow.waiting");
    case Flow::Opening:
    case Flow::Hosting: return loc::T("tournament.flow.opening");
    case Flow::Joining: return loc::T("tournament.flow.joining");
    case Flow::Replacing: return loc::T("tournament.flow.replacing");
    case Flow::InRoom: return loc::T("tournament.flow.in_room");
    case Flow::Failed: return loc::T("tournament.flow.failed");
    default: return loc::T("tournament.current");
    }
}
std::string FlowDetail(Flow flow, const std::string& opponent) {
    switch (flow) {
    case Flow::Asking: return loc::T("tournament.flow.asking_detail");
    case Flow::WaitingForRoom: return loc::Tf("tournament.flow.waiting_detail", opponent);
    case Flow::Opening: return loc::Tf("tournament.flow.opening_detail", opponent);
    case Flow::Hosting: return loc::Tf("tournament.flow.hosting_detail", opponent);
    case Flow::Joining: return loc::Tf("tournament.flow.joining_detail", opponent);
    case Flow::Replacing: return loc::Tf("tournament.flow.replacing_detail", opponent);
    case Flow::InRoom: return loc::T("tournament.flow.in_room_detail");
    default: return loc::T("tournament.current_detail");
    }
}
// What Cancel leaves: nothing before the room, the room once on the way to it.
std::string CancelDetail(Flow flow) {
    switch (flow) {
    case Flow::Asking: return loc::T("tournament.cancel.asking_detail");
    case Flow::WaitingForRoom: return loc::T("tournament.cancel.waiting_detail");
    case Flow::Opening:
    case Flow::Hosting:
    case Flow::Joining:
    case Flow::Replacing: return loc::T("tournament.cancel.opening_detail");
    default: return loc::T("tournament.cancel.failed_detail");
    }
}
std::string OpponentState(Opponent opponent, const std::string& name) {
    switch (opponent) {
    case Opponent::Waiting: return loc::Tf("tournament.opp.waiting", name);
    case Opponent::NotYet: return loc::Tf("tournament.opp.not_yet", name);
    case Opponent::Here: return loc::Tf("tournament.opp.here", name);
    case Opponent::Playing: return loc::T("tournament.opp.playing");
    default: return {};
    }
}
std::string PlayState(const netplay::tournament::Status& t) {
    using netplay::tournament::Phase;
    switch (t.phase) {
    case Phase::Claiming: return loc::T("tournament.state.claiming");
    case Phase::Opening: return loc::T("tournament.state.opening");
    case Phase::InRoom:
        return t.waitingForPermit ? loc::T("tournament.state.waiting_permit") :
            t.waitingForOpponent ? loc::T("tournament.state.waiting_opponent") : loc::T("tournament.state.in_room");
    case Phase::Finished:
        return loc::T(t.reason == netplay::tournament::ConnectionLostReason ? "tournament.state.connection_lost" : "tournament.state.finished");
    case Phase::Failed: return loc::T("tournament.state.failed");
    default: return {};
    }
}
// What the Current match row says under its state: why it stopped, what a lost
// connection leaves to the tournament, or how its games are played.
std::string PlayDetail(const netplay::tournament::Status& t) {
    using netplay::tournament::Phase;
    if (t.phase == Phase::Failed) return IdentityPanel::TournamentFailure(t.reason);
    if (t.phase == Phase::Finished && t.reason == netplay::tournament::ConnectionLostReason) return loc::T("tournament.connection_lost_notice");
    return loc::T("tournament.current_detail");
}
// What a match row says under its opponent: expired, by the bridge's word or by
// this PC's clock while it waits for its players; over; entered by its organizer;
// in review; set up or under way, which keeps the bridge's state and has no Play
// until it waits again; or how it is played, once the player is `free`.
std::string RowDetail(const netplay::tournament::Assignment& match, std::uint64_t unixNow, bool free) {
    if (match.ExpiredBy(unixNow)) return loc::T("tournament.expired_detail");
    if (match.Finished()) return loc::T("tournament.finished_detail");
    if (!match.PlayedInEmber()) return loc::T("tournament.organizer_detail");
    if (match.InReview()) return loc::T("tournament.review_detail");
    if (!match.Playable(unixNow)) return loc::T("tournament.busy_detail");
    return loc::T(free ? "tournament.play_detail" : "tournament.leave_room_detail");
}
}

void IdentityPanel::OpenMatch(const std::string& bridge, const std::string& match, bool playNow, std::uint64_t linkSequence) {
    matchesBridge_ = bridge;
    wantAssignments_ = true;
    opened_ = OpenedMatch{bridge, "tm-play:" + match, std::nullopt, match};
    if (playNow) linkedPlay_ = LinkedPlay{match, now_ + LinkPlaySeconds, linkSequence};
    else linkedPlay_.reset();
    watchBridge_.clear(); watchMatch_.clear();
    // The fresh service list says whether the player trusts this one.
    IdentityRequest list; list.op = IdentityOp::BridgeList; Queue(std::move(list));
}

IdentityPanel::RoomForPlay IdentityPanel::RoomForPlayOf(const ShellView& v) {
    using netplay::tournament::Phase;
    const auto& t = v.tournament;
    if (t.MatchRoomActive()) return RoomForPlay::LeaveFirst;
    if (v.session.room == netplay::RoomState::Idle) return RoomForPlay::Free;
    const bool endedMatchRoom = (t.phase == Phase::Finished || t.phase == Phase::Failed) && !t.matchId.empty() &&
        v.room.tournament.matchId == t.matchId;
    return v.session.room == netplay::RoomState::Closing || endedMatchRoom ? RoomForPlay::LeftByItself : RoomForPlay::LeaveFirst;
}

bool IdentityPanel::LinkMayPlay(const ShellView& v) {
    return RoomForPlayOf(v) == RoomForPlay::Free && v.session.match == netplay::MatchState::None;
}

int IdentityPanel::ReadyMatches(const ShellView& v) const {
    const auto& id = v.identity;
    if (!id.known || id.state != "ready" || (servicesKnown_ && !FirstService(v))) return 0;
    const auto& list = v.tournament.list;
    if (list.bridge != matchesBridge_) return 0;
    return static_cast<int>(std::count_if(list.items.begin(), list.items.end(),
        [&](const netplay::tournament::Assignment& match) { return match.Playable(v.unixNow); }));
}

bool IdentityPanel::PublishReady(const ShellView& v, const std::string& screen, Notifications& notices, double now) {
    const auto& t = v.tournament;
    const auto& list = t.list;
    // While a match is played its room is not one to leave: only what was
    // told already stays listed (less the match played), and a match ready
    // meanwhile is told once that one ends.
    const bool playing = Playing(t);
    const bool fresh = !playing && announced_.Take(list, v.unixNow);
    const auto listed = notices.Listed();
    const auto told = [&](const std::string& key) {
        return std::any_of(listed.begin(), listed.end(), [&](const Notifications::Item* item) { return item->Sourced() && item->key == key; });
    };
    // Only an answered list says what waits: while one loads or failed, the notices stay as they were.
    if (list.loading || !list.error.empty()) return false;
    std::vector<Notifications::Item> items;
    // In a room the player must leave first, the card says that step.
    const bool leaveFirst = RoomForPlayOf(v) == RoomForPlay::LeaveFirst;
    if (v.identity.state == "ready") {
        for (const auto i : tournament_matches::ReadyToTell(list.items, v.unixNow, Playing(t) ? t.matchId : std::string())) {
            const auto& match = list.items[i];
            Notifications::Item item;
            item.key = std::string(MatchNoticeSource) + ":" + list.bridge + ":" + match.matchId;
            if (playing && !told(item.key)) continue;
            // Which match, against whom, in which event and whose: the player need not look it up.
            item.text = std::string(loc::T(leaveFirst ? "tournament.assigned_in_room" : "tournament.assigned_notice")) + "\n" +
                tournament_matches::VersusLine(match);
            if (const std::string event = tournament_matches::EventLine(match); !event.empty()) item.text += "\n" + event;
            item.tone = Tone::Success;
            item.kind = ToastKind::Match;
            item.actions = {{loc::T("tournament.play"), "tournament-matches", "tm-play:" + match.matchId}, {loc::T("updates.launch_later")}};
            items.push_back(std::move(item));
        }
    }
    // A player waiting for the match set up again is told on the matches screen too.
    const bool quiet = !fresh || playing || (screen == "tournament-matches" && now_ >= restartWatchUntil_);
    const bool carded = !quiet && !items.empty();
    notices.Publish(MatchNoticeSource, std::move(items), now, quiet);
    return carded;
}

void IdentityPanel::PlayNotice(const ShellView& v, const std::string& key, MenuNavigation& nav) {
    // "tournament:<service>:<match>"; neither ID holds a colon.
    const std::string prefix = std::string(MatchNoticeSource) + ":";
    if (key.compare(0, prefix.size(), prefix) != 0) return;
    const std::string rest = key.substr(prefix.size());
    const auto colon = rest.find(':');
    if (colon == std::string::npos) return;
    OpenMatch(rest.substr(0, colon), rest.substr(colon + 1), LinkMayPlay(v));
    // Tournament matches sits under Online play, so Back goes there.
    if (nav.Screen() != "tournament-matches") { nav.Push("online"); nav.Push("tournament-matches"); }
}

std::string IdentityPanel::ReadyStatus(const ShellView& v) const {
    const auto& t = v.tournament;
    if (v.identity.state != "ready" || t.list.loading) return {};
    const auto ready = tournament_matches::ReadyToTell(t.list.items, v.unixNow, Playing(t) ? t.matchId : std::string());
    return ready.empty() ? std::string() : loc::Tf("tournament.ready_status", tournament_matches::VersusLine(t.list.items[ready.front()]));
}

std::string IdentityPanel::TakeFocus(const std::vector<MenuEntry>& rows) {
    if (!opened_ || std::none_of(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == opened_->row; })) return {};
    const std::string row = opened_->row;
    opened_.reset();
    return row;
}

void IdentityPanel::CheckOpenedMatch(const netplay::tournament::AssignmentList& list) {
    if (!opened_ || !opened_->finishedBefore || list.finished == *opened_->finishedBefore || list.bridge != opened_->bridge) return;
    const bool listed = std::any_of(list.items.begin(), list.items.end(),
        [&](const netplay::tournament::Assignment& item) { return "tm-play:" + item.matchId == opened_->row; });
    if (listed) return;
    // A failed refresh was said already. A match that is not the player's is theirs
    // to watch (the Watch row is offered), so for an organizer or a caster saying
    // so is not an error.
    if (!list.error.empty()) { opened_.reset(); return; }
    Say(loc::T("tournament.failure.not_yours"), Tone::Neutral, 12);
    watchBridge_ = opened_->bridge; watchMatch_ = opened_->match;
    opened_->row = "tm-watch:" + opened_->match;
}

bool IdentityPanel::CanPlay(const ShellView& v, const std::string& id) const {
    const auto& t = v.tournament;
    if (t.list.bridge != matchesBridge_ || RoomForPlayOf(v) != RoomForPlay::Free) return false;
    return std::any_of(t.list.items.begin(), t.list.items.end(),
        [&](const netplay::tournament::Assignment& match) { return match.matchId == id && match.Playable(v.unixNow); });
}

void IdentityPanel::SendTournament(const ShellView& v, const std::string& screen, const Submit& submit) {
    using netplay::tournament::Command;
    using netplay::tournament::Phase;
    const auto& t = v.tournament;
    if (loadingAssignments_ && !t.list.loading && t.list.error.empty()) ReadIfFirstUse(v, t.list.bridge);
    loadingAssignments_ = t.list.loading;
    CheckOpenedMatch(t.list);
    // A refresh's failure is said once; the runtime clears it when the next one is sent.
    if (t.list.error != assignmentsError_) {
        assignmentsError_ = t.list.error;
        if (!assignmentsError_.empty() && screen == "tournament-matches") Say(TournamentFailure(assignmentsError_), Tone::Error);
    }
    // A match that ended has a new score to show.
    if (t.phase != phase_) {
        if (t.phase == Phase::Finished || t.phase == Phase::Failed) wantAssignments_ = true;
        // One that ended for a lost connection may be set up again as a new
        // match on its service, which is watched for it from now on, until
        // the player plays a match again.
        if (t.phase == Phase::Finished && t.reason == netplay::tournament::ConnectionLostReason) {
            restartWatchUntil_ = now_ + RestartWatchSeconds; assignmentsAt_ = now_;
            if (FindBridge(v, t.bridgeId)) matchesBridge_ = t.bridgeId;
        } else if (Playing(t)) restartWatchUntil_ = 0;
        phase_ = t.phase;
    }
    const bool watching = now_ < restartWatchUntil_;
    // A fresh link's match plays by itself once the list shows it playable,
    // with the checks Play has, while the player looks at the matches screen.
    if (linkedPlay_ && (linkedPlay_->linkSequence ? !t.link.direct || t.link.sequence != linkedPlay_->linkSequence : now_ > linkedPlay_->until))
        linkedPlay_.reset();
    if (!play_ && linkedPlay_ && screen == "tournament-matches" && v.identity.state == "ready" && FindBridge(v, matchesBridge_) &&
        CanPlay(v, linkedPlay_->match)) {
        play_ = Command{Command::Op::Play, matchesBridge_, linkedPlay_->match};
        linkedPlay_.reset();
        message_.clear();
    }
    // While a fresh link waits for its match, the list is read as often as after a lost connection.
    const bool linking = linkedPlay_.has_value();
    commands::Tournament action;
    if (play_) {
        action.tournament = std::move(*play_);
        play_.reset();
    } else if ((wantAssignments_ && screen == "tournament-matches" ||
                (watching || linking || tournament_matches::ReadsOnTimer(Owns(screen), TournamentScreen(screen))) && now_ >= assignmentsAt_ && servicesKnown_) &&
               FindBridge(v, matchesBridge_) && !t.list.loading) {
        wantAssignments_ = false; assignmentsAt_ = now_ + (watching || linking ? RestartPollSeconds : AssignmentsSeconds);
        action.tournament.op = Command::Op::Refresh;
        action.tournament.bridgeId = matchesBridge_;
        if (opened_ && opened_->bridge == matchesBridge_) opened_->finishedBefore = t.list.finished;
    } else {
        return;
    }
    if (!submit(std::move(action))) Say(loc::T("error.queue_failed"), Tone::Error);
}

namespace {
// How a finished match ended for this player, for its Done row.
std::string ResultOf(const netplay::tournament::Assignment& match, unsigned own, unsigned other, std::uint64_t unixNow) {
    if (match.ExpiredBy(unixNow)) return loc::T("tournament.expired");
    if (match.state == "cancelled") return loc::T("tournament.result.cancelled");
    if (match.state == "completed" && own != other) return loc::T(own > other ? "tournament.result.won" : "tournament.result.lost");
    return loc::T("tournament.state.finished");
}

// One of the player's matches: Play with its round when it can be played now,
// else its round; the score (or how it ended) as its value; and the event, the
// opponent by name and what the opponent is doing in its words.
MenuEntry MatchRow(const ShellView& v, const netplay::tournament::Assignment& match, bool free) {
    const bool slotKnown = match.slot == 0 || match.slot == 1;
    const auto own = slotKnown ? match.wins[static_cast<std::size_t>(match.slot)] : 0u;
    const auto other = slotKnown ? match.wins[static_cast<std::size_t>(1 - match.slot)] : 0u;
    const auto opponent = tournament_matches::OpponentLabelOf(match);
    // The event and its organizer over the rest, so the player knows which tournament it is.
    const std::string event = tournament_matches::EventLine(match);
    std::string detail = event.empty() ? std::string() : event + "\n";
    detail += loc::Tf("tournament.row_detail", opponent.text, match.slot + 1);
    const auto state = OpponentState(tournament_matches::OpponentOf(match, Flow::None, false), opponent.text);
    if (!state.empty() && !match.Finished()) detail += " " + state + ".";
    detail += "\n\n" + RowDetail(match, v.unixNow, free);
    const bool expired = match.ExpiredBy(v.unixNow);
    const bool playable = match.Playable(v.unixNow);
    // A match the player can play now reads as the button it is: Play, with its round.
    const bool canPlay = playable && free;
    const std::string label = canPlay ? (match.roundLabel.empty() ? std::string(loc::T("tournament.play")) : loc::Tf("tournament.play_round", match.roundLabel)) :
        match.roundLabel.empty() ? std::string(loc::T("tournament.match")) : match.roundLabel;
    auto row = Row("tm-play:" + match.matchId, label, std::move(detail), canPlay);
    row.value = match.Finished() || expired ? ResultOf(match, own, other, v.unixNow) + (expired ? std::string() : " " + std::to_string(own) + "-" + std::to_string(other))
                                            : loc::Tf("tournament.score", own, other, match.gamesToWin);
    row.userText = !match.roundLabel.empty();
    row.hint = loc::T("tournament.play");
    if (!playable) row.info = true;
    return row;
}
}

void IdentityPanel::MatchesRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const bool ready = v.identity.state == "ready";
    if (!ready) {
        rows.push_back(InfoRow("id-linked-unavailable", loc::T("identity.linked_needs_id"), {}, loc::T("identity.linked_needs_id_detail")));
        // Connect Discord creates the Ember ID on the way.
        rows.push_back(NeedsDiscordRow());
        // A match link waits for one: the Ember ID screen makes it, and the match stays selected.
        if (opened_) rows.push_back(Row("identity", loc::T("screen.identity"), loc::T("tournament.watch.needs_id")));
        return;
    }
    const auto& t = v.tournament;
    // The match this PC started: its card, then what Cancel, Try again or Back to the set do now.
    const auto flow = tournament_matches::FlowOf(t.phase, t.waitingForOpponent, t.roomStep);
    if (!t.matchId.empty() && flow != Flow::None) {
        const auto started = std::find_if(t.list.items.begin(), t.list.items.end(), [&](const netplay::tournament::Assignment& m) { return m.matchId == t.matchId; });
        const auto opponent = started != t.list.items.end() ? tournament_matches::OpponentLabelOf(*started).text : std::string("?");
        const bool failed = flow == Flow::Failed, finished = flow == Flow::Finished;
        auto card = InfoRow("tm-current", FlowTitle(flow), finished ? PlayState(t) : opponent,
            failed ? TournamentFailure(t.reason) + "\n\n" + loc::T("tournament.flow.failed_detail") : finished ? PlayDetail(t) : FlowDetail(flow, opponent));
        // A room that did not open is tried again by itself; the card says which try this is.
        if (const auto retry = tournament_matches::RetryLine(t); !retry.empty()) card.detail = retry + "\n\n" + card.detail;
        rows.push_back(std::move(card));
        if (flow == Flow::InRoom) {
            rows.push_back(Row("tm-room", loc::T("tournament.back_to_set"), loc::T("tournament.back_to_set_detail")));
            rows.push_back(ConfirmRow("tm-stop", loc::T("tournament.leave_set_room"), loc::T("tournament.leave_set_room_detail")));
        } else if (failed) {
            if (CanPlay(v, t.matchId)) rows.push_back(Row("tm-play:" + t.matchId, loc::T("tournament.try_again"), loc::T("tournament.try_again_detail")));
            rows.push_back(Row("tm-stop", loc::T("tournament.cancel"), CancelDetail(flow)));
        } else if (!finished) rows.push_back(Row("tm-stop", loc::T("tournament.cancel"), CancelDetail(flow)));
    }
    AppendWatchState(v, rows);
    const auto* bridge = FindBridge(v, matchesBridge_);
    if (!bridge) {
        rows.push_back(InfoRow("tm-no-service", loc::T("tournament.needs_service"), {}, loc::T("tournament.needs_discord_detail")));
        // Connect Discord sets up the tournament service (Ember's own unless the
        // build names another); Linked accounts any other.
        rows.push_back(NeedsDiscordRow());
        rows.push_back(Row("linked-accounts", loc::T("screen.linked_accounts"), loc::T("identity.linked_detail")));
        // A match link to a service that is not trusted yet cannot be watched until it is.
        if (const auto watch = WatchEntry(v)) rows.push_back(*watch);
        return;
    }
    rows.push_back(ServiceRow(v, *bridge, matchesBridge_));
    if (t.list.bridge == matchesBridge_) {
        const bool free = RoomForPlayOf(v) == RoomForPlay::Free;
        // Now, Coming up and Done, in that order; the started match is its card above.
        const auto sorted = tournament_matches::SortMatches(t.list.items, v.unixNow, flow != Flow::None && flow != Flow::Finished ? t.matchId : std::string());
        for (const auto* group : {&sorted.now, &sorted.coming, &sorted.done})
            for (const auto index : *group) {
                const auto& match = t.list.items[index];
                if (flow != Flow::None && flow != Flow::Finished && match.matchId == t.matchId) continue;
                rows.push_back(MatchRow(v, match, free));
            }
        if (const auto watch = WatchEntry(v)) rows.push_back(*watch);
        if (t.list.items.empty() && !t.list.loading && t.list.error.empty()) {
            // The tournament service assigns by Discord account: with none linked, waiting brings nothing.
            if (SetupNext(v) == DiscordConnectScreen && bridge->id == TournamentBridge(v)->id)
                rows.push_back(Row(DiscordConnectScreen, loc::T("screen.connect_discord"), loc::T("tournament.needs_discord_detail")));
            else rows.push_back(InfoRow("tm-none", loc::T("tournament.none"), {}, loc::T("tournament.none_detail")));
        }
    }
    // An organizer who also plays reaches the desk of the event they run from here (gap 15).
    if (OrganizedLive(v)) rows.push_back(Row("tm-desk", loc::T("desk.open"), loc::T("desk.open_detail")));
    rows.push_back(Row("tm-refresh", loc::T("identity.refresh"), loc::T("tournament.refresh_detail"), !t.list.loading));
    rows.push_back(Row("tm-paste", loc::T("tournament.paste_link"), loc::T("tournament.paste_link_detail")));
    rows.back().hint = loc::T("menu.hint.paste");
}

bool IdentityPanel::MatchesActivate(const MenuAction& a, const ShellView& v) {
    if (a.id == "tm-room") return true;  // IdentityPanel::Activate opens the room screen.
    if (a.id == "tm-refresh") { wantAssignments_ = true; message_.clear(); return true; }
    // The player's own Play, Stop or Watch replaces what a link was waiting to play.
    if (a.id == "tm-stop" || a.id.compare(0, 8, "tm-play:") == 0 || a.id.compare(0, 9, "tm-watch:") == 0) linkedPlay_.reset();
    if (a.id == "tm-paste") {
        // The match link the tournament site gave: its page or the ember: link.
        const char* text = ImGui::GetClipboardText();
        const auto link = tournament_link::ParsePasted(text ? text : "", SF4E_LINK_SCHEME);
        if (!link.Valid()) { Say(loc::T("tournament.failure.link"), Tone::Error); return true; }
        message_.clear();
        OpenMatch(link.bridgeId, link.matchId, LinkMayPlay(v));
        return true;
    }
    if (a.id == "tm-stop") { play_ = netplay::tournament::Command{netplay::tournament::Command::Op::Stop, {}, {}}; return true; }
    if (ActivateWatch(a, v)) return true;
    if (a.id.compare(0, 8, "tm-play:") == 0) {
        // The row may be older than the list: the match is played only if it still can be.
        if (!CanPlay(v, a.id.substr(8))) return true;
        play_ = netplay::tournament::Command{netplay::tournament::Command::Op::Play, matchesBridge_, a.id.substr(8)};
        message_.clear();
        return true;
    }
    return false;
}
} }
