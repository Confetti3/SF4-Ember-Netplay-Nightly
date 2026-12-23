#pragma once
// The tournament hub (the helper's hub_read): one place for everyone in an
// event. Its header, the event's stream tables (now, on deck and the queue
// of each), every set as the desk reads it, the asker's own set, the
// event chat and who looked at the hub lately. Each set still plays in its
// own set room; the hub only shows them and leads there.
#include "DeskSet.hxx"
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace netplay {
// One event the player is in (the hub_read answer without an event): its
// site ID, title, state and the player's role there (organizer, streamer or player).
// `stream`: the stream table a streamer runs there (0..3), -1 when the site does not say.
struct HubEventRow { std::string id, title, status, role; int stream = -1; };
// An item on a stream table: a live set (its set ID) or a replay of a decided
// set of the event ("replay:<set>" for all its games, "replay:<set>:<g>" for
// game g, 1-based). `token` is the string the site and the helper use.
struct HubItem {
    enum class Kind { None, Set, Replay };
    Kind kind = Kind::None;
    std::string token, set;
    // The replay's game, 1-based; 0 for all of them.
    int game = 0;
    bool Empty() const { return kind == Kind::None; }
};
namespace hub_item {
inline bool IdChar(char c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-'; }
inline bool SetId(const std::string& id) {
    if (id.empty() || id.size() > 64) return false;
    for (const char c : id) if (!IdChar(c)) return false;
    return true;
}
}
// The item a token names, or None when it is not one.
inline HubItem ParseHubItem(const std::string& token) {
    HubItem item;
    if (hub_item::SetId(token)) { item.kind = HubItem::Kind::Set; item.token = item.set = token; return item; }
    static constexpr char prefix[] = "replay:";
    if (token.compare(0, sizeof prefix - 1, prefix) != 0) return item;
    std::string rest = token.substr(sizeof prefix - 1);
    int game = 0;
    if (rest.size() > 2 && rest[rest.size() - 2] == ':' && rest.back() >= '1' && rest.back() <= '9') {
        game = rest.back() - '0';
        rest.resize(rest.size() - 2);
    }
    if (!hub_item::SetId(rest)) return item;
    item.kind = HubItem::Kind::Replay; item.token = token; item.set = rest; item.game = game;
    return item;
}
// The token of a replay of `set`: all its games (0) or game `game`.
inline std::string ReplayToken(const std::string& set, int game) {
    return "replay:" + set + (game > 0 ? ":" + std::to_string(game) : std::string());
}
// One stream table: n 0..3 on the wire, table n+1 in words. Table 1 is the
// organizer's; each promoted streamer adds one. Its current item, the item
// on deck and its queue, who streams it (empty: the organizers), its break
// between items, its own overlay link for OBS and its casters.
struct HubStream {
    int n = 0, table = 1;
    HubItem current, onDeck;
    std::vector<HubItem> queue;
    int breakSeconds = 60;
    std::string url, overlayUrl, streamerDiscord, streamerName;
    std::vector<std::string> casters;
    // The streamer also plays in the event: their own sets take their turn in this table's queue.
    bool streamerPlays = false;
    // Its streamer read the hub lately (table 1 always): false leaves its live sets waiting.
    bool streamerHere = true;
};
// Where a player's set stands at the stream tables (the site's seat): Play
// (go in now: on no table, on one now, or next in a queue, where the hold
// keeps it from starting), Wait (later in a table's queue), Done (decided).
// table 1..4 (0 none), n 0..3 (-1 none), place 0 on the table now, i+1 at
// queue index i (-1 none); releaseAt in Unix seconds, 0 none.
struct HubSeat {
    enum class State { None, Play, Wait, Done };
    State state = State::None;
    std::string event, set, matchId;
    int table = 0, n = -1, place = -1;
    bool held = false;
    std::uint64_t releaseAt = 0;
};
// A decided set of the event with its games in the replay archive.
struct HubReplay {
    std::string set, matchId, round;
    std::string players[2];
    int score[2]{};
    bool scored = false;
    int games = 0;
};
// One chat message: its number in the event, when (Unix seconds), and who.
struct HubChat {
    std::uint64_t n = 0, at = 0;
    std::string discord, name, text;
};
// Someone who looked at the hub in the last 90 seconds.
struct HubPerson { std::string discord, name, role; };
// An entrant as the organizer sees them, to promote to streamer.
struct HubEntrant {
    std::string discord, name, emberId;
    bool checkedIn = false;
};
struct Hub {
    // `role`: organizer, streamer, player or viewer; `myStream` the stream
    // table the asker runs (0..3, -1 none); `meSet`/`meMatch` their undecided set and its match.
    std::string event, role, title, status, format, archiveEvent, meSet, meMatch;
    // Where the asker's set stands at the stream tables.
    HubSeat meSeat;
    int gamesToWin = 0, myStream = -1, maxTables = 4;
    std::vector<DeskSet> sets;
    std::vector<HubStream> streams;
    // The event's decided sets with replays, the latest first.
    std::vector<HubReplay> replays;
    // The messages kept, oldest first, and the newest number heard.
    std::vector<HubChat> chat;
    std::uint64_t chatLast = 0;
    // The numbers of messages organizers deleted lately, as the last read said.
    std::vector<std::uint64_t> chatRemoved;
    std::vector<HubPerson> present;
    std::vector<HubEntrant> entrants;
    // The stream table `n` (0..3), or null when it does not exist.
    const HubStream* Stream(int n) const {
        for (const auto& s : streams) if (s.n == n) return &s;
        return nullptr;
    }
    // The stream table the asker runs, or null.
    const HubStream* Mine() const { return Stream(myStream); }
};
} }
