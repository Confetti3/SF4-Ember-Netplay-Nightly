#include "HubAnswers.hxx"
#include "IdentityEvents.hxx"
#include "../common/Utf8Text.hxx"
#include <algorithm>

namespace sf4e { namespace session {
namespace {
using nlohmann::json;
std::string Text(const json& object, const char* key, std::size_t limit) {
    const auto it = object.find(key);
    return it == object.end() || !it->is_string() ? std::string() : Utf8Head(it->get_ref<const std::string&>(), limit);
}
std::uint64_t Number(const json& object, const char* key) {
    const auto it = object.find(key);
    return it != object.end() && it->is_number_unsigned() ? it->get<std::uint64_t>() : 0;
}
const json& ListAt(const json& object, const char* key) {
    static const json empty = json::array();
    const auto it = object.find(key);
    return it != object.end() && it->is_array() ? *it : empty;
}
// A stream table number 0..3 at `key`, else -1 (null or missing).
int StreamNumber(const json& object, const char* key) {
    const auto it = object.find(key);
    return it != object.end() && it->is_number_unsigned() && it->get<std::uint64_t>() <= 3 ? static_cast<int>(it->get<std::uint64_t>()) : -1;
}
// The item token at `key` (a live set or a replay), None when missing or not a token.
netplay::HubItem Item(const json& object, const char* key) {
    const auto it = object.find(key);
    return it == object.end() || !it->is_string() ? netplay::HubItem{} : netplay::ParseHubItem(it->get_ref<const std::string&>());
}
// A small count at `key`, at most `most`; `otherwise` when missing.
int Count(const json& object, const char* key, int most, int otherwise) {
    const auto it = object.find(key);
    return it != object.end() && it->is_number_unsigned() ? static_cast<int>((std::min<std::uint64_t>)(it->get<std::uint64_t>(), most)) : otherwise;
}
netplay::HubStream DecodeStream(const json& s) {
    netplay::HubStream stream;
    stream.n = (std::max)(0, StreamNumber(s, "n"));
    stream.table = stream.n + 1;
    stream.current = Item(s, "set"); stream.onDeck = Item(s, "on_deck");
    stream.url = Text(s, "url", 256);
    stream.breakSeconds = Count(s, "break_secs", 600, 60);
    // The overlay link for OBS: the helper's absolute address of the site's overlay page, nothing else.
    if (const auto overlay = Text(s, "overlay", 300); overlay.compare(0, 8, "https://") == 0 || overlay.compare(0, 7, "http://") == 0)
        if (overlay.find_first_of(" \t\r\n") == std::string::npos) stream.overlayUrl = overlay;
    for (const auto& q : ListAt(s, "queue"))
        if (q.is_string() && stream.queue.size() < 12)
            if (auto item = netplay::ParseHubItem(q.get<std::string>()); !item.Empty()) stream.queue.push_back(std::move(item));
    for (const auto& c : ListAt(s, "casters"))
        if (c.is_string() && stream.casters.size() < 4) stream.casters.push_back(Utf8Head(c.get<std::string>(), 40));
    if (const auto who = s.find("streamer"); who != s.end() && who->is_object()) {
        stream.streamerDiscord = Text(*who, "discord", 32); stream.streamerName = Text(*who, "name", 64);
        stream.streamerPlays = Text(*who, "kind", 16) == "plays";
    }
    // Missing (an older helper): the streamer counts as there.
    const auto here = s.find("streamer_here");
    stream.streamerHere = here == s.end() || !here->is_boolean() || here->get<bool>();
    return stream;
}
netplay::HubReplay DecodeReplay(const json& r) {
    netplay::HubReplay replay;
    replay.set = Text(r, "set", 64); replay.matchId = Text(r, "match_id", 64);
    replay.round = Text(r, "round", 64);
    if (replay.round.empty()) replay.round = Text(r, "round_label", 64);
    const auto& players = ListAt(r, "players");
    for (std::size_t i = 0; i < 2 && i < players.size(); ++i)
        if (players[i].is_string()) replay.players[i] = Utf8Head(players[i].get<std::string>(), 64);
    const auto& score = ListAt(r, "score");
    if (score.size() == 2 && score[0].is_number_unsigned() && score[1].is_number_unsigned()) {
        replay.score[0] = static_cast<int>((std::min<std::uint64_t>)(score[0].get<std::uint64_t>(), 99));
        replay.score[1] = static_cast<int>((std::min<std::uint64_t>)(score[1].get<std::uint64_t>(), 99));
        replay.scored = true;
    }
    replay.games = Count(r, "games", 9, 0);
    return replay;
}
}

json BuildHubRead(const std::string& bridge, const std::string& event, std::uint64_t since, const std::string& match) {
    json body = {{"op", "hub_read"}, {"bridge_id", bridge}};
    if (!event.empty()) {
        body["event"] = event;
        if (since) body["since"] = since;
    } else if (!match.empty()) {
        body["match_id"] = match;
    }
    return body;
}

netplay::HubSeat DecodeHubSeat(const json& data) {
    netplay::HubSeat seat;
    if (!data.is_object()) return seat;
    const auto state = Text(data, "state", 8);
    using State = netplay::HubSeat::State;
    const State s = state == "play" ? State::Play : state == "wait" ? State::Wait : state == "done" ? State::Done : State::None;
    seat.event = Text(data, "event", 64); seat.set = Text(data, "set", 64);
    if (s == State::None || !netplay::hub_item::SetId(seat.event) || !netplay::hub_item::SetId(seat.set)) return {};
    seat.state = s;
    seat.matchId = Text(data, "match_id", 64);
    const auto table = Count(data, "table", 99, 0);
    seat.table = table >= 1 && table <= 4 ? table : 0;
    seat.n = StreamNumber(data, "n");
    const auto place = Count(data, "place", 99, -1);
    seat.place = place <= 12 ? place : -1;
    const auto held = data.find("held");
    seat.held = held != data.end() && held->is_boolean() && held->get<bool>();
    seat.releaseAt = Number(data, "release_at");
    return seat;
}

std::vector<netplay::HubEventRow> DecodeHubEvents(const json& data) {
    std::vector<netplay::HubEventRow> events;
    for (const auto& e : ListAt(data, "events"))
        if (e.is_object() && events.size() < 32)
            events.push_back({Text(e, "id", 64), Text(e, "title", 64), Text(e, "status", 16), Text(e, "role", 16), StreamNumber(e, "stream")});
    return events;
}

netplay::Hub DecodeHub(const json& data) {
    netplay::Hub hub;
    if (!data.is_object()) return hub;
    hub.event = Text(data, "event", 64);
    hub.role = Text(data, "role", 16);
    hub.myStream = StreamNumber(data, "my_stream");
    if (const auto me = data.find("me"); me != data.end() && me->is_object()) {
        hub.meSet = Text(*me, "set", 64); hub.meMatch = Text(*me, "match_id", 64);
        if (const auto seat = me->find("seat"); seat != me->end()) hub.meSeat = DecodeHubSeat(*seat);
    }
    hub.title = Text(data, "title", 64); hub.status = Text(data, "status", 16); hub.format = Text(data, "format", 16);
    hub.gamesToWin = static_cast<int>((std::min<std::uint64_t>)(Number(data, "games_to_win"), 9));
    for (const auto& set : ListAt(data, "sets"))
        if (set.is_object() && hub.sets.size() < 64) hub.sets.push_back(DecodeDeskSet(set));
    for (const auto& s : ListAt(data, "streams"))
        if (s.is_object() && hub.streams.size() < 4) hub.streams.push_back(DecodeStream(s));
    hub.maxTables = (std::max)(1, Count(data, "max_tables", 4, 4));
    for (const auto& r : ListAt(data, "replays"))
        if (r.is_object() && hub.replays.size() < 24)
            if (auto replay = DecodeReplay(r); netplay::hub_item::SetId(replay.set)) hub.replays.push_back(std::move(replay));
    hub.archiveEvent = Text(data, "archive_event", 100);
    if (const auto chat = data.find("chat"); chat != data.end() && chat->is_object()) {
        for (const auto& m : ListAt(*chat, "items"))
            if (m.is_object() && hub.chat.size() < HubChatKept)
                hub.chat.push_back({Number(m, "n"), Number(m, "at"), Text(m, "discord", 32), Text(m, "name", 64), Text(m, "text", 300)});
        hub.chatLast = Number(*chat, "last");
        for (const auto& n : ListAt(*chat, "removed"))
            if (n.is_number_unsigned() && hub.chatRemoved.size() < 200) hub.chatRemoved.push_back(n.get<std::uint64_t>());
    }
    for (const auto& p : ListAt(data, "present"))
        if (p.is_object() && hub.present.size() < 32)
            hub.present.push_back({Text(p, "discord", 32), Text(p, "name", 64), Text(p, "role", 16)});
    for (const auto& e : ListAt(data, "entrants"))
        if (e.is_object() && hub.entrants.size() < 64) {
            netplay::HubEntrant entrant{Text(e, "discord", 32), Text(e, "name", 64), Text(e, "ember_id", 64)};
            const auto in = e.find("checked_in");
            entrant.checkedIn = in != e.end() && in->is_boolean() && in->get<bool>();
            hub.entrants.push_back(std::move(entrant));
        }
    return hub;
}

void MergeHub(netplay::Hub& held, netplay::Hub fresh) {
    if (fresh.event.empty()) return;
    std::vector<netplay::HubChat> chat;
    std::uint64_t last = fresh.chatLast;
    if (fresh.event == held.event) {
        chat = std::move(held.chat);
        last = (std::max)(last, held.chatLast);
        for (auto& m : fresh.chat)
            if (chat.empty() || m.n > chat.back().n) chat.push_back(std::move(m));
    } else {
        chat = std::move(fresh.chat);
    }
    const auto& removed = fresh.chatRemoved;
    chat.erase(std::remove_if(chat.begin(), chat.end(), [&](const netplay::HubChat& m) {
        return std::find(removed.begin(), removed.end(), m.n) != removed.end();
    }), chat.end());
    if (chat.size() > HubChatKept) chat.erase(chat.begin(), chat.end() - static_cast<std::ptrdiff_t>(HubChatKept));
    for (const auto& m : chat) last = (std::max)(last, m.n);
    fresh.chat = std::move(chat);
    fresh.chatLast = last;
    held = std::move(fresh);
}
} }
