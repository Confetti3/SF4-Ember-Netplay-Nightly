// The tournament hub's rows and presses (TournamentHubScreen draws them):
// one place for everyone in an event. Each set still plays in its own set
// room; the hub shows every set as a card, the event's two streams, the
// event chat and who is around, and leads the player to their set room with
// one press. A streamer shows a set on their stream from its card; an
// organizer has the desk in place (IdentityDesk.cxx), promotes a player to
// Streamer 2 on their People row and deletes chat messages. Everything is
// changed in place on the cards and rows: no list screens of its own.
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
// The stream a set is on now (-1 none), and the stream it is on deck for.
int OnStream(const netplay::Hub& h, const std::string& set) {
    for (const auto& s : h.streams) if (!set.empty() && s.set == set) return s.n;
    return -1;
}
int OnDeck(const netplay::Hub& h, const std::string& set) {
    for (const auto& s : h.streams) if (!set.empty() && s.onDeck == set) return s.n;
    return -1;
}
// Which column a hub row is drawn in: 0 the player's set and the people, 1
// the sets (or, beside an organizer's desk, the streams), 2 the chat and,
// for everyone else, the streams.
int HubColumn(const std::string& id, bool organizer) {
    if (id == "hb-myset" || Starts(id, "hb-person:") || Starts(id, "hb-promote:")) return 0;
    if (Starts(id, "hb-set:")) return 1;
    if (Starts(id, "hb-chat")) return 2;
    return organizer ? 1 : 2;
}
// Who someone is in the event, in words.
std::string RoleWord(const std::string& role) {
    if (role == "organizer") return loc::T("hub.role_organizer");
    if (role == "streamer") return loc::Tf("hub.role_streamer", 2);
    return loc::T("hub.role_player");
}
}

void IdentityPanel::OpenHub(const std::string& event, MenuNavigation& nav) {
    if (event.empty()) return;
    if (event != hubEvent_) { promoteOpen_.clear(); promoteArmed_.clear(); chatArmed_.clear(); }
    hubEvent_ = event; hubReadAt_ = 0; hubFailed_ = false;
    nav.Push(HubScreenId);
}

void IdentityPanel::HubPoll(const ShellView& v, const std::string& screen) {
    if (sent_ || !queue_.empty()) return;
    const auto* ember = EmberBridge(v);
    if (!ember || v.identity.state != "ready") return;
    IdentityRequest read; read.op = IdentityOp::HubRead; read.bridge = ember->id;
    if (screen == HubScreenId && !hubEvent_.empty() && now_ >= hubReadAt_) {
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
        auto row = Row("hb-event:" + e.id, loc::Tf("tournaments.hub_card", e.title), RoleWord(e.role));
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
    const std::size_t deskRows = rows.size();
    // The player's own set first: one press to its set room. An organizer who plays has the desk's My set.
    if (const auto* mine = h.meSet.empty() || organizer ? nullptr : desk_board::FindSet(h.sets, h.meSet)) {
        auto row = Row("hb-myset", loc::T("hub.go_to_set_room"), Versus(*mine) + "\n" + mine->roundLabel, !h.meMatch.empty());
        row.value = Score(*mine); row.userText = true; row.group = loc::T("hub.my_set");
        rows.push_back(std::move(row));
    } else if (h.role == "player") {
        rows.push_back(InfoRow("hb-noset", loc::T("hub.my_set"), {}, loc::T("hub.no_set")));
    }
    if (organizer) {
        // The organizer's desk, in place: its needs, live sets, what to call next and the stream.
        std::string deskTitle;
        DeskRows(v, "desk-event", rows, deskTitle);
        // A set card open in place: only its own rows, the hub drawn still under it.
        if (!deskOpen_.empty()) return;
    } else {
        // Every set as a card: undecided first, grouped by where it is played, then the last decided.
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
                // A streamer shows a set under way on their stream; for anyone else a card informs.
                const bool played = !s.matchId.empty() && s.state != "done";
                if (streamer && played) row.hint = loc::T("hub.show_on_stream");
                else row.info = true;
                rows.push_back(std::move(row));
            }
    }
    // The streams: who streams each, the set on it and the set on deck.
    for (const auto& stream : h.streams) {
        const auto* now = desk_board::FindSet(h.sets, stream.set);
        const auto* deck = desk_board::FindSet(h.sets, stream.onDeck);
        std::string detail = now ? loc::T("hub.on_stream") + std::string(": ") + Versus(*now) : std::string(loc::T("hub.no_stream_set"));
        if (deck) detail += "\n" + std::string(loc::T("hub.on_deck")) + ": " + Versus(*deck);
        auto row = InfoRow("hb-stream:" + std::to_string(stream.n), loc::Tf("hub.stream_n", stream.n + 1),
            stream.streamerName.empty() ? std::string(loc::T("hub.role_organizer")) : stream.streamerName, detail);
        row.userText = true; row.group = loc::T("hub.streams");
        rows.push_back(std::move(row));
        // The desk has Go now for the first stream; the second's is here.
        if (organizer && stream.n == 1 && deck) {
            rows.push_back(Row("hb-go-now:1", loc::T("hub.go_now"), Versus(*deck)));
            rows.back().group = loc::T("hub.streams"); rows.back().userText = true;
        }
    }
    if (streamer || organizer) {
        rows.push_back(Row("hb-replays", loc::T("hub.replays"), h.archiveEvent, !h.archiveEvent.empty()));
        rows.back().group = loc::T("hub.streams");
    }
    // People: an organizer's entrants (each can be made Streamer 2 in place), and who else is in the hub.
    const auto* second = h.Stream(1);
    const auto person = [&](const std::string& discord, const std::string& name, std::string value) {
        if (discord.empty()) return;
        if (std::any_of(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == "hb-person:" + discord; })) return;
        const bool isStreamer = second && second->streamerDiscord == discord;
        if (isStreamer) value = loc::Tf("hub.role_streamer", 2);
        auto row = organizer ? Row("hb-person:" + discord, Name(name), RoleWord(isStreamer ? "streamer" : "player"))
                             : InfoRow("hb-person:" + discord, Name(name), {}, {});
        row.value = std::move(value); row.userText = true; row.group = loc::T("hub.people"); row.valueHighlighted = isStreamer;
        rows.push_back(std::move(row));
        if (!organizer || promoteOpen_ != discord) return;
        const bool armed = promoteArmed_ == discord;
        auto promote = Row("hb-promote:" + discord,
            armed ? loc::Tf("hub.confirm_streamer", Name(name)) : std::string(loc::T(isStreamer ? "hub.remove_streamer" : "hub.make_streamer")),
            loc::T("hub.make_streamer"));
        promote.valueHighlighted = armed; promote.group = loc::T("hub.people");
        rows.push_back(std::move(promote));
    };
    if (organizer)
        for (const auto& e : h.entrants) person(e.discord, e.name, e.checkedIn ? std::string() : std::string(loc::T("desk.need.not_checked_in")));
    for (const auto& p : h.present) person(p.discord, p.name, RoleWord(p.role));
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
    for (std::size_t i = deskRows; i < rows.size(); ++i) {
        const auto& e = rows[i];
        if (!Starts(e.id, "hb-") || e.info) continue;
        if (auto& f = first[HubColumn(e.id, organizer)]; f.empty()) f = e.id;
    }
    for (std::size_t i = deskRows; i < rows.size(); ++i) {
        auto& e = rows[i];
        if (!Starts(e.id, "hb-")) continue;
        const int column = HubColumn(e.id, organizer);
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
        // A streamer's A: the set goes on their stream, and they watch it, following that stream.
        const auto* s = desk_board::FindSet(h.sets, After(a.id, "hb-set:"));
        if (!s || h.role != "streamer" || h.myStream < 0 || s->matchId.empty()) return true;
        DeskSend(v, event + "/streams/" + std::to_string(h.myStream), {{"set", s->id}});
        HubWatch(v, h.event, s->id, s->matchId, h.myStream);
        hubReadAt_ = 0;
        return true;
    }
    if (Starts(a.id, "hb-go-now:")) {
        const auto* stream = h.Stream(std::atoi(After(a.id, "hb-go-now:").c_str()));
        if (stream && !stream->onDeck.empty()) DeskSend(v, event + "/sets/" + stream->onDeck + "/hold", {{"held", false}});
        hubReadAt_ = 0;
        return true;
    }
    if (Starts(a.id, "hb-person:")) {
        // A person's row opens in place, with Make streamer 2 (or Remove) under it.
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
        const auto* second = h.Stream(1);
        const bool remove = second && second->streamerDiscord == who;
        DeskSend(v, event + "/streams/1", {{"streamer", remove ? nlohmann::json() : nlohmann::json(who)}});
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
    // The text row and the information rows have nothing more to do here; Replays is the shell's.
    return a.id != "hb-replays";
}

bool IdentityPanel::HubAccept(const MenuAction& a, const ShellView& v) {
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
    // Y on a message: an organizer arms its Delete, which A then confirms.
    if (a.delta == MenuInput::Options && Starts(focus, "hb-chat:") && h.role == "organizer") {
        const auto n = After(focus, "hb-chat:");
        chatArmed_ = chatArmed_ == n ? std::string() : n;
        return true;
    }
    // X on a set: a streamer watches it without putting it on their stream.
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
