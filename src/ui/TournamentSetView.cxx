// The set screen's rules (TournamentSetView.hxx): its state, bands and games
// from the room, the match being played and what this PC saw of the set.
#include "TournamentSetView.hxx"
#include <algorithm>

namespace sf4e { namespace ui { namespace tournament_set {
namespace {
const room::Member* BoundMember(const room::Snapshot& room, int slot) {
    const auto& endpoint = room.tournament.fighters[static_cast<std::size_t>(slot)].endpoint;
    for (const auto& member : room.members)
        if (!endpoint.empty() && member.connection.user == endpoint) return &member;
    return nullptr;
}
bool GameOn(const room::Table& table) {
    return table.phase == room::TablePhase::Playing || table.phase == room::TablePhase::Paused;
}
unsigned Sum(const std::array<std::uint32_t, 2>& score) { return score[0] + score[1]; }
}

void SetHistory::Restart(const room::Snapshot& room) {
    const auto& table = room.tables[room::TournamentTable];
    matchId_ = room.tournament.matchId;
    score_ = {table.score[0], table.score[1]};
    before_ = Sum(score_);
    games_.clear();
    playing_ = 0;
    starting_ = {};
}

void SetHistory::Observe(const room::Snapshot& room, const PingNow& ping) {
    // A room on its way (no snapshot yet, or no binding) keeps what was seen.
    if (!room.roomEpoch || !room.tournament.Active()) return;
    if (room.tournament.matchId != matchId_) Restart(room);
    const auto& table = room.tables[room::TournamentTable];
    // The ping before a game: the helper measures nothing during one.
    if (!GameOn(table) && (ping.route == Route::Direct || ping.route == Route::Relayed)) lastPing_ = ping;
    if (GameOn(table) && table.matchGeneration != playing_) {
        playing_ = table.matchGeneration;
        starting_ = {};
        starting_.ping = lastPing_;
        for (int slot = 0; slot < 2; ++slot)
            if (const auto* member = BoundMember(room, slot)) starting_.fighters[static_cast<std::size_t>(slot)] = member->fighter;
    }
    const std::array<std::uint32_t, 2> now = {table.score[0], table.score[1]};
    if (now == score_) return;
    // One more win for one slot is the game that just ended. Anything else
    // (an organizer's correction, a step this PC missed) starts the count
    // again from the score as it stands.
    const bool one = Sum(now) == Sum(score_) + 1 && now[0] >= score_[0] && now[1] >= score_[1];
    if (!one) {
        score_ = now;
        before_ = Sum(now);
        games_.clear();
        return;
    }
    PlayedGame game = starting_;
    game.winnerSlot = now[0] > score_[0] ? 0 : 1;
    games_.push_back(game);
    score_ = now;
    starting_ = {};
}

bool BoundFighter(const room::Snapshot& room) {
    if (!room.roomEpoch || !room.tournament.Active()) return false;
    const auto* local = room::FindMember(room, room.localMember);
    // A member with no endpoint is not a fighter, whatever an unfilled binding names.
    return local && !local->connection.user.empty() && room.tournament.SlotOf(local->connection.user) >= 0;
}

SetView DescribeSet(const SetInputs& in) {
    SetView view;
    if (!in.room) return view;
    const auto& room = *in.room;
    // A match whose room has no binding yet is being seated.
    const bool unbound = room.roomEpoch && !room.tournament.Active() && netplay::tournament::PlayUnderWay(in.phase);
    if (!BoundFighter(room) && !unbound) return view;
    view.shown = true;
    view.bound = !unbound;
    if (unbound) {
        view.fighterOpen = true;
        view.games.push_back({1, GameKind::Next});
        return view;
    }
    const auto* local = room::FindMember(room, room.localMember);
    view.localSlot = room.tournament.SlotOf(local->connection.user);
    for (int slot = 0; slot < 2; ++slot)
        if (const auto* member = BoundMember(room, slot)) view.members[static_cast<std::size_t>(slot)] = member->id;
    const int other = view.OpponentSlot();
    view.opponentHere = view.members[static_cast<std::size_t>(other)] != 0;
    const auto& table = room.tables[room::TournamentTable];
    view.gamesToWin = room.tournament.gamesToWin;
    view.score = {table.score[0], table.score[1]};
    view.nextGame = Sum(view.score) + 1;

    const unsigned played = Sum(view.score);
    const unsigned before = in.history && in.history->MatchId() == room.tournament.matchId ? (std::min)(in.history->Before(), played) : played;
    const bool seen = in.history && in.history->MatchId() == room.tournament.matchId;
    const int winner = view.score[0] >= view.gamesToWin ? 0 : view.score[1] >= view.gamesToWin ? 1 : -1;
    const bool seatedHere = table.p1 == room.localMember || table.p2 == room.localMember;
    const bool started = played > 0 || (seen && !in.history->Games().empty()) || table.matchGeneration > 0;

    if (winner >= 0) view.state = winner == view.localSlot ? State::Won : State::Lost;
    else if (in.assignmentState == "needs_review") view.state = State::InReview;
    else if (!view.opponentHere) view.state = started ? State::OpponentLeft : State::Seating;
    else if (!seatedHere || !table.p1 || !table.p2) view.state = State::Seating;
    else if (GameOn(table)) view.state = State::Playing;
    else if (table.ready[0] && table.ready[1]) view.state = State::Starting;
    else if (table.ready[view.localSlot]) view.state = State::Waiting;
    else view.state = State::ReadyUp;

    for (int slot = 0; slot < 2; ++slot) {
        auto& band = view.bands[static_cast<std::size_t>(slot)];
        switch (view.state) {
        case State::Won: case State::Lost: band = slot == winner ? Band::Winner : Band::LostSet; break;
        case State::InReview: band = Band::Waiting; break;
        case State::Seating: band = Band::Seating; break;
        case State::Playing: band = Band::Playing; break;
        default:
            if (slot == other && !view.opponentHere) band = Band::Left;
            else band = table.ready[slot] ? Band::Ready : Band::NotReady;
        }
    }
    view.readyOffered = view.state == State::ReadyUp || view.state == State::Waiting || view.state == State::Starting ||
        (view.state == State::OpponentLeft && seatedHere);
    view.fighterOpen = view.state != State::Playing && view.state != State::Won && view.state != State::Lost;
    view.heldForStream = in.heldForStream && (view.state == State::ReadyUp || view.state == State::Waiting || view.state == State::Starting);
    // Only the site knows the set's turn: a hold alone does not make it next.
    if (const auto* seat = in.streamSeat; view.heldForStream && seat && seat->matchId == room.tournament.matchId && seat->table > 0) {
        if (seat->place == 0) view.streamTurn = StreamTurn::OnTable;
        else if (seat->place == 1) view.streamTurn = StreamTurn::Next;
        else if (seat->place > 1) { view.streamTurn = StreamTurn::Queued; view.streamTable = seat->table; view.streamAhead = seat->place - 1; }
    }

    // The games: counted before this PC saw them, then each one it saw, the
    // one under way or next, and what may follow until the set's longest.
    for (unsigned i = 0; i < before; ++i) view.games.push_back({i + 1, GameKind::Counted});
    if (seen)
        for (const auto& game : in.history->Games()) {
            if (view.games.size() >= played) break;
            view.games.push_back({static_cast<unsigned>(view.games.size() + 1), GameKind::Won, game.winnerSlot, game.fighters, game.ping});
        }
    while (view.games.size() < played) view.games.push_back({static_cast<unsigned>(view.games.size() + 1), GameKind::Counted});
    if (winner < 0 && view.gamesToWin) {
        const unsigned longest = 2 * view.gamesToWin - 1;
        // The set can end no sooner than the game that gives the leader their last win.
        const unsigned soonest = played + view.gamesToWin - (std::max)(view.score[0], view.score[1]);
        for (unsigned number = view.nextGame; number <= longest; ++number) {
            GameCard card{number, number == view.nextGame ? (view.state == State::Playing ? GameKind::Playing : GameKind::Next) :
                number <= soonest ? GameKind::Later : GameKind::IfNeeded};
            view.games.push_back(card);
        }
    }
    return view;
}

std::vector<GameCard> VisibleGames(const std::vector<GameCard>& games, std::size_t limit) {
    if (games.size() <= limit || !limit) return games;
    // The first game not played yet, or the end.
    std::size_t current = 0;
    while (current < games.size() && (games[current].kind == GameKind::Won || games[current].kind == GameKind::Counted)) ++current;
    // As many played games before it as leave the current one and one after it in view.
    const std::size_t after = current < games.size() ? (std::min)(games.size() - current, std::size_t(2)) : 0;
    std::size_t first = current + after > limit ? current + after - limit : 0;
    first = (std::min)(first, games.size() - limit);
    return std::vector<GameCard>(games.begin() + static_cast<std::ptrdiff_t>(first), games.begin() + static_cast<std::ptrdiff_t>(first + limit));
}

SetLayout LayoutSet(float width, float height, float stateH) {
    SetLayout l;
    l.compact = height < 760 || width < 1400;
    const float gap = l.compact ? 10 : 14;
    // The side column: Chat over the people. A narrow screen has none, and
    // the chat stays one press away (View).
    const bool side = width >= 900;
    const float sideW = side ? (std::max)(300.f, (std::min)(460.f, width * .24f)) : 0;
    const float leftW = side ? width - sideW - gap : width;
    l.stacked = leftW < 720;
    const float scoreW = l.stacked ? 110 : l.compact ? 150 : 220;
    float y = 0;
    if (l.stacked) {
        // P1 over P2, each the width left beside the score, without pictures.
        const float seatW = leftW - scoreW - gap, seatH = 132;
        l.pictures = false;
        l.seats[0] = {0, 0, seatW, seatH};
        l.seats[1] = {0, seatH + gap, seatW, seatH};
        l.score = {seatW + gap, 0, scoreW, 2 * seatH + gap};
        y = l.score.Bottom() + gap;
    } else {
        const float versusH = l.compact ? 158 : 286;
        const float seatW = (leftW - scoreW - 2 * gap) / 2;
        l.pictures = seatW >= 300;
        l.seats[0] = {0, 0, seatW, versusH};
        l.score = {seatW + gap, 0, scoreW, versusH};
        l.seats[1] = {seatW + gap + scoreW + gap, 0, seatW, versusH};
        y = versusH + gap;
    }
    if (side) {
        const float chatH = (height - gap) * .68f;
        l.chat = {leftW + gap, 0, sideW, chatH};
        l.people = {leftW + gap, chatH + gap, sideW, height - chatH - gap};
    }
    const float stateMin = l.compact ? 92 : 120, gamesH = l.compact ? 74 : 86;
    l.state = {0, y, leftW, (std::max)(stateMin, stateH)};
    l.games = {0, l.state.Bottom() + gap, leftW, gamesH};
    const float bottomY = l.games.Bottom() + gap;
    if (l.stacked) {
        // Your set over Connection, each at least as tall as it needs.
        const float actionsH = (std::max)(220.f, height - bottomY - 170 - gap);
        l.actions = {0, bottomY, leftW, actionsH};
        l.connection = {0, l.actions.Bottom() + gap, leftW, 170};
        l.height = (std::max)(height, l.connection.Bottom());
    } else {
        const float bottomH = (std::max)(220.f, height - bottomY);
        const float connectionW = (leftW - gap) * .45f;
        l.connection = {0, bottomY, connectionW, bottomH};
        l.actions = {connectionW + gap, bottomY, leftW - connectionW - gap, bottomH};
        l.height = (std::max)(height, bottomY + bottomH);
    }
    // A card is at least 170 wide: one to five of them.
    l.gameCards = static_cast<std::size_t>((std::max)(1.f, (std::min)(5.f, leftW / (l.compact ? 300.f : 330.f))));
    if (leftW < 900) l.gameCards = static_cast<std::size_t>((std::max)(1.f, (std::min)(3.f, leftW / 170.f)));
    return l;
}

} } }
