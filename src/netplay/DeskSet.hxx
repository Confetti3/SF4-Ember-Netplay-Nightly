#pragma once
// One set of a tournament as the desk and the hub show it (the helper's
// desk_read set shape). Split from IdentityView.hxx so the hub can use it.
#include <cstdint>
#include <string>
#include <vector>

namespace sf4e { namespace netplay {
struct DeskGame { std::string attempt, outcome, state; };
struct DeskSet {
    std::string id, roundLabel, state, matchId, revision;
    std::string players[2];
    int score[2] = {0, 0};
    int round = 0;
    bool held = false, scored = false;
    std::vector<DeskGame> games;
    // Where in its round, from 0 (-1 unknown); each player's seed (0 none),
    // check-in, whether they play without an Ember ID, and latest fighter code.
    int position = -1;
    int seeds[2] = {0, 0};
    bool checkedIn[2] = {false, false}, test[2] = {false, false};
    std::string characters[2];
    // Each game so far by the slot that won it, 2 for one in review.
    std::vector<int> results;
    // When both players were known (Unix seconds, 0 unknown); why it was given away.
    std::uint64_t openSince = 0;
    std::string forfeit;
    // The latest game's connection as the players' games measured it: relayed
    // on either side, and the longer round trip; 0 when no game said.
    unsigned linkRttMs = 0;
    bool linkRelayed = false;
    // Its match's next game is held on the bridge for the stream; the stream's
    // next set (held by itself), and when its hold lets go (Unix seconds, 0 none).
    bool startHeld = false, onDeck = false;
    std::uint64_t releaseAt = 0;
    // Both players are ready at their table right now, with no game of the
    // match it has now started; and when both were first ready in that match
    // (Unix seconds, 0 never), which staff are told once. Only staff get either.
    bool bothReady = false;
    std::uint64_t readyAt = 0;
    // Each side's Ember ID (empty while unknown), which a fix by hand names.
    std::string entries[2];
};
} }
