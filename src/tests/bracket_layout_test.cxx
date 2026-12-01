// The Bracket tab draws each set where the bracket site plays it
// (BracketLayout.hxx): a winner's line runs to the set the site puts them in.
// The site's own rules are server/bracket-site/src/bracket.ts (winnerTo); a
// bracket of eight players is checked here against them.
#include "../ui/BracketLayout.hxx"
#include "test_support.hxx"

#include <cstdio>
#include <utility>

using namespace sf4e::ui;

namespace {
void TestIds() {
    EXPECT(bracket::PositionOf("r1-1") == 0 && bracket::PositionOf("l4-3") == 2);
    EXPECT(bracket::PositionOf("r1") == -1 && bracket::PositionOf("x1-1") == -1 && bracket::PositionOf("r1-0") == -1);
}

// Eight players: three winners rounds, four losers rounds, then the grand final at 4 and its reset at 5.
void TestRounds() {
    EXPECT(bracket::WinnersRounds({1, 2, 3}, false) == 3);
    EXPECT(bracket::WinnersRounds({1, 2, 3, -1, -2, -3, -4, 4}, true) == 3);
    EXPECT(bracket::WinnersRounds({1, 2, 3, -1, -2, -3, -4, 4, 5}, true) == 3);
    // Two players play the final, then the grand final against its loser.
    EXPECT(bracket::WinnersRounds({1, 2}, true) == 1);
}

void TestWinnersGoOn() {
    using Slot = std::pair<int, int>;
    EXPECT(bracket::Next(1, 3, 3, false) == Slot(2, 1));
    EXPECT(!bracket::Next(3, 0, 3, false));
    EXPECT(bracket::Next(3, 0, 3, true) == Slot(4, 0));
    EXPECT(!bracket::Next(4, 0, 3, true) && !bracket::Next(5, 0, 3, true));
    // An odd losers round meets those dropping down; an even one halves.
    EXPECT(bracket::Next(-1, 1, 3, true) == Slot(-2, 1));
    EXPECT(bracket::Next(-2, 1, 3, true) == Slot(-3, 0));
    EXPECT(bracket::Next(-4, 0, 3, true) == Slot(4, 0));
}

// A set sits between the two it is fed from, and the grand final level with the winners final.
void TestPlaces() {
    const auto final = bracket::PlaceOf(3, 0, 3), semi = bracket::PlaceOf(2, 1, 3), first = bracket::PlaceOf(1, 3, 3);
    EXPECT(final.column == 2 && final.row == 1.5f && !final.losers);
    EXPECT(semi.row == 2.5f && first.row == 3.f);
    const auto grand = bracket::PlaceOf(4, 0, 3);
    EXPECT(grand.column == 3 && grand.row == final.row);
    const auto l1 = bracket::PlaceOf(-1, 1, 3), l2 = bracket::PlaceOf(-2, 1, 3), l3 = bracket::PlaceOf(-3, 0, 3);
    EXPECT(l1.losers && l1.column == 0 && l2.column == 1 && l1.row == l2.row);
    EXPECT(l3.row == (bracket::PlaceOf(-2, 0, 3).row + l2.row) / 2);
}
}

int main() {
    TestIds();
    TestRounds();
    TestWinnersGoOn();
    TestPlaces();
    if (TEST_FAILURES()) std::printf("%d failure(s)\n", TEST_FAILURES());
    else std::printf("BracketLayout tests passed\n");
    return TEST_EXIT_CODE();
}
