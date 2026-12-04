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
// A stream number 0 or 1 at `key`, else -1 (null or missing).
int StreamNumber(const json& object, const char* key) {
    const auto it = object.find(key);
    return it != object.end() && it->is_number_unsigned() && it->get<std::uint64_t>() <= 1 ? static_cast<int>(it->get<std::uint64_t>()) : -1;
}
const json& ListAt(const json& object, const char* key) {
    static const json empty = json::array();
    const auto it = object.find(key);
    return it != object.end() && it->is_array() ? *it : empty;
}
}

json BuildHubRead(const std::string& bridge, const std::string& event, std::uint64_t since) {
    json body = {{"op", "hub_read"}, {"bridge_id", bridge}};
    if (!event.empty()) {
        body["event"] = event;
        if (since) body["since"] = since;
    }
    return body;
}

std::vector<netplay::HubEventRow> DecodeHubEvents(const json& data) {
    std::vector<netplay::HubEventRow> events;
    for (const auto& e : ListAt(data, "events"))
        if (e.is_object() && events.size() < 32)
            events.push_back({Text(e, "id", 64), Text(e, "title", 64), Text(e, "status", 16), Text(e, "role", 16)});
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
    }
    hub.title = Text(data, "title", 64); hub.status = Text(data, "status", 16); hub.format = Text(data, "format", 16);
    hub.gamesToWin = static_cast<int>((std::min<std::uint64_t>)(Number(data, "games_to_win"), 9));
    for (const auto& set : ListAt(data, "sets"))
        if (set.is_object() && hub.sets.size() < 64) hub.sets.push_back(DecodeDeskSet(set));
    for (const auto& s : ListAt(data, "streams")) {
        if (!s.is_object() || hub.streams.size() >= 2) continue;
        netplay::HubStream stream;
        stream.n = (std::max)(0, StreamNumber(s, "n"));
        stream.set = Text(s, "set", 64); stream.onDeck = Text(s, "on_deck", 64); stream.url = Text(s, "url", 256);
        for (const auto& q : ListAt(s, "queue"))
            if (q.is_string() && stream.queue.size() < 8) stream.queue.push_back(Utf8Head(q.get<std::string>(), 64));
        if (const auto who = s.find("streamer"); who != s.end() && who->is_object()) {
            stream.streamerDiscord = Text(*who, "discord", 32); stream.streamerName = Text(*who, "name", 64);
        }
        hub.streams.push_back(std::move(stream));
    }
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
