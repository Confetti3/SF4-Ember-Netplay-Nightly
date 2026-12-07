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
    // A match link's seat: the match ID only when no event is named.
    r.command = "emt_abc";
    const auto seat = nlohmann::json::parse(sf4e::session::BuildTournamentRequest(r));
    Check(seat["match_id"] == "emt_abc" && !seat.contains("event") && !seat.contains("since"), "seat request");
    Check(!sf4e::session::BuildHubRead("brg_1", "larps", 0, "emt_abc").contains("match_id"), "seat only without an event");
}

nlohmann::json Answer(nlohmann::json data);

// Seats as the helper maps them, a stream's streamer who plays too, and a link's answer in the view.
void Seats() {
    using State = sf4e::netplay::HubSeat::State;
    using sf4e::session::DecodeHubSeat;
    const auto wait = DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s7","match_id":"emt_7","table":2,"n":1,"place":2,"state":"wait","held":true,"release_at":1700000000})"));
    Check(wait.state == State::Wait && wait.table == 2 && wait.n == 1 && wait.place == 2 && wait.held && wait.releaseAt == 1700000000 && wait.matchId == "emt_7", "seat wait");
    const auto play = DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s7","match_id":null,"table":null,"n":null,"place":null,"state":"play","held":"yes"})"));
    Check(play.state == State::Play && play.table == 0 && play.n == -1 && play.place == -1 && !play.held && play.matchId.empty(), "seat play off the tables");
    Check(DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s7","state":"done"})")).state == State::Done, "seat done");
    Check(DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s7","state":"later"})")).state == State::None, "seat bad state");
    Check(DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s 7","state":"play"})")).state == State::None, "seat bad set");
    const auto far = DecodeHubSeat(nlohmann::json::parse(R"({"event":"larps","set":"s7","state":"wait","place":13,"table":5,"n":4})"));
    Check(far.state == State::Wait && far.place == -1 && far.table == 0 && far.n == -1, "seat out of range");
    const auto hub = sf4e::session::DecodeHub(nlohmann::json::parse(R"({"event":"larps","role":"streamer",
        "me":{"set":"s7","match_id":"emt_7","seat":{"event":"larps","set":"s7","table":2,"n":1,"place":3,"state":"wait"}},
        "streams":[{"n":1,"streamer":{"discord":"42","name":"Minnow","kind":"plays"},"streamer_here":false},{"n":2,"streamer":{"discord":"43","name":"Quill","kind":"odd"}}]})"));
    Check(hub.meSeat.state == State::Wait && hub.meSeat.place == 3, "me seat");
    Check(hub.streams.size() == 2 && hub.streams[0].streamerPlays && !hub.streams[1].streamerPlays, "streamer kind");
    Check(!hub.streams[0].streamerHere && hub.streams[1].streamerHere, "streamer here, true when missing");
    sf4e::netplay::IdentityView view;
    sf4e::session::ApplyTournamentEvent(Answer(nlohmann::json::parse(R"({"events":[],"match":"emt_7","seat":{"event":"larps","set":"s7","table":2,"n":1,"place":2,"state":"wait"}})")), view);
    Check(view.linkSeatMatch == "emt_7" && view.linkSeat.state == State::Wait && view.linkSeat.place == 2, "link seat");
    sf4e::session::ApplyTournamentEvent(Answer({{"events", nlohmann::json::array()}}), view);
    Check(view.linkSeatMatch == "emt_7", "an events read keeps the link seat");
}

nlohmann::json Answer(nlohmann::json data) {
    return {{"op", "hub_read"}, {"request_id", 3}, {"ok", true}, {"data", std::move(data)}};
}

void Answers() {
    sf4e::netplay::IdentityView view;
    sf4e::session::ApplyTournamentEvent(Answer({{"events", {{{"id", "larps"}, {"title", "LarpsCup"}, {"status", "live"}, {"role", "player"}}}}}), view);
    Check(view.hubEvents.size() == 1 && view.hubEvents[0].role == "player" && view.hubEvents[0].stream == -1, "events");
    // A streamer's table, when the site names it; anything else is not known.
    sf4e::session::ApplyTournamentEvent(Answer(nlohmann::json::parse(R"({"events":[{"id":"larps","title":"LarpsCup","status":"live","role":"streamer","stream":2},
        {"id":"odd","title":"Odd","status":"live","role":"streamer","stream":4}]})")), view);
    Check(view.hubEvents.size() == 2 && view.hubEvents[0].stream == 2 && view.hubEvents[1].stream == -1, "a streamer's table in the events");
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
    Check(h.streams.size() == 2 && h.Stream(1) && h.Stream(1)->streamerName == "Minnow" && h.Stream(0)->onDeck.set == "s7", "streams");
    Check(h.chat.size() == 2 && h.chatLast == 2 && h.archiveEvent == "LarpsCup", "chat");
    // A later read: one new message, the first one deleted.
    auto later = hub;
    later["chat"] = nlohmann::json::parse(R"({"items":[{"n":3,"at":102,"discord":"9","name":"Kuro","text":"gg"}],"last":3,"removed":[1]})");
    sf4e::session::ApplyTournamentEvent(Answer(later), view);
    Check(view.hub.chat.size() == 2 && view.hub.chat[0].n == 2 && view.hub.chat[1].text == "gg" && view.hub.chatLast == 3, "chat merge");
}

// Four stream tables: a replay item current and queued, a bad token dropped, the event's replays.
void Tables() {
    sf4e::netplay::IdentityView view;
    const auto hub = nlohmann::json::parse(R"J({
        "event":"larps","role":"streamer","my_stream":3,"max_tables":4,"sets":[],
        "streams":[{"n":0,"table":1,"set":"s5","queue":["s7","replay:s4","bad token!"],"on_deck":"s7","break_secs":30,
                    "overlay":"https://brackets.example/overlay/larps/scoreboard?stream=1","casters":["Tess"]},
                   {"n":1,"table":2,"set":"replay:s2:2","queue":[],"on_deck":null,"streamer":{"discord":"42","name":"Minnow"}},
                   {"n":2,"table":3,"set":null,"queue":[],"streamer":{"discord":"43","name":"Quill"},"overlay":"javascript:alert(1)"},
                   {"n":3,"table":4,"set":"s9","queue":[],"streamer":{"discord":"44","name":"Bram"}}],
        "replays":[{"set":"s4","match_id":"m4","round":"Winners QF","players":["Velvet","Daigo Fan"],"score":[2,1],"games":3},
                   {"set":"s2","match_id":"m2","round":"Winners QF","players":["Ashgrove","Okonomi"],"score":null,"games":2}],
        "chat":{"items":[],"last":0,"removed":[]},"present":[],"entrants":[]})J");
    sf4e::session::ApplyTournamentEvent(Answer(hub), view);
    const auto& h = view.hub;
    using Kind = sf4e::netplay::HubItem::Kind;
    Check(h.myStream == 3 && h.maxTables == 4 && h.streams.size() == 4 && h.Stream(3) && h.Stream(3)->table == 4, "four tables");
    const auto* first = h.Stream(0);
    Check(first->current.kind == Kind::Set && first->onDeck.set == "s7" && first->breakSeconds == 30 && first->casters.size() == 1, "table 1");
    Check(first->queue.size() == 2 && first->queue[1].kind == Kind::Replay && first->queue[1].set == "s4" && first->queue[1].game == 0, "table 1 queue");
    Check(first->overlayUrl == "https://brackets.example/overlay/larps/scoreboard?stream=1" && h.Stream(2)->overlayUrl.empty(), "overlay links");
    const auto* second = h.Stream(1);
    Check(second->current.kind == Kind::Replay && second->current.set == "s2" && second->current.game == 2 && second->breakSeconds == 60, "replay item");
    Check(h.replays.size() == 2 && h.replays[0].matchId == "m4" && h.replays[0].scored && h.replays[0].score[0] == 2 && h.replays[1].games == 2 && !h.replays[1].scored, "replays");
    Check(sf4e::netplay::ParseHubItem("replay:s2:0").Empty() && sf4e::netplay::ReplayToken("s4", 3) == "replay:s4:3", "tokens");
}
}

int main() {
    try {
        Request(); Answers(); Tables(); Seats();
        std::cout << "Hub answers passed.\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
