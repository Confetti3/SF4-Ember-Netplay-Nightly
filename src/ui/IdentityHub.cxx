// The tournament hub's rows and presses (TournamentHubScreen draws them):
// one place for everyone in an event. Each set still plays in its own set
// room; the hub shows the event's stream tables first (IdentityHubTables.cxx:
// table 1 the organizer's, one more per streamer), then every other set as
// an open card, the event's replays, the chat and who is around, and leads
// the player to their set room with one press. A streamer puts a set on their
// table from its card; an organizer has the desk in place (IdentityDesk.cxx),
// makes a player a streamer on their People row and deletes chat messages.
// Everything is changed in place on the cards and rows: no list screens of its own.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "TournamentDeskBoard.hxx"
#include "../common/Localization.hxx"
#include "../common/Utf8Text.hxx"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <cstdlib>
#include <string>

namespace sf4e { namespace ui {
using netplay::IdentityOp;
using netplay::IdentityRequest;
namespace {
constexpr double HubReadSeconds = 3, HubEventsSeconds = 30;
// The chat messages the hub lists, newest last, and the most characters one may have.
constexpr std::size_t ChatShown = 12, ChatMost = 300;
constexpr const char* TournamentsPath = "/tournaments/";

std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
std::string Versus(const netplay::DeskSet& s) { return loc::Tf("desk.players", Name(s.players[0]), Name(s.players[1])); }
std::string Score(const netplay::DeskSet& s) { return s.scored ? loc::Tf("desk.score", s.score[0], s.score[1]) : std::string(); }
bool Starts(const std::string& id, const char* prefix) { return id.compare(0, std::char_traits<char>::length(prefix), prefix) == 0; }
std::string After(const std::string& id, const char* prefix) { return id.substr(std::char_traits<char>::length(prefix)); }
// The stream table a live set is on now (-1 none), and the one it is on deck at.
int OnStream(const netplay::Hub& h, const std::string& set) {
    for (const auto& s : h.streams) if (!set.empty() && s.current.kind == netplay::HubItem::Kind::Set && s.current.set == set) return s.n;
    return -1;
}
int OnDeck(const netplay::Hub& h, const std::string& set) {
    for (const auto& s : h.streams) if (!set.empty() && s.onDeck.kind == netplay::HubItem::Kind::Set && s.onDeck.set == set) return s.n;
    return -1;
}
// Which column a hub row is drawn in: 0 the player's set and the people, 1
// the stream tables, the open sets and the replays, 2 the chat.
int HubColumn(const std::string& id) {
    if (id == "hb-myset" || Starts(id, "hb-person:") || Starts(id, "hb-promote:")) return 0;
    if (Starts(id, "hb-chat")) return 2;
    return 1;
}
// Who someone is in the event, in words; a streamer with their table's number.
std::string RoleWord(const std::string& role, int table) {
    if (role == "organizer") return loc::T("hub.role_organizer");
    if (role == "streamer") return loc::Tf("hub.role_streamer", table);
    return loc::T("hub.role_player");
}
// The table `discord` streams (-1 none), and the lowest table a new streamer gets (-1 when all four are taken).
int StreamerTable(const netplay::Hub& h, const std::string& discord) {
    for (const auto& s : h.streams) if (!discord.empty() && s.streamerDiscord == discord) return s.n;
    return -1;
}
int FreeTable(const netplay::Hub& h) {
    for (int n = 1; n < (std::min)(h.maxTables, 4); ++n) if (!h.Stream(n)) return n;
    return -1;
}
}

void IdentityPanel::OpenHub(const std::string& event, MenuNavigation& nav) {
    if (event.empty()) return;
    if (event != hubEvent_) {
        promoteOpen_.clear(); promoteArmed_.clear(); chatArmed_.clear();
        tableOpen_ = -1; tableArmed_.clear(); replayOpen_.clear(); replayGame_.clear(); stationTable_ = -1;
    }
    hubEvent_ = event; hubReadAt_ = 0; hubFailed_ = false;
    nav.Push(HubScreenId);
}

void IdentityPanel::HubPoll(const ShellView& v, const std::string& screen) {
    if (sent_ || !queue_.empty()) return;
    const auto* ember = EmberBridge(v);
    if (!ember || v.identity.state != "ready") return;
    IdentityRequest read; read.op = IdentityOp::HubRead; read.bridge = ember->id;
    // Station mode keeps reading its table off the hub's screen too, Ember hidden included.
    if ((screen == HubScreenId || stationTable_ >= 0) && !hubEvent_.empty() && now_ >= hubReadAt_) {
        hubReadAt_ = now_ + HubReadSeconds;
        read.target = hubEvent_;
        // Only the chat after the last message heard; all of it for another event.
        if (v.identity.hub.event == hubEvent_ && v.identity.hub.chatLast) read.command = std::to_string(v.identity.hub.chatLast);
        Queue(std::move(read));
    } else if (screen == "tournament-matches" && now_ >= hubEventsAt_) {
        hubEventsAt_ = now_ + HubEventsSeconds;
        Queue(std::move(read));
    }
}

void IdentityPanel::HubEventRows(const ShellView& v, std::vector<MenuEntry>& rows) const {
    for (const auto& e : v.identity.hubEvents) {
        const int table = e.id == v.identity.hub.event && v.identity.hub.myStream >= 0 ? v.identity.hub.myStream + 1 : 2;
        auto row = Row("hb-event:" + e.id, loc::Tf("tournaments.hub_card", e.title), RoleWord(e.role, table));
        row.value = EventState({e.id, e.title, e.status});
        row.userText = true; row.valueHighlighted = e.status == "live";
        rows.push_back(std::move(row));
    }
}

void IdentityPanel::HubRows(const ShellView& v, std::vector<MenuEntry>& rows, std::string& title) const {
    const auto& h = v.identity.hub;
    title = loc::T("hub.title");
    if (h.event != hubEvent_ || hubEvent_.empty()) {
        if (hubFailed_) rows.push_back(Row("hb-retry", loc::T("hub.read_failed"), loc::T("desk.read_failed_detail")));
        else rows.push_back(InfoRow("hb-loading", loc::T("desk.loading"), {}, {}));
        return;
    }
    if (!h.title.empty()) title = h.title;
    const bool organizer = h.role == "organizer", streamer = h.role == "streamer";
    const bool takesPart = organizer || streamer || h.role == "player";
    // The player's own set first: one press to its set room. An organizer who plays has the desk's My set.
    if (const auto* mine = h.meSet.empty() || organizer ? nullptr : desk_board::FindSet(h.sets, h.meSet)) {
        auto row = Row("hb-myset", loc::T("hub.go_to_set_room"), Versus(*mine) + "\n" + mine->roundLabel, !h.meMatch.empty());
        row.value = Score(*mine); row.userText = true; row.group = loc::T("hub.my_set");
        rows.push_back(std::move(row));
    } else if (h.role == "player") {
        rows.push_back(InfoRow("hb-noset", loc::T("hub.my_set"), {}, loc::T("hub.no_set")));
    }
    std::vector<MenuEntry> desk;
    if (organizer) {
        // The organizer's desk, in place: its needs, the open sets and what to call next. Its
        // stream pane's rows are the stream tables' now: table 1's card has Go now and the break.
        std::string deskTitle;
        DeskRows(v, "desk-event", desk, deskTitle);
        // A set card open in place: only its own rows, with Send to table N, the hub drawn still under it.
        if (!deskOpen_.empty()) {
            SendRows(v, desk);
            rows.insert(rows.end(), desk.begin(), desk.end());
            return;
        }
        desk.erase(std::remove_if(desk.begin(), desk.end(), [](const MenuEntry& e) {
            return e.id == "dk-go-now" || e.id == "dk-break" || e.id == "dk-stream-next";
        }), desk.end());
    }
    // The stream tables first, then the desk or every other set as an open card.
    TableRows(v, rows);
    if (organizer) {
        rows.insert(rows.end(), desk.begin(), desk.end());
    } else {
        // Undecided sets first, grouped by where they are played, then the last decided.
        const auto group = [&](const netplay::DeskSet& s) {
            if (s.state == "done") return std::string(loc::T("hub.done"));
            if (OnStream(h, s.id) >= 0) return std::string(loc::T("hub.on_stream"));
            if (OnDeck(h, s.id) >= 0) return std::string(loc::T("hub.on_deck"));
            if (!s.matchId.empty()) return std::string(loc::T("hub.own_rooms"));
            return std::string(loc::T("hub.waiting"));
        };
        for (int pass = 0; pass < 2; ++pass)
            for (const auto& s : h.sets) {
                if ((s.state == "done") != (pass == 1)) continue;
                auto row = Row("hb-set:" + s.id, Versus(s), s.roundLabel, true);
                row.value = Score(s); row.userText = true; row.group = group(s);
                // A streamer puts a set under way on their table; for anyone else a card informs.
                const bool played = !s.matchId.empty() && s.state != "done";
                if (streamer && played && h.Stream(h.myStream)) row.hint = loc::T("hub.show_on_stream");
                else row.info = true;
                rows.push_back(std::move(row));
            }
    }
    // The event's replays, each sent to a table from its row.
    ReplayRows(v, rows);
    // People: an organizer's entrants (each can be made a streamer in place, with a table of
    // their own), and who else is in the hub.
    const int freeTable = FreeTable(h);
    const auto person = [&](const std::string& discord, const std::string& name, std::string value) {
        if (discord.empty()) return;
        if (std::any_of(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == "hb-person:" + discord; })) return;
        const int table = StreamerTable(h, discord);
        if (table >= 0) value = loc::Tf("hub.role_streamer", table + 1);
        auto row = organizer ? Row("hb-person:" + discord, Name(name), RoleWord(table >= 0 ? "streamer" : "player", table + 1))
                             : InfoRow("hb-person:" + discord, Name(name), {}, {});
        row.value = std::move(value); row.userText = true; row.group = loc::T("hub.people"); row.valueHighlighted = table >= 0;
        rows.push_back(std::move(row));
        if (!organizer || promoteOpen_ != discord) return;
        const bool armed = promoteArmed_ == discord;
        std::string label = table >= 0 ? std::string(loc::T("hub.remove_streamer"))
            : freeTable >= 0 ? loc::Tf("hub.make_streamer_table", freeTable + 1) : std::string(loc::T("hub.tables_full"));
        if (armed) label = loc::Tf("hub.confirm_streamer", Name(name));
        auto promote = Row("hb-promote:" + discord, label, loc::T("hub.tables"), table >= 0 || freeTable >= 0);
        promote.valueHighlighted = armed; promote.group = loc::T("hub.people");
        rows.push_back(std::move(promote));
    };
    if (organizer)
        for (const auto& e : h.entrants) person(e.discord, e.name, e.checkedIn ? std::string() : std::string(loc::T("desk.need.not_checked_in")));
    for (const auto& p : h.present) person(p.discord, p.name, RoleWord(p.role, StreamerTable(h, p.discord) + 1));
    // The chat: the last messages, which an organizer can delete, then the line to type into.
    const std::size_t from = h.chat.size() > ChatShown ? h.chat.size() - ChatShown : 0;
    for (std::size_t i = from; i < h.chat.size(); ++i) {
        const auto& m = h.chat[i];
        const std::string id = "hb-chat:" + std::to_string(m.n);
        const bool armed = organizer && chatArmed_ == std::to_string(m.n);
        auto row = armed ? Row(id, loc::T("hub.chat_delete"), m.text) : organizer ? Row(id, Name(m.name), m.text) : InfoRow(id, Name(m.name), {}, m.text);
        row.userText = true; row.detailText = DetailText::Chat; row.group = loc::T("hub.chat"); row.valueHighlighted = armed;
        rows.push_back(std::move(row));
    }
    if (h.chat.empty()) { rows.push_back(InfoRow("hb-chat-none", loc::T("hub.chat_empty"), {}, {})); rows.back().group = loc::T("hub.chat"); }
    auto say = TextRow("hb-chat-say", loc::T("hub.chat_say"), {}, ChatMost, takesPart);
    say.group = loc::T("hub.chat");
    rows.push_back(std::move(say));
    // Left and Right step between the hub's columns (the desk's own rows keep theirs).
    std::string first[3];
    for (const auto& e : rows) {
        if (!Starts(e.id, "hb-") || e.info) continue;
        if (auto& f = first[HubColumn(e.id)]; f.empty()) f = e.id;
    }
    for (auto& e : rows) {
        if (!Starts(e.id, "hb-")) continue;
        const int column = HubColumn(e.id);
        for (int k = column - 1; k >= 0 && e.left.empty(); --k) e.left = first[k];
        for (int k = column + 1; k < 3 && e.right.empty(); ++k) e.right = first[k];
    }
}

void IdentityPanel::HubWatch(const ShellView& v, const std::string& event, const std::string& set, const std::string& match, int stream) {
    const auto* ember = EmberBridge(v);
    if (!ember || match.empty() || v.session.room != netplay::RoomState::Idle || v.tournament.MatchRoomActive()) return;
    // The site lets this Ember ID into the set's room; the watch starts when it says so.
    deskWatch_ = match; deskWatchBridge_ = ember->id; deskWatchEvent_ = event; deskWatchStream_ = stream;
    DeskSend(v, TournamentsPath + event + "/sets/" + set + "/watch", nlohmann::json::object());
}

bool IdentityPanel::HubActivate(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    if (Starts(a.id, "hb-event:")) { OpenHub(After(a.id, "hb-event:"), nav); return true; }
    if (TableActivate(a, v, nav)) return true;
    if (!Starts(a.id, "hb-")) return false;
    const auto& h = v.identity.hub;
    if (a.id == "hb-retry") { hubFailed_ = false; hubReadAt_ = 0; return true; }
    if (h.event.empty() || h.event != hubEvent_) return true;
    const std::string event = TournamentsPath + h.event;
    if (a.id == "hb-myset") {
        // The player's set room: shown when they are in it, else My matches plays it.
        if (h.meMatch.empty()) return true;
        if (v.session.room != netplay::RoomState::Idle && v.room.tournament.matchId == h.meMatch) { nav.Home(); nav.Push("room"); return true; }
        if (const auto* ember = EmberBridge(v)) OpenMatch(ember->id, h.meMatch, true);
        if (nav.Parent() == "tournament-matches") nav.Return(); else nav.Push("tournament-matches");
        nav.Prefer("tm-play:" + h.meMatch);
        return true;
    }
    if (Starts(a.id, "hb-set:")) {
        // A streamer's A: the set goes on their table now, and they watch it, following that table.
        const auto* s = desk_board::FindSet(h.sets, After(a.id, "hb-set:"));
        if (!s || h.role != "streamer" || !h.Stream(h.myStream) || s->matchId.empty()) return true;
        SendItem(v, h.myStream, s->id, "now");
        HubWatch(v, h.event, s->id, s->matchId, h.myStream);
        hubReadAt_ = 0;
        return true;
    }
    if (Starts(a.id, "hb-person:")) {
        // A person's row opens in place, with Make streamer: table N (or Stop streaming) under it.
        const auto who = After(a.id, "hb-person:");
        promoteArmed_.clear();
        promoteOpen_ = promoteOpen_ == who ? std::string() : who;
        if (!promoteOpen_.empty()) nav.Prefer("hb-promote:" + who);
        return true;
    }
    if (Starts(a.id, "hb-promote:")) {
        // The first press arms it; the second, on the same button, sends it.
        const auto who = After(a.id, "hb-promote:");
        if (promoteArmed_ != who) { promoteArmed_ = who; return true; }
        // A new streamer gets the lowest free table; Stop streaming removes theirs, whose queue goes back to table 1.
        const int table = StreamerTable(h, who), freeTable = FreeTable(h);
        if (table >= 0) DeskSend(v, event + "/streams/" + std::to_string(table), {{"streamer", nlohmann::json()}});
        else if (freeTable >= 0) DeskSend(v, event + "/streams/" + std::to_string(freeTable), {{"streamer", {{"discord", who}}}});
        promoteArmed_.clear(); promoteOpen_.clear(); hubReadAt_ = 0;
        nav.Prefer("hb-person:" + who);
        return true;
    }
    if (Starts(a.id, "hb-chat:")) {
        // An armed message is deleted by A; Y arms it (HubShortcut).
        const auto n = After(a.id, "hb-chat:");
        if (h.role == "organizer" && chatArmed_ == n) {
            DeskSend(v, event + "/chat/" + n, nlohmann::json::object());
            chatArmed_.clear(); hubReadAt_ = 0;
        }
        return true;
    }
    // The text row and the information rows have nothing more to do here.
    return true;
}

bool IdentityPanel::HubAccept(const MenuAction& a, const ShellView& v) {
    if (TableAdjust(a, v)) return true;
    if (a.kind != MenuAction::TextAccepted || a.id != "hb-chat-say") return false;
    const auto& h = v.identity.hub;
    // One line of at most 300 characters; the site says the same.
    std::string text = a.text;
    std::replace(text.begin(), text.end(), '\n', ' ');
    std::replace(text.begin(), text.end(), '\r', ' ');
    const auto begin = text.find_first_not_of(' '), end = text.find_last_not_of(' ');
    text = begin == std::string::npos ? std::string() : text.substr(begin, end - begin + 1);
    if (text.empty() || h.event.empty()) return true;
    if (Utf8Head(text, ChatMost) != text) { Say(loc::T("hub.chat_too_long"), Tone::Error); return true; }
    DeskSend(v, TournamentsPath + h.event + "/chat", {{"text", text}});
    hubReadAt_ = 0;
    return true;
}

bool IdentityPanel::HubShortcut(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    const auto& h = v.identity.hub;
    const std::string focus = nav.Focus();
    if (TableShortcut(a, v, focus)) return true;
    // Y on a message: an organizer arms its Delete, which A then confirms.
    if (a.delta == MenuInput::Options && Starts(focus, "hb-chat:") && h.role == "organizer") {
        const auto n = After(focus, "hb-chat:");
        chatArmed_ = chatArmed_ == n ? std::string() : n;
        return true;
    }
    // X on a set: a streamer watches it without putting it on their table.
    if (a.delta == MenuInput::Fighter && Starts(focus, "hb-set:") && h.role == "streamer") {
        if (const auto* s = desk_board::FindSet(h.sets, After(focus, "hb-set:")); s && !s->matchId.empty())
            HubWatch(v, h.event, s->id, s->matchId, h.myStream < 0 ? 0 : h.myStream);
        return true;
    }
    return Starts(focus, "hb-");
}

bool IdentityPanel::ReturnToHub(const ShellView& v, MenuNavigation& nav) {
    using netplay::tournament::Phase;
    const auto& t = v.tournament;
    // A set the player played ended, or the stream they followed has no next set.
    if (t.phase != hubPhase_) {
        if ((t.phase == Phase::Finished || t.phase == Phase::Failed) && netplay::tournament::PlayUnderWay(hubPhase_)) hubReturn_ = true;
        hubPhase_ = t.phase;
    }
    if (!t.watch.followEvent.empty()) hubFollowed_ = t.watch.followEvent;
    else if (!hubFollowed_.empty() && !netplay::tournament::WatchUnderWay(t.watch.phase)) { hubFollowed_.clear(); hubReturn_ = true; }
    if (!hubReturn_) return false;
    if (hubEvent_.empty() || nav.Screen() == HubScreenId) { hubReturn_ = false; return false; }
    // The post-match prompt and a match still on screen go first.
    if (nav.Screen() == "post-match" || nav.Mode() != MenuNavigation::Modal::None || v.session.room != netplay::RoomState::Idle) return false;
    hubReturn_ = false; hubReadAt_ = 0;
    nav.Home(); nav.Push("online"); nav.Push("tournament-matches"); nav.Push(HubScreenId);
    return true;
}
} }
