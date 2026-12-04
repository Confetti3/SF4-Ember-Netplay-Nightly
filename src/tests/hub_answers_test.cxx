// The tournament hub's read: the request the interface sends, and a sample
// answer folded into the view, then a second read whose chat adds to it.
#include "../session/IdentityEvents.hxx"
#include "../session/HubAnswers.hxx"
#include <nlohmann/json.hpp>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {
void Check(bool ok, const char* message) { if (!ok) throw std::runtime_error(message); }

void Request() {
    sf4e::netplay::IdentityRequest r; r.op = sf4e::netplay::IdentityOp::HubRead; r.bridge = "brg_1"; r.target = "larps"; r.command = "7";
    const auto body = nlohmann::json::parse(sf4e::session::BuildTournamentRequest(r));
    Check(body["op"] == "hub_read" && body["event"] == "larps" && body["since"] == 7, "hub_read request");
    r.target.clear(); r.command.clear();
    const auto list = nlohmann::json::parse(sf4e::session::BuildTournamentRequest(r));
    Check(!list.contains("event") && !list.contains("since"), "event list request");
}

nlohmann::json Answer(nlohmann::json data) {
    return {{"op", "hub_read"}, {"request_id", 3}, {"ok", true}, {"data", std::move(data)}};
}

void Answers() {
    sf4e::netplay::IdentityView view;
    sf4e::session::ApplyTournamentEvent(Answer({{"events", {{{"id", "larps"}, {"title", "LarpsCup"}, {"status", "live"}, {"role", "player"}}}}}), view);
    Check(view.hubEvents.size() == 1 && view.hubEvents[0].role == "player", "events");
    const auto hub = nlohmann::json::parse(R"({
        "event":"larps","role":"streamer","my_stream":1,"me":{"set":null,"match_id":null},
        "title":"LarpsCup","status":"live","format":"double","games_to_win":2,
        "sets":[{"id":"s5","round_label":"Winners SF","desk_state":"playing","match_id":"m5","players":["Ashgrove","Velvet"],"score":[1,1]}],
        "streams":[{"n":0,"set":"s5","queue":["s7"],"on_deck":"s7","streamer":null,"url":null},
                   {"n":1,"set":null,"queue":[],"on_deck":null,"streamer":{"discord":"42","name":"Minnow"},"url":null}],
        "archive_event":"LarpsCup",
        "chat":{"items":[{"n":1,"at":100,"discord":"9","name":"Kuro","text":"one sec"},{"n":2,"at":101,"discord":"42","name":"Minnow","text":"ready"}],"last":2,"removed":[]},
        "present":[{"discord":"42","name":"Minnow","role":"streamer"}],"entrants":[]})");
    sf4e::session::ApplyTournamentEvent(Answer(hub), view);
    const auto& h = view.hub;
    Check(h.event == "larps" && h.role == "streamer" && h.myStream == 1 && h.meSet.empty(), "header");
    Check(h.sets.size() == 1 && h.sets[0].score[1] == 1 && h.sets[0].players[0] == "Ashgrove", "sets");
    Check(h.streams.size() == 2 && h.Stream(1) && h.Stream(1)->streamerName == "Minnow" && h.Stream(0)->onDeck == "s7", "streams");
    Check(h.chat.size() == 2 && h.chatLast == 2 && h.archiveEvent == "LarpsCup", "chat");
    // A later read: one new message, the first one deleted.
    auto later = hub;
    later["chat"] = nlohmann::json::parse(R"({"items":[{"n":3,"at":102,"discord":"9","name":"Kuro","text":"gg"}],"last":3,"removed":[1]})");
    sf4e::session::ApplyTournamentEvent(Answer(later), view);
    Check(view.hub.chat.size() == 2 && view.hub.chat[0].n == 2 && view.hub.chat[1].text == "gg" && view.hub.chatLast == 3, "chat merge");
}
}

int main() {
    try {
        Request(); Answers();
        std::cout << "Hub answers passed.\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
