#pragma once
// The tournament hub (the helper's hub_read): one place for everyone in an
// event. Its header, the event's streams (now on stream, on deck and the
// queue of each), every set as the desk reads it, the asker's own set, the
// event chat and who looked at the hub lately. Each set still plays in its
// own set room; the hub only shows them and leads there.
#include "DeskSet.hxx"
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace netplay {
// One event the player is in (the hub_read answer without an event): its
// site ID, title, state and the player's role there (organizer, streamer or player).
struct HubEventRow { std::string id, title, status, role; };
// One of the event's streams: 0 the organizer's, 1 the second streamer's.
// Its set, the set on deck, its queue and who streams it (empty: the organizers).
struct HubStream {
    int n = 0;
    std::string set, onDeck, url, streamerDiscord, streamerName;
    std::vector<std::string> queue;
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
    // `role`: organizer, streamer, player or viewer; `myStream` the stream the
    // asker runs (-1 none); `meSet`/`meMatch` their undecided set and its match.
    std::string event, role, title, status, format, archiveEvent, meSet, meMatch;
    int gamesToWin = 0, myStream = -1;
    std::vector<DeskSet> sets;
    std::vector<HubStream> streams;
    // The messages kept, oldest first, and the newest number heard.
    std::vector<HubChat> chat;
    std::uint64_t chatLast = 0;
    // The numbers of messages organizers deleted lately, as the last read said.
    std::vector<std::uint64_t> chatRemoved;
    std::vector<HubPerson> present;
    std::vector<HubEntrant> entrants;
    // The stream `n`, or null.
    const HubStream* Stream(int n) const {
        for (const auto& s : streams) if (s.n == n) return &s;
        return nullptr;
    }
};
} }
