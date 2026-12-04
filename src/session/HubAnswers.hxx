#pragma once
// The helper's hub_read: the request, and its two answers (the events the
// player is in, or one event's hub). Decoded field by field like the desk's
// reads: a field that is missing or of another type keeps its default, and
// lists are kept to the helper's limits.
#include "../netplay/TournamentHub.hxx"
#include <nlohmann/json.hpp>
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace session {
// {"op":"hub_read","bridge_id",...}: with `event` one event's hub, its chat
// after message `since`; without, the events the player is in, and with
// `match` (an emt_ ID) also where that match's set stands (its seat).
nlohmann::json BuildHubRead(const std::string& bridge, const std::string& event, std::uint64_t since, const std::string& match = {});
// A seat ({"event","set","match_id","table","n","place","state","held","release_at"}):
// a state other than play, wait or done, or an event or set that is no ID, is no seat (None).
netplay::HubSeat DecodeHubSeat(const nlohmann::json& seat);
// The answer without an event: {"events":[{"id","title","status","role"}]}.
std::vector<netplay::HubEventRow> DecodeHubEvents(const nlohmann::json& data);
// The answer with an event. An answer without an event ID decodes to an empty hub.
netplay::Hub DecodeHub(const nlohmann::json& data);
// Takes a fresh read into the hub held: for the same event the chat heard
// so far is kept and the new messages added after it, the deleted ones
// dropped; another event replaces it whole. An empty read changes nothing.
void MergeHub(netplay::Hub& held, netplay::Hub fresh);
// The most chat messages kept.
constexpr std::size_t HubChatKept = 60;
} }
