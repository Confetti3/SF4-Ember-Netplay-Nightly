#include "TournamentDeskBoard.hxx"
#include "BracketLayout.hxx"
#include "../common/Localization.hxx"
#include <algorithm>
#include <optional>
#include <utility>

namespace sf4e { namespace ui { namespace desk_board {
namespace {
using netplay::DeskBoard;
using netplay::DeskSet;
using Slot = std::pair<int, int>;

int PositionOf(const DeskSet& s) { return s.position >= 0 ? s.position : bracket::PositionOf(s.id); }
bool Double(const DeskBoard& board, const std::vector<DeskSet>& sets) {
    if (board.format == "double") return true;
    if (!board.format.empty()) return false;
    return std::any_of(sets.begin(), sets.end(), [](const DeskSet& s) { return s.round < 0; });
}
int RoundsOf(const DeskBoard& board, const std::vector<DeskSet>& sets) {
    if (board.rounds > 0) return board.rounds;
    std::vector<int> played;
    for (const auto& s : sets) played.push_back(s.round);
    return bracket::WinnersRounds(played, Double(board, sets));
}
// Where a set's winner goes, and in double elimination where a winners set's
// loser drops to: server/bracket-site/src/bracket.ts winnerTo and loserTo.
std::optional<Slot> WinnerTo(int rounds, bool twice, int round, int position) {
    if (round > 0 && round < rounds) return Slot{round + 1, position >> 1};
    if (!twice || round > rounds) return std::nullopt;
    if (round == rounds || -round == 2 * (rounds - 1)) return Slot{rounds + 1, 0};
    return Slot{round - 1, -round % 2 ? position : position >> 1};
}
std::optional<Slot> LoserTo(int rounds, bool twice, int round, int position) {
    if (!twice || round < 1 || round > rounds) return std::nullopt;
    if (rounds == 1) return Slot{2, 0};
    if (round == 1) return Slot{-1, position >> 1};
    const int j = 2 * (round - 1);
    const int sets = (1 << rounds) >> (((j + 1) >> 1) + 1);
    return Slot{-j, round % 2 ? position : sets - 1 - position};
}
bool UnderWay(const DeskSet& s) { return s.state == "playing" || s.state == "needs_review"; }
bool HasNeed(const std::vector<Need>& needs, NeedKind kind, const std::string& set) {
    return std::any_of(needs.begin(), needs.end(), [&](const Need& n) { return n.kind == kind && n.set == set; });
}
// The order rounds are played in: a losers round beside the winners round after the one it is fed from.
int StageOf(int round, int rounds) { return round > rounds ? 2 * rounds + (round - rounds) : round > 0 ? 2 * (round - 1) : -round; }
}

int Rounds(const DeskBoard& board, const std::vector<DeskSet>& sets) { return RoundsOf(board, sets); }
bool DoubleElimination(const DeskBoard& board, const std::vector<DeskSet>& sets) { return Double(board, sets); }

const DeskSet* FindSet(const std::vector<DeskSet>& sets, const std::string& id) {
    const auto it = std::find_if(sets.begin(), sets.end(), [&](const DeskSet& s) { return s.id == id; });
    return it == sets.end() ? nullptr : &*it;
}

bool StartHeld(const std::vector<DeskSet>& sets, const std::string& id) {
    const auto* set = id.empty() ? nullptr : FindSet(sets, id);
    return set && set->startHeld && set->state != "done";
}

int SetNumber(const std::vector<DeskSet>& sets, const std::string& id) {
    const auto* set = FindSet(sets, id);
    return set ? static_cast<int>(set - sets.data()) + 1 : 0;
}

std::vector<Need> Needs(const DeskBoard& board, const std::vector<DeskSet>& sets) {
    std::vector<Need> needs;
    const auto add = [&](NeedKind kind, const std::string& set, std::uint64_t since, std::vector<std::string> names) {
        if (!set.empty() && (!FindSet(sets, set) || HasNeed(needs, kind, set))) return;
        needs.push_back({kind, set, since, std::move(names)});
    };
    for (const auto& n : board.needs) {
        if (n.reason == "review") add(NeedKind::Review, n.set, n.since, {});
        else if (n.reason == "waiting") add(NeedKind::Waiting, n.set, n.since, {});
        else if (n.reason == "held") add(NeedKind::Held, n.set, n.since, {});
        else if (n.reason == "not_reached") add(NeedKind::NotReached, n.set, n.since, n.names);
    }
    // What the sets themselves say, also when the site could not answer for the rest.
    for (const auto& s : sets) {
        if (s.state == "needs_review") add(NeedKind::Review, s.id, 0, {});
        if (s.state == "held") add(NeedKind::Held, s.id, s.openSince, {});
    }
    if (!board.notCheckedIn.empty()) add(NeedKind::NotCheckedIn, {}, 0, board.notCheckedIn);
    if (!board.unlinked.empty()) add(NeedKind::NoEmberId, {}, 0, board.unlinked);
    // Most urgent kind first; within a kind, the one waiting longest.
    std::stable_sort(needs.begin(), needs.end(), [](const Need& a, const Need& b) {
        if (a.kind != b.kind) return a.kind < b.kind;
        return (a.since ? a.since : UINT64_MAX) < (b.since ? b.since : UINT64_MAX);
    });
    return needs;
}

std::string NeedRowId(const Need& need) {
    static constexpr const char* Kinds[] = {"review", "checkin", "waiting", "reached", "held", "unlinked"};
    return std::string("dk-need:") + Kinds[static_cast<int>(need.kind)] + (need.set.empty() ? "" : ":" + need.set);
}

const netplay::DeskMessages* MessagesOf(const DeskBoard& board, const std::string& set) {
    const auto it = std::find_if(board.messages.begin(), board.messages.end(), [&](const netplay::DeskMessages& m) { return m.set == set; });
    return it == board.messages.end() ? nullptr : &*it;
}

std::vector<const DeskSet*> NewlyReady(const std::string& event, const std::vector<DeskSet>& sets,
    const std::function<bool(const DeskSet&)>& hears, ReadyTold& told, std::uint64_t now) {
    std::vector<const DeskSet*> fresh;
    if (event.empty()) return fresh;
    for (const auto& s : sets) {
        if (!s.readyAt || s.matchId.empty() || s.state == "done" || !hears(s)) continue;
        const std::uint64_t age = now > s.readyAt ? now - s.readyAt : s.readyAt - now;
        if (told[event].insert(s.id + " " + s.matchId).second && age <= ReadyNewsSeconds) fresh.push_back(&s);
    }
    return fresh;
}

std::vector<const DeskSet*> ReadyNews(const netplay::IdentityView& identity, ReadyTold& told, std::uint64_t now) {
    const auto every = [](const DeskSet&) { return true; };
    const auto& hub = identity.hub;
    std::vector<const DeskSet*> news;
    if (hub.role == "organizer") news = NewlyReady(hub.event, hub.sets, every, told, now);
    else if (hub.role == "streamer") news = NewlyReady(hub.event, hub.sets, [&](const DeskSet& s) { return OnTable(hub, hub.myStream, s.id); }, told, now);
    if (identity.deskBoard.attention) {
        const auto more = NewlyReady(identity.deskEvent, identity.deskSets, every, told, now);
        news.insert(news.end(), more.begin(), more.end());
    }
    return news;
}

bool OnTable(const netplay::Hub& hub, int n, const std::string& set) {
    const auto* table = hub.Stream(n);
    if (!table || set.empty()) return false;
    const auto is = [&](const netplay::HubItem& item) { return item.kind == netplay::HubItem::Kind::Set && item.set == set; };
    return is(table->current) || is(table->onDeck) || std::any_of(table->queue.begin(), table->queue.end(), is);
}

std::vector<Live> LiveSets(const DeskBoard& board, const std::vector<DeskSet>& sets) {
    std::vector<Live> live;
    for (const auto& s : sets) {
        if (!UnderWay(s)) continue;
        Live one{&s};
        one.onStream = !board.streamSet.empty() && board.streamSet == s.id;
        const auto* messages = MessagesOf(board, s.id);
        if (!s.results.empty()) {
            one.step = LiveStep::Playing;
            one.game = (std::min)(static_cast<int>(s.results.size()) + 1, 2 * (std::max)(board.gamesToWin, 1) - 1);
        } else if (s.bothReady) one.step = LiveStep::BothReady;
        else if (messages && (messages->ready[0] || messages->ready[1])) one.step = LiveStep::ReadyCheck;
        live.push_back(one);
    }
    // The set on stream first, then those furthest into their games.
    std::stable_sort(live.begin(), live.end(), [](const Live& a, const Live& b) {
        if (a.onStream != b.onStream) return a.onStream;
        return a.step == LiveStep::Playing && b.step != LiveStep::Playing;
    });
    return live;
}

std::vector<const DeskSet*> Feeders(const DeskBoard& board, const std::vector<DeskSet>& sets, const DeskSet& set) {
    const int rounds = RoundsOf(board, sets);
    const bool twice = Double(board, sets);
    const Slot target{set.round, PositionOf(set)};
    std::vector<const DeskSet*> feeders;
    for (const auto& s : sets) {
        if (&s == &set || PositionOf(s) < 0) continue;
        const auto won = WinnerTo(rounds, twice, s.round, PositionOf(s));
        const auto lost = LoserTo(rounds, twice, s.round, PositionOf(s));
        if ((won && *won == target) || (lost && *lost == target)) feeders.push_back(&s);
    }
    return feeders;
}

std::vector<Next> UpNext(const DeskBoard& board, const std::vector<DeskSet>& sets) {
    std::vector<Next> next;
    for (const auto& s : sets)
        if (s.state == "waiting" && !s.held) next.push_back({&s, true, {}});
    for (const auto& s : sets)
        if (s.state == "held" || (s.state == "waiting" && s.held)) next.push_back({&s, false, {}});
    for (const auto& s : sets) {
        if (s.state != "not_ready") continue;
        Next later{&s, false, {}};
        for (const auto* f : Feeders(board, sets, s))
            if (f->state != "done") later.waitsFor.push_back(SetNumber(sets, f->id));
        std::sort(later.waitsFor.begin(), later.waitsFor.end());
        next.push_back(std::move(later));
    }
    return next;
}

std::string ShortRound(int round, int rounds, bool twice) {
    const auto named = [&](int r) -> std::string {
        switch (rounds - r) {
        case 0: return loc::T("desk.short.final");
        case 1: return loc::T("desk.short.semi");
        case 2: return loc::T("desk.short.quarter");
        default: return loc::Tf("desk.short.round", r);
        }
    };
    if (!twice) return named(round);
    if (round > rounds) return round == rounds + 1 ? loc::T("desk.short.grand") : loc::T("desk.short.reset");
    if (round > 0) return loc::Tf("desk.short.winners", named(round));
    const int left = 2 * (rounds - 1) + round, j = -round;
    return loc::Tf("desk.short.losers", left == 0 ? std::string(loc::T("desk.short.final")) : left == 1 ? std::string(loc::T("desk.short.semi")) : loc::Tf("desk.short.round", j));
}

MiniBracket Bracket(const DeskBoard& board, const std::vector<DeskSet>& sets, std::size_t mostColumns) {
    const int rounds = RoundsOf(board, sets);
    const auto needs = Needs(board, sets);
    const auto boxOf = [&](const DeskSet& s) {
        Box box{&s, SetNumber(sets, s.id)};
        box.onStream = !board.streamSet.empty() && board.streamSet == s.id;
        if (s.state == "done") box.state = BoxState::Done;
        else if (s.state == "needs_review" || HasNeed(needs, NeedKind::Review, s.id)) box.state = BoxState::Review;
        else if (HasNeed(needs, NeedKind::Waiting, s.id)) box.state = BoxState::Late;
        else if (s.state == "playing") box.state = BoxState::Live;
        else if (s.held || s.state == "held") box.state = BoxState::Blocked;
        else if (s.state == "waiting") box.state = BoxState::Ready;
        else {
            const auto feeders = Feeders(board, sets, s);
            const bool stuck = std::any_of(feeders.begin(), feeders.end(), [&](const DeskSet* f) {
                return f->state == "needs_review" || f->held || f->state == "held" || HasNeed(needs, NeedKind::Review, f->id);
            });
            box.state = stuck ? BoxState::Blocked : BoxState::Waits;
        }
        return box;
    };
    std::vector<int> order;
    for (const auto& s : sets)
        if (std::find(order.begin(), order.end(), s.round) == order.end()) order.push_back(s.round);
    std::stable_sort(order.begin(), order.end(), [&](int a, int b) {
        const int sa = StageOf(a, rounds), sb = StageOf(b, rounds);
        return sa != sb ? sa < sb : a > b;
    });
    MiniBracket mini;
    for (const int round : order) {
        Column column{round};
        bool open = false;
        for (const auto& s : sets)
            if (s.round == round) { column.boxes.push_back(boxOf(s)); open = open || s.state != "done"; }
        if (!open) { mini.doneRounds.push_back(round); mini.doneSets += static_cast<int>(column.boxes.size()); continue; }
        if (mini.columns.size() < mostColumns) mini.columns.push_back(std::move(column));
    }
    return mini;
}

Progress ProgressOf(const std::vector<DeskSet>& sets) {
    Progress p;
    p.total = static_cast<int>(sets.size());
    for (const auto& s : sets) {
        if (s.state == "done") ++p.done;
        if (UnderWay(s) && p.now.size() < 2 && std::find(p.now.begin(), p.now.end(), s.roundLabel) == p.now.end()) p.now.push_back(s.roundLabel);
    }
    return p;
}

int PaneOf(const DeskSet& set) { return UnderWay(set) ? 1 : set.state == "done" ? -1 : 2; }

} } }
