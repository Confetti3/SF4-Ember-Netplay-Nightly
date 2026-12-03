// My matches as data (TournamentMatchesView.hxx).
#include "TournamentMatchesView.hxx"
#include "../common/Localization.hxx"

namespace sf4e { namespace ui { namespace tournament_matches {
using netplay::tournament::Phase;

Flow FlowOf(Phase phase, bool waitingForOpponent, netplay::tournament::RoomStep step) {
    using netplay::tournament::RoomStep;
    // While a match is under way the runtime's room step knows best who opens the room.
    if (netplay::tournament::PlayUnderWay(phase)) {
        switch (step) {
        case RoomStep::WaitingForHost: return Flow::WaitingForRoom;
        case RoomStep::Hosting: return Flow::Hosting;
        case RoomStep::Joining: return Flow::Joining;
        case RoomStep::Replacing: return Flow::Replacing;
        case RoomStep::InRoom: return Flow::InRoom;
        case RoomStep::None: break;
        }
    }
    switch (phase) {
    // Claiming covers both asking and, once the bridge says the opponent holds
    // the room's lease, waiting for their game to open it.
    case Phase::Claiming: return waitingForOpponent ? Flow::WaitingForRoom : Flow::Asking;
    case Phase::Opening: return Flow::Opening;
    case Phase::InRoom: return Flow::InRoom;
    case Phase::Failed: return Flow::Failed;
    case Phase::Finished: return Flow::Finished;
    case Phase::Idle: break;
    }
    return Flow::None;
}

Opponent OpponentOf(const netplay::tournament::Assignment& match, Flow flow, bool waitingForOpponent) {
    // This PC's own play knows best: in the room, the opponent is there unless it waits for them.
    if (flow == Flow::InRoom) return waitingForOpponent ? Opponent::NotYet : Opponent::Here;
    if (flow == Flow::WaitingForRoom) return Opponent::NotYet;
    if (match.state == "running") return Opponent::Playing;
    // Claimed, published or between games while this PC is not there: the other fighter is.
    if (flow == Flow::None && (match.state == "provisioning" || match.state == "ready" || match.state == "between_games")) return Opponent::Waiting;
    if (match.state == "awaiting_players") return Opponent::NotYet;
    return Opponent::Unknown;
}

Sorted SortMatches(const std::vector<netplay::tournament::Assignment>& items, std::uint64_t unixNow, const std::string& current) {
    Sorted sorted;
    for (std::size_t i = 0; i < items.size(); ++i) {
        const auto& match = items[i];
        if (!current.empty() && match.matchId == current) {
            sorted.now.insert(sorted.now.begin(), i);
            continue;
        }
        const bool live = match.state == "running" || match.state == "awaiting_reports" || match.state == "needs_review";
        if (match.Finished() || match.ExpiredBy(unixNow)) sorted.done.push_back(i);
        else if (match.Playable(unixNow) || (live && match.PlayedInEmber())) sorted.now.push_back(i);
        else sorted.coming.push_back(i);
    }
    return sorted;
}

std::vector<std::size_t> ReadyToTell(const std::vector<netplay::tournament::Assignment>& items, std::uint64_t unixNow, const std::string& current) {
    std::vector<std::size_t> ready;
    for (std::size_t i = 0; i < items.size(); ++i)
        if (items[i].Playable(unixNow) && (current.empty() || items[i].matchId != current)) ready.push_back(i);
    return ready;
}

bool OwnMatch(const std::string& matchId, const std::vector<netplay::tournament::Assignment>& mine, const std::string& roomMatch,
    const std::string& playing) {
    if (matchId.empty()) return false;
    if (matchId == roomMatch || matchId == playing) return true;
    for (const auto& match : mine) if (match.matchId == matchId) return true;
    return false;
}

OpponentLabel OpponentLabelOf(const netplay::tournament::Assignment& match) {
    if (!match.opponentName.empty()) return {match.opponentName, true};
    return {match.opponentFingerprint.empty() ? std::string("?") : match.opponentFingerprint, false};
}

std::string VersusLine(const netplay::tournament::Assignment& match) {
    const std::string round = match.roundLabel.empty() ? std::string(loc::T("tournament.match")) : match.roundLabel;
    return round + " " + loc::T("tournament.versus") + " " + OpponentLabelOf(match).text;
}

std::string EventLine(const netplay::tournament::Assignment& match) {
    std::string line = match.eventName;
    if (!match.organizerName.empty()) line += (line.empty() ? "" : " \xC2\xB7 ") + loc::Tf("tournament.organized_by", match.organizerName);
    return line;
}

std::string RetryLine(const netplay::tournament::Status& status) {
    if (!netplay::tournament::PlayUnderWay(status.phase) || status.failedOpens == 0) return {};
    const unsigned tries = status.failedOpens, most = netplay::tournament::MaxFailedOpens;
    return loc::Tf("tournament.flow.retrying", tries, most);
}

} } }
