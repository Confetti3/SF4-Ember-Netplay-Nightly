// The hub's stream tables (TournamentHubTables.cxx draws them). Table 1 is
// the organizer's own; each streamer the organizer promotes adds one, four at
// most. A table plays its items in turn: live sets, watched in their set
// rooms, and replays of the event's earlier sets. Every other set stays open,
// played in its own set room. Everything is changed in place: a table's card
// opens with its queue and buttons, a replay's row with its Send rows, and an
// organizer's open set card offers Send to table N.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "TournamentDeskBoard.hxx"
#include "../common/Localization.hxx"
#include <nlohmann/json.hpp>
#include <imgui.h>
#include <spdlog/spdlog.h>
#include <algorithm>
#include <cstdlib>
#include <string>

namespace sf4e { namespace ui {
namespace {
using netplay::HubItem;
constexpr const char* TournamentsPath = "/tournaments/";
// The breaks between a table's items: Off (wait for Go now), 30 s, 1 min, 2 min.
constexpr int Breaks[] = {0, 30, 60, 120};

bool Starts(const std::string& id, const char* prefix) { return id.compare(0, std::char_traits<char>::length(prefix), prefix) == 0; }
std::string After(const std::string& id, const char* prefix) { return id.substr(std::char_traits<char>::length(prefix)); }
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
// "<n>:<rest>" after a prefix: the table number and what follows its colon.
int TableOf(const std::string& id, const char* prefix, std::string* rest = nullptr) {
    const std::string tail = After(id, prefix);
    const auto colon = tail.find(':');
    if (rest) *rest = colon == std::string::npos ? std::string() : tail.substr(colon + 1);
    return std::atoi(tail.substr(0, colon).c_str());
}
const netplay::HubReplay* FindReplay(const netplay::Hub& h, const std::string& set) {
    for (const auto& r : h.replays) if (r.set == set) return &r;
    return nullptr;
}
// A queue item that may move to another table: a replay, or a live set not started, as the site
// says (setStarted): not decided or in review, no game played. Its Ember match made is no start.
bool Movable(const netplay::Hub& h, const HubItem& item) {
    if (item.kind != HubItem::Kind::Set) return !item.Empty();
    const auto* s = desk_board::FindSet(h.sets, item.set);
    return !s || (s->state != "done" && s->state != "needs_review" && s->games.empty() && s->results.empty() && s->score[0] + s->score[1] == 0);
}
std::string BreakText(int seconds) { return seconds ? loc::Tf("desk.stream.seconds", seconds) : std::string(loc::T("desk.stream.break_off")); }
// A queue's tokens, leaving out the item at `skip` (none when it is past the end).
void Tokens(const std::vector<HubItem>& queue, std::size_t skip, nlohmann::json& out) {
    out = nlohmann::json::array();
    for (std::size_t i = 0; i < queue.size(); ++i) if (i != skip) out.push_back(queue[i].token);
}
// Whether Go now has a set to let go at table `t`: the set on it waits on its hold (the
// table moved on to it with the break Off), or a live set is on deck, which the site always holds.
bool HoldsSet(const netplay::Hub& h, const netplay::HubStream& t) {
    return (t.current.kind == HubItem::Kind::Set && desk_board::StartHeld(h.sets, t.current.set)) || t.onDeck.kind == HubItem::Kind::Set;
}
}

// The live sets waiting at a table without its streamer (one of tables 2 to 4 whose streamer is
// not in the hub): on it now or queued, not decided. 0 for a table with its streamer.
int HubSetsWaitingAway(const netplay::Hub& h, const netplay::HubStream& t) {
    if (t.n == 0 || t.streamerHere) return 0;
    int waiting = 0;
    const auto count = [&](const HubItem& item) {
        if (item.kind != HubItem::Kind::Set) return;
        const auto* s = desk_board::FindSet(h.sets, item.set);
        if (!s || s->state != "done") ++waiting;
    };
    count(t.current);
    for (const auto& item : t.queue) count(item);
    return waiting;
}

// Who streams a table, in words: the streamer, or the organizer's own table.
std::string HubTableWho(const netplay::HubStream& t) {
    if (t.streamerName.empty()) return loc::T("hub.table_organizer");
    return t.streamerPlays ? loc::Tf("hub.table_who_plays", t.streamerName) : t.streamerName;
}

// An item in words: a live set's players, or a replay's round and players (and its game).
std::string HubItemText(const netplay::Hub& h, const HubItem& item) {
    if (item.Empty()) return {};
    if (item.kind == HubItem::Kind::Set) {
        const auto* s = desk_board::FindSet(h.sets, item.set);
        return s ? loc::Tf("desk.players", Name(s->players[0]), Name(s->players[1])) : item.set;
    }
    std::string what = item.set;
    if (const auto* r = FindReplay(h, item.set))
        what = (r->round.empty() ? std::string() : r->round + " \xC2\xB7 ") + loc::Tf("desk.players", Name(r->players[0]), Name(r->players[1]));
    return item.game ? loc::Tf("hub.replay_game", item.game, what) : loc::Tf("hub.replay_item", what);
}

bool IdentityPanel::MayRunTable(const netplay::Hub& h, int n) const {
    return h.role == "organizer" || (h.role == "streamer" && h.myStream == n);
}

void IdentityPanel::SendItem(const ShellView& v, int n, const std::string& token, const char* at) {
    const auto& h = v.identity.hub;
    if (h.event.empty() || token.empty()) return;
    DeskSend(v, TournamentsPath + h.event + "/streams/" + std::to_string(n) + "/items", {{"item", token}, {"at", at}});
    hubReadAt_ = 0;
}

void IdentityPanel::StationAdvance(const ShellView& v, int n, const std::string& token) {
    if (hubEvent_.empty() || token.empty()) return;
    DeskSend(v, TournamentsPath + hubEvent_ + "/streams/" + std::to_string(n) + "/advance", {{"after", token}});
    hubReadAt_ = 0;
}

void IdentityPanel::TableRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const auto& h = v.identity.hub;
    const std::string group = loc::T("hub.tables");
    const bool staff = h.role == "organizer" || h.role == "streamer";
    for (const auto& t : h.streams) {
        const std::string n = std::to_string(t.n);
        // An item in words; staff also read when both players of a live set are ready at their table.
        const auto shown = [&](const HubItem& item) {
            const auto* s = staff && item.kind == HubItem::Kind::Set ? desk_board::FindSet(h.sets, item.set) : nullptr;
            return HubItemText(h, item) + (s && s->bothReady && s->state != "done" ? " \xC2\xB7 " + std::string(loc::T("desk.live.both_ready")) : std::string());
        };
        std::string detail = loc::T("hub.now") + std::string(": ") + (t.current.Empty() ? std::string(loc::T("hub.table_empty")) : shown(t.current));
        if (!t.onDeck.Empty()) detail += "\n" + std::string(loc::T("hub.on_deck")) + ": " + shown(t.onDeck);
        auto card = Row("hb-table:" + n, loc::Tf("hub.table_n", t.table), detail);
        card.value = h.myStream == t.n ? std::string(loc::T("hub.table_yours")) : HubTableWho(t);
        card.valueHighlighted = h.myStream == t.n; card.userText = true; card.group = group; card.key = static_cast<std::uint64_t>(t.n);
        rows.push_back(std::move(card));
        if (tableOpen_ != t.n) continue;
        // The card open in place: its queue, then what can be done with the table.
        const bool runs = MayRunTable(h, t.n);
        for (std::size_t i = 0; i < t.queue.size(); ++i) {
            const std::string id = "hb-tq:" + n + ":" + std::to_string(i);
            const bool armed = tableArmed_ == n + ":" + std::to_string(i);
            auto item = Value(id, armed ? loc::Tf("hub.queue_remove", t.table) : HubItemText(h, t.queue[i]), std::to_string(i + 1),
                loc::T("hub.queue_detail"), runs);
            item.info = !runs; item.userText = true; item.valueHighlighted = armed; item.group = group; item.key = i;
            rows.push_back(std::move(item));
            // Open in place (organizers): Move to table N, one per other table, while it has not started.
            if (h.role != "organizer" || queueOpen_ != n + ":" + std::to_string(i) || !Movable(h, t.queue[i])) continue;
            for (const auto& to : h.streams) {
                if (to.n == t.n) continue;
                auto move = Row("hb-tmove:" + n + ":" + std::to_string(i) + ":" + std::to_string(to.n), loc::Tf("hub.move_to_table", to.table), HubTableWho(to));
                move.group = group; move.userText = true;
                rows.push_back(std::move(move));
            }
        }
        const auto add = [&](MenuEntry e) { e.group = group; rows.push_back(std::move(e)); };
        if (runs) {
            const bool live = t.current.kind == HubItem::Kind::Set;
            add(Row("hb-tgo:" + n, loc::T("hub.go_now"), loc::T("desk.stream.go_now_detail"), live ? HoldsSet(h, t) : !t.queue.empty() || !t.current.Empty()));
            add(Row("hb-tskip:" + n, loc::T("hub.skip"), loc::T("hub.skip_detail"), !t.current.Empty()));
            add(Value("hb-tbreak:" + n, loc::T("desk.stream.break"), BreakText(t.breakSeconds), loc::T("desk.stream.break_detail")));
        }
        if (staff) {
            add(Row("hb-tobs:" + n, loc::T("hub.copy_obs"), t.overlayUrl, !t.overlayUrl.empty()));
            const auto* now = t.current.kind == HubItem::Kind::Set ? desk_board::FindSet(h.sets, t.current.set) : nullptr;
            add(Row("hb-twatch:" + n, loc::T("hub.watch_table"), now ? HubItemText(h, t.current) : std::string(), now && !now->matchId.empty()));
        }
        // Station mode is for a streamer who only streams; one who plays too watches by hand.
        if (h.myStream == t.n && !t.streamerPlays) {
            auto station = Row("hb-tstation:" + n, loc::T("hub.station"), loc::T("hub.station_detail"));
            station.value = loc::T(stationTable_ == t.n ? "common.on" : "common.off");
            station.valueHighlighted = stationTable_ == t.n;
            add(std::move(station));
        }
    }
}

void IdentityPanel::AwayRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const auto& h = v.identity.hub;
    if (h.role != "organizer") return;
    const std::string group = loc::T("desk.group.needs_you");
    for (const auto& t : h.streams) {
        const int waiting = HubSetsWaitingAway(h, t);
        if (!waiting) continue;
        const std::string n = std::to_string(t.n);
        auto card = InfoRow("hb-away:" + n, loc::Tf("hub.away_title", t.table, waiting), {}, loc::T("hub.away_detail"));
        card.group = group;
        rows.push_back(std::move(card));
        auto off = Row("hb-away-off:" + n, loc::T("hub.away_off"), loc::T("hub.away_off_detail"));
        off.group = group;
        rows.push_back(std::move(off));
        // Move to table M: its queued live sets that have not started, to each other table with its streamer.
        const bool movable = std::any_of(t.queue.begin(), t.queue.end(), [&](const HubItem& i) { return i.kind == HubItem::Kind::Set && Movable(h, i); });
        for (const auto& to : h.streams) {
            if (to.n == t.n || !to.streamerHere) continue;
            auto move = Row("hb-away-move:" + n + ":" + std::to_string(to.n), loc::Tf("hub.move_to_table", to.table), HubTableWho(to), movable);
            move.group = group; move.userText = true;
            rows.push_back(std::move(move));
        }
    }
}

void IdentityPanel::ReplayRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const auto& h = v.identity.hub;
    const bool organizer = h.role == "organizer";
    if (!organizer && !(h.role == "streamer" && h.Stream(h.myStream))) return;
    const std::string group = loc::T("hub.replays_event");
    for (const auto& r : h.replays) {
        const auto pick = replayGame_.find(r.set);
        const int game = pick == replayGame_.end() ? 0 : pick->second;
        std::string label = loc::Tf("desk.players", Name(r.players[0]), Name(r.players[1]));
        if (r.scored) label += " " + loc::Tf("desk.score", r.score[0], r.score[1]);
        auto row = Value("hb-replay:" + r.set, label, game ? loc::Tf("hub.replay_g", game) : std::string(loc::T("hub.replay_all")), r.round);
        row.adjustable = r.games > 1; row.userText = true; row.group = group;
        rows.push_back(std::move(row));
        if (replayOpen_ != r.set) continue;
        // Open in place: one Send row per table (a streamer's own table only).
        for (const auto& t : h.streams) {
            if (!organizer && t.n != h.myStream) continue;
            auto send = organizer ? Row("hb-rsend:" + r.set + ":" + std::to_string(t.n), loc::Tf("hub.send_to_table", t.table), HubTableWho(t))
                                  : Row("hb-rsend:" + r.set + ":" + std::to_string(t.n), loc::T("hub.play_on_my_table"), loc::T("hub.send_to_table_detail"));
            send.group = group; send.userText = true;
            rows.push_back(std::move(send));
        }
    }
}

void IdentityPanel::SendRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    const auto& h = v.identity.hub;
    const auto* set = desk_board::FindSet(v.identity.deskSets, deskOpen_);
    if (h.role != "organizer" || !set || set->state == "done") return;
    const bool busy = sent_ != 0 || !queue_.empty();
    std::vector<MenuEntry> send;
    for (const auto& t : h.streams) {
        if (t.current.kind == HubItem::Kind::Set && t.current.set == set->id) continue;
        auto row = Row("dk-send:" + std::to_string(t.n), loc::Tf("hub.send_to_table", t.table), HubTableWho(t) + "\n" + std::string(loc::T("hub.send_to_table_detail")), !busy);
        row.userText = true;
        send.push_back(std::move(row));
    }
    // In place of the desk's own Stream this; else after Watch or Call.
    auto at = std::find_if(rows.begin(), rows.end(), [](const MenuEntry& e) { return e.id == "dk-stream-this"; });
    if (at != rows.end()) at = rows.erase(at);
    else {
        at = std::find_if(rows.begin(), rows.end(), [](const MenuEntry& e) { return e.id == "dk-watch" || e.id == "dk-call"; });
        at = at == rows.end() ? rows.begin() : at + 1;
    }
    rows.insert(at, send.begin(), send.end());
}

bool IdentityPanel::TableActivate(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    const auto& h = v.identity.hub;
    if (h.event.empty() || h.event != hubEvent_) return false;
    const std::string event = TournamentsPath + h.event;
    if (Starts(a.id, "dk-send:")) {
        const int n = TableOf(a.id, "dk-send:");
        if (!deskOpen_.empty() && h.Stream(n)) { SendItem(v, n, deskOpen_, "end"); spdlog::info("Hub: set {} sent to table {}", deskOpen_, n + 1); }
        return true;
    }
    if (Starts(a.id, "hb-table:")) {
        const int n = TableOf(a.id, "hb-table:");
        tableOpen_ = tableOpen_ == n ? -1 : n; tableArmed_.clear();
        return true;
    }
    if (Starts(a.id, "hb-replay:")) {
        const auto set = After(a.id, "hb-replay:");
        replayOpen_ = replayOpen_ == set ? std::string() : set;
        if (!replayOpen_.empty())
            for (const auto& t : h.streams)
                if (h.role == "organizer" || t.n == h.myStream) { nav.Prefer("hb-rsend:" + set + ":" + std::to_string(t.n)); break; }
        return true;
    }
    if (Starts(a.id, "hb-rsend:")) {
        // "hb-rsend:<set>:<n>": the replay with the game picked on its row.
        const auto tail = After(a.id, "hb-rsend:");
        const auto colon = tail.rfind(':');
        if (colon == std::string::npos) return true;
        const auto set = tail.substr(0, colon);
        const int n = std::atoi(tail.substr(colon + 1).c_str());
        if (!h.Stream(n) || !MayRunTable(h, n)) return true;
        const auto pick = replayGame_.find(set);
        const auto token = netplay::ReplayToken(set, pick == replayGame_.end() ? 0 : pick->second);
        // An organizer queues it; a streamer plays it on their own table now.
        SendItem(v, n, token, h.role == "organizer" ? "end" : "now");
        spdlog::info("Hub: {} sent to table {}", token, n + 1);
        replayOpen_.clear();
        nav.Prefer("hb-replay:" + set);
        return true;
    }
    if (Starts(a.id, "hb-away-off:")) {
        // Play off stream: the table keeps only its replays; its live sets play in their own rooms now.
        const int n = TableOf(a.id, "hb-away-off:");
        const auto* t = h.Stream(n);
        if (!t || h.role != "organizer") return true;
        nlohmann::json queue = nlohmann::json::array();
        for (const auto& item : t->queue) if (item.kind == HubItem::Kind::Replay) queue.push_back(item.token);
        const nlohmann::json now = t->current.kind == HubItem::Kind::Replay ? nlohmann::json(t->current.token) : nlohmann::json();
        DeskSend(v, event + "/streams/" + std::to_string(n), {{"set", now}, {"queue", queue}});
        spdlog::info("Hub: table {}'s live sets play off stream", n + 1);
        hubReadAt_ = 0;
        return true;
    }
    if (Starts(a.id, "hb-away-move:")) {
        // "hb-away-move:<n>:<to>": every queued live set not started, in order, to table to.
        std::string tail;
        const int n = TableOf(a.id, "hb-away-move:", &tail);
        const int to = std::atoi(tail.c_str());
        const auto* t = h.Stream(n);
        if (!t || to == n || !h.Stream(to) || h.role != "organizer") return true;
        nlohmann::json items = nlohmann::json::array();
        for (const auto& item : t->queue) if (item.kind == HubItem::Kind::Set && Movable(h, item)) items.push_back(item.token);
        if (items.empty()) return true;
        DeskSend(v, event + "/streams/" + std::to_string(n) + "/move", {{"items", items}, {"to", to}});
        spdlog::info("Hub: {} sets moved from table {} to table {}", items.size(), n + 1, to + 1);
        hubReadAt_ = 0;
        return true;
    }
    if (!Starts(a.id, "hb-t")) return false;
    std::string rest;
    if (Starts(a.id, "hb-tq:")) {
        // A queue item whose Remove is armed (Y) goes on A; otherwise A opens it in place, for an
        // organizer with its Move to table N.
        const int n = TableOf(a.id, "hb-tq:", &rest);
        const auto* t = h.Stream(n);
        const auto i = static_cast<std::size_t>(std::atoi(rest.c_str()));
        const auto key = std::to_string(n) + ":" + rest;
        if (t && MayRunTable(h, n) && tableArmed_ == key && i < t->queue.size()) {
            nlohmann::json queue;
            Tokens(t->queue, i, queue);
            DeskSend(v, event + "/streams/" + std::to_string(n), {{"queue", queue}});
            hubReadAt_ = 0;
        } else if (h.role == "organizer" && tableArmed_.empty()) {
            queueOpen_ = queueOpen_ == key ? std::string() : key;
        }
        tableArmed_.clear();
        return true;
    }
    if (Starts(a.id, "hb-tmove:")) {
        // "hb-tmove:<n>:<i>:<to>": the item leaves table n's queue for table to's.
        const int n = TableOf(a.id, "hb-tmove:", &rest);
        const auto colon = rest.find(':');
        const auto* t = h.Stream(n);
        if (colon == std::string::npos || !t || h.role != "organizer") return true;
        const auto i = static_cast<std::size_t>(std::atoi(rest.substr(0, colon).c_str()));
        const int to = std::atoi(rest.substr(colon + 1).c_str());
        if (i < t->queue.size() && to != n && h.Stream(to) && Movable(h, t->queue[i])) {
            DeskSend(v, event + "/streams/" + std::to_string(n) + "/move", {{"item", t->queue[i].token}, {"to", to}});
            spdlog::info("Hub: {} moved from table {} to table {}", t->queue[i].token, n + 1, to + 1);
        }
        queueOpen_.clear(); hubReadAt_ = 0;
        nav.Prefer("hb-table:" + std::to_string(n));
        return true;
    }
    const char* prefixes[] = {"hb-tgo:", "hb-tskip:", "hb-tbreak:", "hb-tobs:", "hb-twatch:", "hb-tstation:"};
    const auto prefix = std::find_if(std::begin(prefixes), std::end(prefixes), [&](const char* p) { return Starts(a.id, p); });
    if (prefix == std::end(prefixes)) return false;
    const int n = TableOf(a.id, *prefix);
    const auto* t = h.Stream(n);
    if (!t) return true;
    const std::string table = event + "/streams/" + std::to_string(n);
    if (Starts(a.id, "hb-tgo:") && MayRunTable(h, n)) {
        // Go now: the site lets go of the table's held set, the one on it first, else the one on
        // deck; with no current item, or a replay, the table moves on.
        if (t->current.kind == HubItem::Kind::Set) {
            if (HoldsSet(h, *t)) DeskSend(v, table + "/go", nlohmann::json::object());
        } else {
            DeskSend(v, table + "/advance", {{"after", t->current.Empty() ? nlohmann::json() : nlohmann::json(t->current.token)}});
        }
        hubReadAt_ = 0;
    } else if (Starts(a.id, "hb-tskip:") && MayRunTable(h, n) && !t->current.Empty()) {
        DeskSend(v, table + "/advance", {{"after", t->current.token}});
        hubReadAt_ = 0;
    } else if (Starts(a.id, "hb-tbreak:")) {
        return TableAdjust({MenuAction::Adjust, a.id, {}, 1}, v);
    } else if (Starts(a.id, "hb-tobs:")) {
        // The drawing thread: the clipboard is ImGui's.
        if (!t->overlayUrl.empty()) { ImGui::SetClipboardText(t->overlayUrl.c_str()); Say(loc::T("hub.obs_copied"), Tone::Success, 3); }
    } else if (Starts(a.id, "hb-twatch:")) {
        if (const auto* s = t->current.kind == HubItem::Kind::Set ? desk_board::FindSet(h.sets, t->current.set) : nullptr; s && !s->matchId.empty())
            HubWatch(v, h.event, s->id, s->matchId, n);
    } else if (Starts(a.id, "hb-tstation:") && h.myStream == n) {
        stationTable_ = stationTable_ == n ? -1 : n;
        spdlog::info("Station: {} for table {} of {}", stationTable_ >= 0 ? "on" : "off", n + 1, h.event);
        Say(loc::T("hub.station"), Tone::Success, 3);
    }
    return true;
}

bool IdentityPanel::TableAdjust(const MenuAction& a, const ShellView& v) {
    if (a.kind != MenuAction::Adjust) return false;
    const auto& h = v.identity.hub;
    if (h.event.empty() || h.event != hubEvent_) return false;
    const std::string event = TournamentsPath + h.event;
    if (Starts(a.id, "hb-replay:")) {
        // All games, then each game in turn.
        const auto set = After(a.id, "hb-replay:");
        const auto* r = FindReplay(h, set);
        if (!r || r->games < 2) return true;
        int& game = replayGame_[set];
        game = (game + (a.delta > 0 ? 1 : r->games)) % (r->games + 1);
        return true;
    }
    std::string rest;
    if (Starts(a.id, "hb-tq:")) {
        // Left and Right move an item earlier or later in its table's queue.
        const int n = TableOf(a.id, "hb-tq:", &rest);
        const auto* t = h.Stream(n);
        const auto i = static_cast<std::size_t>(std::atoi(rest.c_str()));
        if (!t || !MayRunTable(h, n) || i >= t->queue.size()) return true;
        const std::size_t to = a.delta < 0 ? (i ? i - 1 : 0) : (std::min)(i + 1, t->queue.size() - 1);
        if (to == i) return true;
        auto queue = t->queue;
        std::swap(queue[i], queue[to]);
        nlohmann::json tokens;
        Tokens(queue, queue.size(), tokens);
        DeskSend(v, event + "/streams/" + std::to_string(n), {{"queue", tokens}});
        tableArmed_.clear(); queueOpen_.clear(); hubReadAt_ = 0;
        return true;
    }
    if (Starts(a.id, "hb-tbreak:")) {
        const int n = TableOf(a.id, "hb-tbreak:");
        const auto* t = h.Stream(n);
        if (!t || !MayRunTable(h, n)) return true;
        int at = 0;
        for (int k = 0; k < 4; ++k) if (Breaks[k] == t->breakSeconds) at = k;
        at = (at + (a.delta < 0 ? 3 : 1)) % 4;
        DeskSend(v, event + "/streams/" + std::to_string(n), {{"break_secs", Breaks[at]}});
        hubReadAt_ = 0;
        return true;
    }
    return false;
}

bool IdentityPanel::TableShortcut(const MenuAction& a, const ShellView& v, const std::string& focus) {
    // Y on a queue item arms its Remove, which A then confirms.
    if (a.delta != MenuInput::Options || !Starts(focus, "hb-tq:")) return false;
    std::string rest;
    const int n = TableOf(focus, "hb-tq:", &rest);
    if (!MayRunTable(v.identity.hub, n)) return true;
    const auto key = std::to_string(n) + ":" + rest;
    tableArmed_ = tableArmed_ == key ? std::string() : key;
    queueOpen_.clear();
    return true;
}
} }
