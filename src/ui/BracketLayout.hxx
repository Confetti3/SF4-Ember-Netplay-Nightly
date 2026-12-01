#pragma once
// Where each set of a bracket sits on the Tournaments area's Bracket tab, and
// which set its winner goes on to, as the bracket site numbers them
// (server/bracket-site/src/bracket.ts): winners rounds 1 to `rounds`, losers
// rounds -1, -2, ..., the grand final `rounds + 1` and its reset `rounds + 2`.
// A set's ID is `r<round>-<position>`, or `l<round>-<position>` in the losers
// rounds, its position counted from 1.
#include <algorithm>
#include <cstdlib>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace sf4e { namespace ui { namespace bracket {
// The set's position in its round, from 0; -1 for an ID of another shape.
inline int PositionOf(const std::string& id) {
    const auto dash = id.find('-');
    if (id.size() < 4 || (id[0] != 'r' && id[0] != 'l') || dash == std::string::npos || dash + 1 >= id.size()) return -1;
    const int position = std::atoi(id.c_str() + dash + 1);
    return position > 0 ? position - 1 : -1;
}
// The winners rounds of a bracket whose sets play `rounds`: in double
// elimination the losers side has 2 * (rounds - 1) rounds, and above the
// winners final come the grand final and its reset.
inline int WinnersRounds(const std::vector<int>& rounds, bool doubleElimination) {
    int most = 0, least = 0;
    for (const int round : rounds) { most = (std::max)(most, round); least = (std::min)(least, round); }
    if (!doubleElimination) return most;
    if (least < 0) return -least / 2 + 1;
    // Two players: one winners round, then the grand final (and its reset).
    return most > 1 ? 1 : most;
}
// Where a set is drawn: its column within its side, the losers side under
// the winners, and its middle in rows of the first round's sets (a winners
// set of round r spans 2^(r-1) of them). The grand final and its reset are
// columns after the winners final, level with it.
struct Place { int column = 0; float row = 0; bool losers = false; };
inline Place PlaceOf(int round, int position, int rounds) {
    if (round > 0) return {round - 1, (position + .5f) * (1 << ((std::min)(round, rounds) - 1)) - .5f, false};
    // Losers round j holds half as many sets every two rounds.
    const int j = -round;
    return {j - 1, (position + .5f) * (1 << ((j + 1) >> 1)) - .5f, true};
}
// The round and position the winner of a set goes on to, or none for the last.
inline std::optional<std::pair<int, int>> Next(int round, int position, int rounds, bool doubleElimination) {
    if (round > 0 && round < rounds) return std::make_pair(round + 1, position >> 1);
    if (!doubleElimination || round > rounds) return std::nullopt;
    if (round == rounds || -round == 2 * (rounds - 1)) return std::make_pair(rounds + 1, 0);
    // An odd losers round meets the players dropping down from the winners, one to one.
    return std::make_pair(round - 1, -round % 2 ? position : position >> 1);
}
} } }
