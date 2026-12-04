// Station mode: a streamer's game (an unattended PC signed in as that
// streamer, with OBS on its own table's overlay) follows its stream table by
// itself. A live set is watched in its set room, following the table, so the
// next live set comes by watch-next; a replay item is downloaded from the
// archive and played through, game by game, and the table is then moved on.
// It never starts anything while a room is open or a tournament match is
// played or watched. Each step is logged on one line, to read a run back.
// Only the drawing thread runs it, drawn or hidden.
#include "ApplicationShell.hxx"
#include "../common/Localization.hxx"
#include <spdlog/spdlog.h>

namespace sf4e { namespace ui {
namespace {
// A live set watched and still current is watched again after this long (its room was not up yet,
// or the watch failed); a replay that never came back is given up after this long.
constexpr double WatchAgainSeconds = 30, ReplayGiveUpSeconds = 20 * 60;

const netplay::HubReplay* ReplayOf(const netplay::Hub& h, const std::string& set) {
    for (const auto& r : h.replays) if (r.set == set) return &r;
    return nullptr;
}
const netplay::DeskSet* SetOf(const netplay::Hub& h, const std::string& id) {
    for (const auto& s : h.sets) if (s.id == id) return &s;
    return nullptr;
}
}

void ApplicationShell::UpdateStation(const ShellView& v, double now, const Submit& submit) {
    using netplay::HubItem;
    const int n = identity_.StationTable();
    const auto& h = v.identity.hub;
    if (n < 0) {
        if (!station_.item.empty() || !stationQueue_.Empty()) { stationQueue_.Clear(); station_ = {}; }
        return;
    }
    if (h.event.empty() || h.event != identity_.HubEvent()) return;
    const auto* table = h.Stream(n);
    if (!table) {
        spdlog::info("Station: table {} of {} is gone, station off", n + 1, h.event);
        identity_.StopStation();
        return;
    }
    // A replay game started has come back to the menus.
    if (station_.playing && v.replays.returns != station_.returns) {
        station_.playing = false;
        spdlog::info("Station: table {} replay game back, {} still to play", n + 1, stationQueue_.Empty() ? 0 : stationQueue_.Total() - stationQueue_.Position() + 1);
    }
    if (station_.playing && now - station_.playedAt > ReplayGiveUpSeconds) {
        spdlog::warn("Station: table {} replay did not come back, given up", n + 1);
        station_.playing = false; stationQueue_.Clear();
    }
    const bool busy = v.session.room != netplay::RoomState::Idle || v.tournament.MatchRoomActive();
    const auto& item = table->current;
    if (item.token != station_.item) {
        // The table moved on (or was moved on by hand): a replay in hand is dropped.
        if (!stationQueue_.Empty()) spdlog::info("Station: table {} moved on, replay {} dropped", n + 1, station_.item);
        stationQueue_.Clear();
        station_.item = item.token; station_.queued = false;
        if (!item.Empty()) spdlog::info("Station: table {} now {}", n + 1, item.token);
    }
    if (item.kind == HubItem::Kind::Set) {
        if (busy || station_.playing) return;
        const auto* set = SetOf(h, item.set);
        if (!set || set->matchId.empty() || set->state == "done") return;
        if (station_.watched == item.token && now - station_.watchedAt < WatchAgainSeconds) return;
        station_.watched = item.token; station_.watchedAt = now;
        spdlog::info("Station: table {} watches set {} (match {})", n + 1, set->id, set->matchId);
        identity_.StationWatch(v, set->id, set->matchId, n);
        return;
    }
    if (item.kind != HubItem::Kind::Replay || station_.advanced == item.token) return;
    if (!station_.queued) {
        if (busy) return;
        const auto* replay = ReplayOf(h, item.set);
        const auto* set = SetOf(h, item.set);
        const std::string match = replay && !replay->matchId.empty() ? replay->matchId : set ? set->matchId : std::string();
        const auto got = archive_.QueueMatch(h.archiveEvent, match, item.game, v, identity_.UsableBridge(v), submit, stationQueue_);
        if (got == ArchiveTab::Queueing::Listing) return;
        if (got == ArchiveTab::Queueing::Missing) {
            spdlog::info("Station: table {} replay {} not in the archive, skipped", n + 1, item.token);
            Say(loc::T("hub.replay_missing"), Tone::Pending, 6);
            identity_.StationAdvance(v, n, item.token);
            station_.advanced = item.token;
            return;
        }
        station_.queued = true;
        spdlog::info("Station: table {} replay {} queued, {} game(s)", n + 1, item.token, stationQueue_.Total());
    }
    if (!stationQueue_.Empty()) {
        if (station_.playing || busy || !stationQueue_.Ready(v)) return;
        const auto position = stationQueue_.Position();
        station_.returns = v.replays.returns; station_.playedAt = now;
        if (Send(stationQueue_.Start(v), submit)) {
            station_.playing = true;
            spdlog::info("Station: table {} plays game {} of {}", n + 1, position, item.token);
        }
        return;
    }
    if (station_.playing) return;
    // Every game played: the table moves on to its next item.
    spdlog::info("Station: table {} replay {} played, table moves on", n + 1, item.token);
    identity_.StationAdvance(v, n, item.token);
    station_.advanced = item.token;
}
} }
