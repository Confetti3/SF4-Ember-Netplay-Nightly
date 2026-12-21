// The tournament set screen (reports/tourn-room-mockups/player-set.html),
// drawn in place of the room board for a fighter of the room's bound match:
// both fighters and the set score, one state line sized for a TV across the
// room, the games, the connection to the opponent, Your set's buttons, and
// the chat over the people in the set. Its panes lie as LayoutSet says, its
// state is DescribeSet's (TournamentSetView.hxx) and its rows are
// TournamentSetRows' (TournamentSetRows.cxx). Only the drawing thread runs it.
#include "RoomPanelBoard.hxx"
#include "LatencyMark.hxx"
#include "Theme.hxx"
#include "../common/FighterCatalog.hxx"
#include "../common/Localization.hxx"
#include <algorithm>
#include <cfloat>

namespace sf4e { namespace ui {
namespace {
using namespace tournament_set;

ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }

const char* BandKey(Band band) {
    switch (band) {
    case Band::Seating: return "tournament.set.band.seating";
    case Band::NotReady: return "tournament.set.band.not_ready";
    case Band::Ready: return "tournament.set.band.ready";
    case Band::Playing: return "tournament.set.band.playing";
    case Band::Waiting: return "tournament.set.band.waiting";
    case Band::Winner: return "tournament.set.band.winner";
    case Band::LostSet: return "tournament.set.band.lost";
    case Band::Left: return "tournament.set.band.left";
    }
    return "tournament.set.band.seating";
}
ImU32 BandTone(Band band) {
    const auto& c = v2::Colors();
    switch (band) {
    case Band::Ready: case Band::Winner: return ToneOf(Tone::Success);
    case Band::NotReady: return ToneOf(Tone::Pending);
    case Band::Playing: return c.accent;
    case Band::Left: return ToneOf(Tone::Error);
    default: return c.muted;
    }
}
// The state line's tone: Ember where the player acts or plays, amber while
// something is awaited, red when the opponent is gone, green for a win.
ImU32 StateTone(State state) {
    switch (state) {
    case State::ReadyUp: case State::Playing: return v2::Colors().accent;
    case State::OpponentLeft: return ToneOf(Tone::Error);
    case State::Won: return ToneOf(Tone::Success);
    case State::Lost: return v2::Colors().muted;
    default: return ToneOf(Tone::Pending);
    }
}
std::string FighterName(int id) {
    const auto* fighter = id >= 0 ? selection::FindFighter(id) : nullptr;
    return fighter ? fighter->name : std::string("?");
}
std::string RouteText(const PingNow& ping) {
    if (ping.route == Route::Direct) return loc::Tf("tournament.set.route.direct", ping.ms);
    if (ping.route == Route::Relayed) return loc::Tf("tournament.set.route.relayed", ping.ms);
    return {};
}
ImU32 PingTone(const PingNow& ping) {
    return ping.route == Route::Direct ? LatencyBandColor(ping.ms) : ping.route == Route::Relayed ? ToneOf(Tone::Pending) : v2::Colors().muted;
}

// The state line's words: the eyebrow, the title and the line under it.
struct StateWords { std::string eye, title, detail; };
StateWords WordsOf(const SetView& set, const std::string& opponent) {
    const auto games = set.nextGame;
    // Its start is held: the players stay in the room, told how far their turn on stream is.
    if (set.heldForStream) {
        switch (set.streamTurn) {
        case StreamTurn::Next: return {loc::T("tournament.set.eye.on_deck"), loc::T("tournament.set.stream.title"), loc::T("tournament.set.stream.detail")};
        case StreamTurn::OnTable: return {loc::T("tournament.set.eye.on_deck"), loc::T("tournament.set.stream.up_title"), loc::T("tournament.set.stream.up_detail")};
        case StreamTurn::Queued: return {loc::T("tournament.set.eye.held"), loc::Tf("tournament.set.queue.title", set.streamTable), loc::Tf("tournament.set.queue.detail", set.streamAhead)};
        case StreamTurn::Unknown: return {loc::T("tournament.set.eye.held"), loc::T("tournament.set.held.title"), loc::T("tournament.set.held.detail")};
        }
    }
    switch (set.state) {
    case State::Seating: return {loc::T("tournament.set.band.seating"), loc::T("tournament.set.seating.title"), loc::T("tournament.set.seating.detail")};
    case State::ReadyUp:
        return {loc::T("tournament.set.eye.your_move"),
            set.bands[static_cast<std::size_t>(set.OpponentSlot())] == Band::Ready ? loc::Tf("tournament.set.ready.title_other", opponent) : loc::Tf("tournament.set.ready.title", games),
            loc::Tf("tournament.set.ready.detail", games)};
    case State::Waiting: return {loc::T("tournament.set.band.waiting"), loc::Tf("tournament.set.waiting.title", opponent), loc::Tf("tournament.set.waiting.detail", games, opponent)};
    case State::Starting: return {loc::T("tournament.set.eye.starting"), loc::Tf("tournament.set.starting.title", games), loc::T("tournament.set.starting.detail")};
    case State::Playing: return {loc::T("tournament.set.eye.live"), loc::Tf("tournament.set.playing.title", games), loc::T("tournament.set.playing.detail")};
    case State::InReview: return {loc::T("tournament.set.eye.review"), loc::T("tournament.set.review.title"), loc::T("tournament.set.review.detail")};
    case State::OpponentLeft: return {loc::T("tournament.set.eye.left"), loc::Tf("tournament.set.left.title", opponent), loc::T("tournament.set.left.detail")};
    case State::Won: {
        const auto mine = set.score[static_cast<std::size_t>(set.localSlot)], theirs = set.score[static_cast<std::size_t>(set.OpponentSlot())];
        return {loc::T("tournament.set.band.winner"), loc::Tf("tournament.set.won.title", mine, theirs), loc::T("tournament.set.over.detail")};
    }
    case State::Lost: {
        const auto mine = set.score[static_cast<std::size_t>(set.localSlot)], theirs = set.score[static_cast<std::size_t>(set.OpponentSlot())];
        return {loc::T("tournament.set.eye.over"), loc::Tf("tournament.set.lost.title", opponent, theirs, mine), loc::T("tournament.set.over.detail")};
    }
    }
    return {};
}

// A pane's heading in the eyebrow style with its short Ember rule under it.
float PaneHeading(ImDrawList* d, ImVec2 at, const std::string& text, float s) {
    const float w = v2::SectionHeading(d, at, text, v2::Colors().text);
    d->AddRectFilled(ImVec2(at.x, at.y + 22 * s), ImVec2(at.x + (std::min)(w, 72 * s), at.y + 25 * s), v2::Colors().accent);
    return 34 * s;
}
}

void ApplicationShell::DrawTournamentSet(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, float height,
                                         const MenuVisualFeedback& feedback) {
    boardDrawn_ = true;
    roomBoardNarrow_ = false;
    const float s = Scale();
    // LB and RB go between Your set and the chat, as on the board.
    if (const int step = TabDelta(action)) { action = {}; StepRoomArea(v, rows, nav, step, false); }
    RoomBoardFrame f{v, rows, nav, action, feedback, nav.Focus(), nav.Focus() != roomBoardFocus_, menu_.bodyChoices, s, RoomFighterArt(preferences_)};
    const auto set = TournamentSetOf(v);
    const auto& c = v2::Colors();
    auto* d = ImGui::GetWindowDrawList();
    const auto origin = ImGui::GetCursorScreenPos();
    const float width = ImGui::GetContentRegionAvail().x;
    const auto& room = v.room;
    const auto* opponentMember = set.OpponentSlot() >= 0 ? room::FindMember(room, set.members[static_cast<std::size_t>(set.OpponentSlot())]) : nullptr;
    const std::string opponent = opponentMember ? opponentMember->name : std::string(loc::T("room.player"));
    // The state line's words wrap, so its height is measured first and the panes laid out round it.
    const auto words = WordsOf(set, opponent);
    const auto first = LayoutSet(width / s, height / s);
    const bool compact = first.compact;
    const float titleSize = (compact ? 24 : 34) * s, detailSize = (compact ? 15 : 17) * s, stateIn = first.state.w * s - 48 * s;
    const float titleH = v2::HeadingHeight(words.title, stateIn, titleSize);
    const float detailH = ImGui::GetFont()->CalcTextSizeA(detailSize, FLT_MAX, stateIn, words.detail.c_str()).y * 1.45f;
    const bool steps = set.state == State::Seating;
    const float statePad = (compact ? 10 : 16) * s;
    const float stateH = (2 * statePad + 20 * s + titleH + 6 * s + detailH + (steps ? 34 * s : 0)) / s;
    const auto layout = LayoutSet(width / s, height / s, stateH);
    const auto box = [&](const Rect& r) { return v2::Box{ImVec2(origin.x + r.x * s, origin.y + r.y * s), ImVec2(origin.x + r.Right() * s, origin.y + r.Bottom() * s)}; };
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(6 * s, 6 * s));
    ImGui::PushStyleColor(ImGuiCol_ChildBg, ImVec4(0, 0, 0, 0));

    // The two fighters, P1 on the left, with the score between them.
    for (int slot = 0; slot < 2; ++slot) {
        const v2::Box b = box(layout.seats[slot]);
        f.Panel(d, b);
        v2::Box in = v2::Inset(b, 12 * s, 12 * s);
        const Band band = set.bands[static_cast<std::size_t>(slot)];
        const v2::Box bandBox = v2::CutBottom(in, (compact ? 34 : 48) * s, 10 * s);
        const ImU32 tone = BandTone(band);
        d->AddRectFilled(bandBox.min, bandBox.max, v2::color::Alpha(tone, .18f), 3 * s);
        d->AddRect(bandBox.min, bandBox.max, v2::color::Alpha(tone, .6f), 3 * s, 0, s);
        v2::Text(d, ImVec2(bandBox.min.x, bandBox.min.y + (bandBox.H() - (compact ? 18 : 26) * s) * .5f), bandBox.W(), loc::T(BandKey(band)),
                 (compact ? 18 : 26) * s, tone, HeadingFont(), true);
        const auto* m = room::FindMember(room, set.members[static_cast<std::size_t>(slot)]);
        // P2's words end at the right edge, facing P1, unless the seats are stacked.
        const bool right = slot == 1 && !layout.stacked;
        const float picture = layout.pictures ? (std::min)(in.H(), in.W() * .4f) : 0;
        const v2::Box screen = right ? v2::CutRight(in, picture, 14 * s) : v2::CutLeft(in, picture, picture > 0 ? 14 * s : 0);
        if (picture > 0 && m) {
            const auto look = SeatLookOf(v, *m);
            DrawSeatScreen(d, screen, SeatPicture(look, f.art), room.tables[room::TournamentTable].phase == room::TablePhase::Playing ? c.accent : c.muted,
                           -1, s, SeatFacing(true, slot));
        } else if (picture > 0) d->AddRectFilled(screen.min, screen.max, c.frame, 3 * s);
        // Slot and who, the player's tag (flag, name, ping), and their fighter.
        const bool mine = slot == set.localSlot;
        float y = in.min.y + (in.H() - (compact ? 74 : 96) * s) * .5f;
        const std::string who = loc::Tf(mine ? "tournament.set.seat_you" : "tournament.set.seat_opponent", slot + 1);
        if (!right) v2::Text(d, ImVec2(in.min.x, y), in.W(), who, 15 * s, c.muted);
        else v2::TextEnd(d, ImVec2(in.min.x, y), in.W(), who, 15 * s, c.muted);
        y += 24 * s;
        if (m) {
            auto tag = MemberTag(v, *m);
            const auto size = compact ? v2::TagSize::S : v2::TagSize::M;
            const float tagW = (std::min)(in.W(), v2::TagWidth(tag, size));
            y += v2::Tag(d, ImVec2(right ? in.max.x - tagW : in.min.x, y), tagW, tag, size) + 6 * s;
            const std::string caption = SeatCaption(SeatLookOf(v, *m), compact);
            // The fighter is in the picture and on the fighter screen: a long costume name gives way.
            const float captionW = (std::min)(in.W(), ImGui::GetFont()->CalcTextSizeA(15 * s, FLT_MAX, 0, caption.c_str()).x);
            v2::TextShrunk(d, ImVec2(right ? in.max.x - captionW : in.min.x, y), in.W(), caption, 15 * s, 12 * s, c.muted);
        } else {
            v2::Text(d, ImVec2(in.min.x, y), in.W(), loc::T("room.open_seat"), 18 * s, c.muted, nullptr, right);
        }
    }
    {
        const v2::Box b = box(layout.score);
        f.Panel(d, b);
        // The score at the size the box holds, from 92 down: the numbers are what it says.
        const std::string score = std::to_string(set.score[0]) + " - " + std::to_string(set.score[1]);
        const float wanted = (compact ? 64 : 92) * s, natural = HeadingFont()->CalcTextSizeA(wanted, FLT_MAX, 0, score.c_str()).x;
        const float size = natural > b.W() - 12 * s ? wanted * (b.W() - 12 * s) / natural : wanted;
        // The captions give way in a narrow score box: the numbers are what it says.
        v2::TextShrunk(d, ImVec2(b.min.x + 4 * s, b.min.y + b.H() * .5f - size * .5f - 30 * s), b.W() - 8 * s, loc::T("tournament.set.score"), 15 * s, 11 * s, c.muted);
        v2::Text(d, ImVec2(b.min.x, b.min.y + (b.H() - size) * .5f), b.W(), score, size, c.text, HeadingFont(), true);
        if (set.gamesToWin)
            v2::TextShrunk(d, ImVec2(b.min.x + 4 * s, b.min.y + b.H() * .5f + size * .5f + 8 * s), b.W() - 8 * s, loc::Tf("tournament.set.first_to", set.gamesToWin), 15 * s, 11 * s, c.muted);
    }

    // The state line: what is happening and what the player does next.
    {
        const v2::Box b = box(layout.state);
        const ImU32 tone = set.heldForStream ? ToneOf(Tone::Pending) : StateTone(set.state);
        d->AddRectFilled(b.min, b.max, v2::color::Alpha(tone, .12f), 4 * s);
        d->AddRect(b.min, b.max, v2::color::Alpha(tone, .7f), 4 * s, 0, s);
        d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), tone, 4 * s);
        v2::Box in = v2::Inset(b, 24 * s, statePad);
        v2::SectionHeading(d, in.min, words.eye, tone);
        float y = in.min.y + 20 * s;
        y += v2::Heading(d, ImVec2(in.min.x, y), in.W(), words.title, titleSize, c.text) + 6 * s;
        y += v2::Paragraph(d, ImVec2(in.min.x, y), in.W(), words.detail, detailSize, c.text);
        // Seating's steps, as far as this PC can tell them, on a line of their own.
        if (steps) {
            float x = in.min.x;
            y += 8 * s;
            const std::pair<bool, const char*> list[] = {{room.roomEpoch != 0, "tournament.set.step.room"},
                {set.opponentHere, "tournament.set.step.opponent"}, {set.bound, "tournament.set.step.bound"}};
            for (const auto& step : list) {
                const auto text = loc::Tf(step.first ? "tournament.set.step.done" : "tournament.set.step.now", loc::T(step.second));
                const float w = v2::ChipWidth(text);
                if (x > in.min.x && x + w > in.max.x) break;
                v2::Chip(d, ImVec2(x, y), text, step.first ? ToneOf(Tone::Success) : ToneOf(Tone::Pending));
                x += w + 8 * s;
            }
        }
    }

    // The games, game by game.
    {
        const v2::Box b = box(layout.games);
        const auto shown = VisibleGames(set.games, layout.gameCards);
        const std::size_t count = (std::max)(shown.size(), std::size_t(1));
        const float gap = 12 * s, cardW = (b.W() - gap * (count - 1)) / count;
        for (std::size_t i = 0; i < shown.size(); ++i) {
            const auto& g = shown[i];
            const v2::Box card{ImVec2(b.min.x + i * (cardW + gap), b.min.y), ImVec2(b.min.x + i * (cardW + gap) + cardW, b.max.y)};
            f.Ground(d, card, c.frame, c.border);
            const v2::Box in = v2::Inset(card, 12 * s, (compact ? 8 : 10) * s);
            std::string chip;
            ImU32 chipTone = c.muted;
            std::string first, second;
            const auto name = [&](int slot) {
                const auto* member = slot >= 0 ? room::FindMember(room, set.members[static_cast<std::size_t>(slot)]) : nullptr;
                return member ? member->name : std::string(loc::T("room.player"));
            };
            switch (g.kind) {
            case GameKind::Won:
                chip = loc::Tf("tournament.set.game.won", name(g.winnerSlot));
                chipTone = g.winnerSlot == set.localSlot ? ToneOf(Tone::Success) : ToneOf(Tone::Pending);
                if (g.fighters[0] >= 0 && g.fighters[1] >= 0) first = loc::Tf("tournament.set.game.versus", FighterName(g.fighters[0]), FighterName(g.fighters[1]));
                second = RouteText(g.ping);
                break;
            case GameKind::Counted: chip = loc::T("tournament.set.game.counted"); first = loc::T("tournament.set.game.counted_detail"); break;
            case GameKind::Playing: chip = loc::T("tournament.set.game.playing"); chipTone = c.accent; second = loc::T("tournament.set.playing.detail"); break;
            case GameKind::Next: chip = loc::T("tournament.set.game.next"); first = loc::T("tournament.set.game.next_detail"); break;
            case GameKind::Later: chip = loc::T("tournament.set.game.later"); first = loc::Tf("tournament.set.game.after", g.number - 1); break;
            case GameKind::IfNeeded: chip = loc::T("tournament.set.game.if_needed"); first = loc::T("tournament.set.game.only_if"); break;
            }
            const float chipW = v2::ChipWidth(chip);
            const std::string title = loc::Tf("tournament.set.game", g.number);
            const bool beside = HeadingFont()->CalcTextSizeA(17 * s, FLT_MAX, 0, title.c_str()).x + chipW + 8 * s <= in.W();
            v2::Text(d, in.min, beside ? in.W() - chipW - 8 * s : in.W(), title, 17 * s, c.text, HeadingFont());
            v2::Chip(d, beside ? ImVec2(in.max.x - chipW, in.min.y - 2 * s) : ImVec2(in.min.x, in.min.y + 24 * s), chip, chipTone);
            // The lines under it explain the chip; a narrow card shows what fits of them.
            const float line = compact ? 19 : 21, top = beside ? 24.f : 24.f + line + 4;
            if (!first.empty()) v2::Text(d, ImVec2(in.min.x, in.min.y + top * s), in.W(), first, (compact ? 13 : 15) * s, c.muted, nullptr, false, false);
            if (!second.empty() && in.min.y + (top + 2 * line) * s <= in.max.y + 4 * s)
                v2::Text(d, ImVec2(in.min.x, in.min.y + (top + line) * s), in.W(), second, (compact ? 13 : 15) * s, g.kind == GameKind::Won ? PingTone(g.ping) : c.muted,
                         nullptr, false, false);
        }
    }

    // Connection: the route to the opponent and its ping now.
    {
        const v2::Box b = box(layout.connection);
        f.Panel(d, b);
        v2::Box in = v2::Inset(b, 16 * s, 14 * s);
        v2::CutTop(in, PaneHeading(d, in.min, loc::T("tournament.set.connection"), s), 0);
        const PingNow ping = set.opponentHere ? [&] {
            PingNow now;
            const auto decision = DecidePing(session::CurrentLatency(v.memberLatency, *opponentMember),
                session::LastPingOf(v.memberLatency, v.knownPings, *opponentMember), CheckedPingOf(v, opponentMember->id));
            using Kind = PingDecision::Kind;
            if (decision.kind == Kind::Direct || decision.kind == Kind::CheckedDirect) now = {Route::Direct, decision.ms};
            else if (decision.kind == Kind::Relay || decision.kind == Kind::CheckedRelay) now = {Route::Relayed, decision.ms};
            else now.route = Route::Measuring;
            return now;
        }() : PingNow{Route::Gone};
        const char* routeKey = ping.route == Route::Direct ? "tournament.set.conn.direct" : ping.route == Route::Relayed ? "tournament.set.conn.relayed" :
            ping.route == Route::Gone ? "tournament.set.conn.gone" : "tournament.set.conn.measuring";
        const float size = (compact || layout.stacked ? 20 : 26) * s;
        float x = in.min.x + v2::Text(d, in.min, in.W(), loc::T(routeKey), size, c.text, HeadingFont()) + 12 * s;
        if (ping.ms) v2::Text(d, ImVec2(x, in.min.y), in.max.x - x, std::to_string(ping.ms) + " ms", size, PingTone(ping), HeadingFont());
        v2::CutTop(in, size + 12 * s, 0);
        const char* detailKey = ping.route == Route::Direct ? "tournament.set.conn.direct_detail" : ping.route == Route::Relayed ? "tournament.set.conn.relayed_detail" :
            ping.route == Route::Gone ? "tournament.set.conn.gone_detail" : "tournament.set.conn.measuring_detail";
        const float h = v2::Paragraph(d, in.min, in.W(), loc::Tf(detailKey, opponent), 15 * s, ping.route == Route::Relayed ? ToneOf(Tone::Pending) : c.text);
        v2::CutTop(in, h + 10 * s, 0);
        if (set.state == State::Playing) v2::Paragraph(d, in.min, in.W(), loc::T("tournament.set.conn.in_game"), 14 * s, c.muted);
    }

    // Your set: the buttons (the rows of the Bar), the fighter for the next
    // game, and the focused button's own words.
    {
        const v2::Box b = box(layout.actions);
        f.Panel(d, b);
        v2::Box in = v2::Inset(b, 16 * s, 14 * s);
        v2::CutTop(in, PaneHeading(d, in.min, loc::T("tournament.set.your_set"), s), 0);
        float x = in.min.x, y = in.min.y;
        const float buttonH = (compact ? 44 : 48) * s;
        for (const auto& e : rows) {
            if (BoardAreaOf(e.id) != BoardArea::Bar) continue;
            const float w = HeadingFont()->CalcTextSizeA(17 * s, FLT_MAX, 0, e.label.c_str()).x + 40 * s;
            if (x > in.min.x && x + w > in.max.x) { x = in.min.x; y += buttonH + 10 * s; }
            const v2::Box button{ImVec2(x, y), ImVec2(x + w, y + buttonH)};
            const bool hovered = f.Press(e, button), focused = e.id == f.focus;
            v2::Button(d, button, e.label, e.id == "ready" ? v2::ButtonKind::Primary : e.id == "leave" ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary,
                       focused, hovered, feedback.Enabled(e));
            if (focused && e.popout) f.choices = {button, in};
            x += w + 10 * s;
        }
        y += buttonH + 14 * s;
        // The fighter this player brings to the next game.
        if (set.fighterOpen && set.localSlot >= 0) {
            if (const auto* me = room::FindMember(room, room.localMember)) {
                const float pickH = (compact ? 64 : 84) * s;
                const v2::Box pick{ImVec2(in.min.x, y), ImVec2(in.max.x, y + pickH)};
                f.Ground(d, pick, c.frame, c.border);
                const auto look = SeatLookOf(v, *me);
                const v2::Box art{ImVec2(pick.min.x + 6 * s, pick.min.y + 6 * s), ImVec2(pick.min.x + 6 * s + pickH - 12 * s, pick.max.y - 6 * s)};
                DrawSeatScreen(d, art, SeatPicture(look, f.art), c.muted, -1, s, Facing::Right);
                const float tx = art.max.x + 12 * s, tw = pick.max.x - tx - 8 * s;
                v2::TextShrunk(d, ImVec2(tx, pick.min.y + (compact ? 10 : 16) * s), tw, loc::T("tournament.set.next_fighter"), 14 * s, 11 * s, c.muted);
                v2::TextShrunk(d, ImVec2(tx, pick.min.y + (compact ? 30 : 38) * s), tw, SeatCaption(look), 17 * s, 13 * s, c.text, HeadingFont());
                y += pickH + 12 * s;
            }
        }
        // The focused row's words, else the rule every set keeps.
        const auto* focused = f.Find(nav.Focus().c_str());
        const std::string note = focused && BoardAreaOf(focused->id) == BoardArea::Bar && !focused->detail.empty() ?
            focused->detail.substr(0, focused->detail.find('\n')) : std::string(loc::T("tournament.set.rule"));
        if (y < in.max.y - 20 * s) v2::Paragraph(d, ImVec2(in.min.x, y), in.W(), note, 15 * s, c.muted);
    }

    // The chat over the people in the set; a narrow screen keeps them one press away.
    if (layout.chat.w > 0) {
        DrawRoomChatPanel(f, box(layout.chat), true, transcript_.Unread(muted_));
        DrawRoomMembersPanel(f, box(layout.people), true);
    }
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, layout.height * s));
    ImGui::PopStyleColor();
    ImGui::PopStyleVar();
    roomBoardFocus_ = nav.Focus();
}

} }
