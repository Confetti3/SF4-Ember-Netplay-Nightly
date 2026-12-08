// The organizer's run page drawn as a desk (TournamentDeskScreen.hxx), laid
// out as reports/tourn-room-mockups/organizer-desk.html: Needs you and Done
// recently on the left, the live sets and the mini bracket in the middle, Up
// next, the stream and the event on the right. What each pane holds comes
// from desk_board (TournamentDeskBoard.hxx); the cards are the rows.
#include "TournamentDeskScreen.hxx"
#include "FighterSelector.hxx"
#include "GameMenu.hxx"
#include "SelectionArt.hxx"
#include "TournamentDeskBoard.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include "../common/FighterCatalog.hxx"
#include "../common/Localization.hxx"
#include <imgui.h>
#include <algorithm>
#include <cfloat>
#include <cstdio>
#include <ctime>
#include <string>

namespace sf4e { namespace ui {
namespace {
using namespace desk_board;
using netplay::DeskSet;

constexpr const char* SetPrefix = "dk-set:";
bool IsSetRow(const MenuEntry& e) { return e.id.compare(0, 7, SetPrefix) == 0; }
ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }
const MenuEntry* RowOf(const std::vector<MenuEntry>& rows, const std::string& id) {
    const auto it = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == id; });
    return it == rows.end() ? nullptr : &*it;
}
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
std::string Clock(std::uint64_t since, std::uint64_t now) {
    if (!since || now <= since) return {};
    const auto s = now - since;
    char text[16];
    std::snprintf(text, sizeof text, "%llu:%02llu", static_cast<unsigned long long>(s / 60), static_cast<unsigned long long>(s % 60));
    return text;
}
// A break between stream sets in words: Off, 30 s, 2 min.
std::string BreakText(unsigned seconds) {
    if (!seconds) return loc::T("desk.stream.break_off");
    return seconds % 60 ? loc::Tf("desk.stream.seconds", seconds) : loc::Tf("desk.stream.minutes", seconds / 60);
}
std::string Ago(std::uint64_t at, std::uint64_t now) {
    if (!at || now <= at + 59) return loc::T("desk.ago_now");
    return loc::Tf("desk.ago_min", (now - at) / 60);
}
// The fighter of a code (`RYU`), its native ID and name; -1 when unknown.
std::pair<int, std::string> FighterOf(const std::string& code) {
    if (code.empty()) return {-1, {}};
    for (int id = 0; id < 64; ++id)
        if (const auto* f = selection::FindFighter(id); f && code == f->code) return {id, f->name};
    return {-1, {}};
}
std::string NeedTag(NeedKind kind) {
    switch (kind) {
    case NeedKind::Review: return loc::T("desk.need.review");
    case NeedKind::NotCheckedIn: return loc::T("desk.need.not_checked_in");
    case NeedKind::Waiting: return loc::T("desk.need.waiting");
    case NeedKind::NotReached: return loc::T("desk.need.not_reached");
    case NeedKind::Held: return loc::T("desk.need.held");
    default: return loc::T("desk.need.no_ember_id");
    }
}
ImU32 NeedTone(NeedKind kind) {
    return kind == NeedKind::Review ? ToneOf(Tone::Error) : kind == NeedKind::Held || kind == NeedKind::NoEmberId ? v2::Colors().muted : ToneOf(Tone::Pending);
}
std::string Joined(const std::vector<std::string>& names) {
    std::string text;
    for (const auto& n : names) text += (text.empty() ? "" : ", ") + n;
    return text;
}
std::string NeedDetail(const Need& n, const DeskSet* set) {
    switch (n.kind) {
    case NeedKind::Review: return loc::T("desk.need.review_detail");
    case NeedKind::Waiting: return loc::T("desk.need.waiting_detail");
    case NeedKind::NotReached: return loc::Tf("desk.need.not_reached_detail", Joined(n.names));
    case NeedKind::Held: return loc::T("desk.need.held_detail");
    case NeedKind::NotCheckedIn: return Joined(n.names);
    default: (void)set; return loc::Tf("desk.need.no_ember_id_detail", Joined(n.names));
    }
}
std::string NeedDo(NeedKind kind) {
    switch (kind) {
    case NeedKind::Review: return loc::T("desk.need.review_do");
    case NeedKind::Waiting: return loc::T("desk.need.waiting_do");
    case NeedKind::Held: return loc::T("desk.need.held_do");
    case NeedKind::NotReached: return loc::T("desk.need.not_reached_do");
    default: return loc::T("desk.need.site_do");
    }
}
// The height `text` takes wrapped to `width` at `size`, at v2::Paragraph's 1.45 line height.
float ParagraphHeight(const std::string& text, float width, float size) {
    return ImGui::GetFont()->CalcTextSizeA(size, FLT_MAX, width, text.c_str()).y * 1.45f;
}
std::string BoxText(const Box& b) {
    switch (b.state) {
    case BoxState::Done: return loc::Tf("desk.box.done", b.number);
    case BoxState::Live: return loc::Tf("desk.box.live", b.number);
    case BoxState::Late: return loc::Tf("desk.box.late", b.number);
    case BoxState::Review: return loc::Tf("desk.box.review", b.number);
    case BoxState::Blocked: return loc::Tf("desk.box.blocked", b.number);
    case BoxState::Ready: return loc::Tf("desk.box.ready", b.number);
    default: return loc::Tf("desk.box.waits", b.number);
    }
}
}

namespace { bool hubStepped = false; }
// FontGlobalScale is what Scale() reads; pushing the font again makes ImGui take it into the font size now.
HubSizeScope::HubSizeScope() {
    if (hubStepped) return;
    hubStepped = stepped_ = true;
    was_ = ImGui::GetIO().FontGlobalScale;
    ImGui::GetIO().FontGlobalScale = was_ * HubSizeStep;
    ImGui::PushFont(ImGui::GetFont());
}
HubSizeScope::~HubSizeScope() {
    if (!stepped_) return;
    ImGui::GetIO().FontGlobalScale = was_;
    ImGui::PopFont();
    hubStepped = false;
}

bool DrawsDesk(const std::vector<MenuEntry>& rows) {
    // An open set card's rows end with its Close or Cancel.
    return std::any_of(rows.begin(), rows.end(), [](const MenuEntry& e) {
        return IsSetRow(e) || e.id.compare(0, 8, "dk-need:") == 0 || e.id == "dk-close" || e.id == "dk-fix-cancel";
    });
}

void DrawDesk(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed, const DeskCardState& card,
    const DeskHubPanes* hub) {
    const HubSizeScope step;
    const float s = Scale();
    const auto& c = v2::Colors();
    auto* d = ImGui::GetWindowDrawList();
    const ImVec2 origin = ImGui::GetCursorScreenPos();
    const float width = ImGui::GetContentRegionAvail().x, gap = 12 * s;
    const auto& sets = v.identity.deskSets;
    const auto& board = v.identity.deskBoard;
    const std::uint64_t now = v.unixNow;
    const bool wide = width / s >= 1180, mid = width / s >= 760;
    const int rounds = Rounds(board, sets);
    const bool twice = DoubleElimination(board, sets);
    // A set card open in place: the rows are its own, so the desk under it is drawn still, and dimmed.
    const bool open = !card.set.empty();
    const auto press = [&](const MenuEntry* e, const v2::Box& b) { return e ? PressEntry(nav, rows, *e, b, action, changed && e->id == nav.Focus()) : EntryHit{false, false}; };
    const auto focusedOn = [&](const MenuEntry* e) { return e && e->id == nav.Focus(); };
    // Where the open set's card is on the desk: it opens from there.
    ImVec2 anchor{}; float anchorW = 0; bool anchored = false;
    const auto mark = [&](const std::string& set, const v2::Box& b) {
        if (open && !anchored && set == card.set) { anchor = b.min; anchorW = b.W(); anchored = true; }
    };
    const auto heading = [&](float x, float& y, float w, const std::string& title, const std::string& aside) {
        const float tw = v2::SectionHeading(d, ImVec2(x, y), title, c.text);
        d->AddRectFilled(ImVec2(x, y + 22 * s), ImVec2(x + (std::min)(tw, 72 * s), y + 25 * s), c.accent);
        if (!aside.empty()) v2::Text(d, ImVec2(x + tw + 10 * s, y + 1 * s), w - tw - 10 * s, aside, 13 * s, c.muted, nullptr, false, false);
        y += 34 * s;
    };
    const auto setTitle = [&](const DeskSet& set) { return loc::Tf("desk.set_title", SetNumber(sets, set.id), set.roundLabel); };

    // The header line: the rounds now and how far the event is.
    const auto progress = ProgressOf(sets);
    float top = origin.y;
    {
        std::string nowText;
        for (const auto& label : progress.now) nowText += (nowText.empty() ? "" : ", ") + label;
        const std::string doneText = loc::Tf("desk.sets_done", progress.done, progress.total);
        // As the mockup: how far it is, with its bar under it on the left; the rounds now on the right.
        const float barW = (std::min)(320 * s, width * .45f), x = origin.x;
        // The rounds now beside the bar when they fit, else on their own lines under it.
        const std::string nowLine = nowText.empty() ? std::string() : loc::Tf("desk.now", nowText);
        const float nowW = ImGui::CalcTextSize(nowLine.c_str()).x * 14 * s / ImGui::GetFontSize();
        const bool nowBeside = nowW <= width - barW - 16 * s;
        if (!nowLine.empty() && nowBeside) v2::TextEnd(d, ImVec2(origin.x + barW + 16 * s, top), width - barW - 16 * s, nowLine, 14 * s, c.text);
        v2::Text(d, ImVec2(origin.x, top), barW, doneText, 14 * s, c.muted, nullptr, false, false);
        const float by = top + 22 * s;
        d->AddRectFilled(ImVec2(x, by), ImVec2(x + barW, by + 6 * s), c.frame, 3 * s);
        d->AddRect(ImVec2(x, by), ImVec2(x + barW, by + 6 * s), c.border, 3 * s);
        if (progress.total) d->AddRectFilled(ImVec2(x, by), ImVec2(x + barW * progress.done / progress.total, by + 6 * s), c.accent, 3 * s);
        top += 38 * s;
        if (!nowLine.empty() && !nowBeside) top += v2::Paragraph(d, ImVec2(origin.x, top - 4 * s), width, nowLine, 14 * s, c.text) + 8 * s;
    }
    float colW[3], colX[3];
    if (wide) {
        colW[0] = (std::max)(300 * s, width * .28f); colW[2] = (std::max)(280 * s, width * .23f);
        colW[1] = width - colW[0] - colW[2] - 2 * gap;
        colX[0] = origin.x; colX[1] = colX[0] + colW[0] + gap; colX[2] = colX[1] + colW[1] + gap;
    } else if (mid) {
        colW[0] = colW[2] = (width - gap) * .42f; colW[1] = width - colW[0] - gap;
        colX[0] = colX[2] = origin.x; colX[1] = origin.x + colW[0] + gap;
    } else {
        colW[0] = colW[1] = colW[2] = width; colX[0] = colX[1] = colX[2] = origin.x;
    }
    float colY[3] = {top, top, top};
    // On two columns the right one's panes go under Needs you; on one, all go under each other.
    const auto column = [&](int k) { return wide ? k : mid ? (k == 1 ? 1 : 0) : 0; };

    // Needs you: each need a card, most urgent first, the A action said on it.
    const auto needs = Needs(board, sets);
    {
        const int k = column(0);
        float& y = colY[k];
        const float x = colX[k], w = colW[k];
        const float hy = y;
        heading(x, y, w, loc::T("desk.group.needs_you"), loc::T("desk.pane.most_urgent"));
        const std::string count = std::to_string(needs.size());
        const float bw = 22 * s + 8 * s * static_cast<float>(count.size() - 1);
        d->AddRectFilled(ImVec2(x + w - bw, hy), ImVec2(x + w, hy + 22 * s), needs.empty() ? c.frame : c.accent, 11 * s);
        v2::Text(d, ImVec2(x + w - bw, hy + 3 * s), bw, count, 13 * s, needs.empty() ? c.muted : c.ink, HeadingFont(), true, false);
        if (const auto* mine = RowOf(rows, "dk-myset")) {
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 64 * s)};
            const auto hit = press(mine, b);
            v2::CardGround(d, b, mine->id == nav.Focus(), hit.hovered, true);
            d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), c.accent, 4 * s);
            const auto in = v2::Inset(b, 14 * s, 10 * s);
            v2::Text(d, in.min, in.W(), mine->label, 16 * s, c.text, HeadingFont(), false, false);
            v2::Text(d, ImVec2(in.min.x, in.min.y + 24 * s), in.W(), mine->detail.substr(0, mine->detail.find('\n')), 14 * s, c.muted, nullptr, false, false);
            if (mine->id == nav.Focus()) v2::Focus(d, b.min, b.max);
            y += b.H() + 8 * s;
        }
        if (needs.empty()) {
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 88 * s)};
            d->AddRectFilled(b.min, b.max, c.panel, 3 * s);
            d->AddRectFilled(b.min, ImVec2(b.min.x + 3 * s, b.max.y), c.ready);
            const auto in = v2::Inset(b, 14 * s, 12 * s);
            v2::Text(d, in.min, in.W(), loc::T("desk.need.none"), 20 * s, c.ready, HeadingFont(), false, false);
            v2::Paragraph(d, ImVec2(in.min.x, in.min.y + 30 * s), in.W(), loc::T("desk.need.none_detail"), 14 * s, c.muted);
            y += b.H() + 8 * s;
        }
        for (const auto& n : needs) {
            const auto* row = RowOf(rows, NeedRowId(n));
            if (!row && !open) continue;
            const auto* set = n.set.empty() ? nullptr : FindSet(sets, n.set);
            const std::string title = set ? setTitle(*set) : NeedTag(n.kind);
            const std::string detail = NeedDetail(n, set);
            const float inner = w - 28 * s;
            const float dh = ParagraphHeight(detail, inner, 14 * s);
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 10 * s + 24 * s + 24 * s + dh + 26 * s + 10 * s)};
            const auto hit = press(row, b);
            const bool focused = focusedOn(row);
            mark(n.set, b);
            v2::CardGround(d, b, focused, hit.hovered, n.kind == NeedKind::Review);
            d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), NeedTone(n.kind), 4 * s);
            const auto in = v2::Inset(b, 14 * s, 10 * s);
            v2::Chip(d, in.min, NeedTag(n.kind), NeedTone(n.kind));
            if (const auto clock = Clock(n.since, now); !clock.empty()) v2::TextEnd(d, in.min, in.W(), loc::Tf("desk.waiting_for", clock), 13 * s, c.muted);
            v2::Text(d, ImVec2(in.min.x, in.min.y + 26 * s), in.W(), title, 16 * s, c.text, HeadingFont(), false, false);
            v2::Paragraph(d, ImVec2(in.min.x, in.min.y + 50 * s), in.W(), detail, 14 * s, c.muted);
            const float ay = in.min.y + 52 * s + dh;
            d->AddCircleFilled(ImVec2(in.min.x + 9 * s, ay + 9 * s), 9 * s, c.ready);
            v2::Text(d, ImVec2(in.min.x, ay + 1 * s), 18 * s, "A", 12 * s, c.ink, HeadingFont(), true, false);
            v2::Text(d, ImVec2(in.min.x + 26 * s, ay), in.W() - 26 * s, NeedDo(n.kind), 14 * s, c.text, nullptr, false, false);
            if (focused) v2::Focus(d, b.min, b.max);
            y += b.H() + 8 * s;
        }
        // Done recently: the sets decided last, newest first.
        if (!board.done.empty()) {
            y += 8 * s;
            heading(x, y, w, loc::T("desk.pane.done_recently"), {});
            for (const auto& [id, at] : board.done) {
                const auto* set = FindSet(sets, id);
                if (!set) continue;
                const int winner = set->scored && set->score[1] > set->score[0] ? 1 : 0;
                const std::string score = set->scored ? std::to_string(set->score[winner]) + "-" + std::to_string(set->score[1 - winner]) : std::string();
                const std::string line = loc::Tf("desk.done.line", SetNumber(sets, id), Name(set->players[winner]), score);
                const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 32 * s)};
                mark(id, b);
                d->AddRectFilled(b.min, b.max, c.panel, 2 * s);
                const auto in = v2::Inset(b, 10 * s, 7 * s);
                const std::string ago = Ago(at, now);
                const float aw = ImGui::CalcTextSize(ago.c_str()).x * 14 * s / ImGui::GetFontSize();
                v2::Text(d, in.min, in.W() - aw - 8 * s, line, 14 * s, c.text, nullptr, false, false);
                v2::TextEnd(d, in.min, in.W(), ago, 14 * s, c.muted);
                y += b.H() + 4 * s;
            }
        }
        if (hub && hub->left) { y += 8 * s; hub->left(x, y, w); }
    }

    // Live sets: a grid of cards, each with its players, fighters, score, games and Discord state.
    const auto live = LiveSets(board, sets);
    {
        const int k = column(1);
        float& y = colY[k];
        const float x = colX[k], w = colW[k];
        // On the hub the stream tables come first, and the live sets are the open ones.
        if (hub && hub->centre) hub->centre(x, y, w);
        heading(x, y, w, loc::T(hub ? "hub.open_sets" : "desk.pane.live"), loc::Tf("desk.pane.live_count", live.size()));
        const int across = w / s >= 620 ? 2 : 1;
        const float cardW = (w - (across - 1) * 10 * s) / across, cardH = 238 * s;
        int at = 0;
        for (const auto& l : live) {
            const auto* row = RowOf(rows, std::string(SetPrefix) + l.set->id);
            if (!row && !open) continue;
            const auto& set = *l.set;
            const bool own = row ? row->valueHighlighted : false;
            const float cx = x + (at % across) * (cardW + 10 * s), cy = y + (at / across) * (cardH + 10 * s);
            ++at;
            const v2::Box b{ImVec2(cx, cy), ImVec2(cx + cardW, cy + cardH)};
            const auto hit = press(row, b);
            const bool focused = focusedOn(row);
            mark(set.id, b);
            v2::CardGround(d, b, focused, hit.hovered, own);
            if (own) d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), c.accent, 4 * s);
            const auto in = v2::Inset(b, 12 * s, 10 * s);
            // Its step and the stream, as chips at the head's right.
            std::vector<std::pair<std::string, ImU32>> chips;
            if (l.onStream) chips.push_back({loc::T("desk.live.on_stream"), c.accent});
            if (set.startHeld) chips.push_back({loc::T("desk.live.held_stream"), ToneOf(Tone::Pending)});
            // On deck: its line says after which set it starts.
            const bool deck = set.startHeld && board.onDeck.set == set.id && !board.streamSet.empty();
            if (own) chips.push_back({loc::T("desk.own_set"), c.accent});
            chips.push_back(l.step == LiveStep::Playing ? std::make_pair(loc::Tf("desk.live.playing", l.game), ToneOf(Tone::Pending))
                : l.step == LiveStep::BothReady ? std::make_pair(std::string(loc::T("desk.live.both_ready")), ToneOf(Tone::Success))
                : l.step == LiveStep::ReadyCheck ? std::make_pair(std::string(loc::T("desk.live.ready_check")), ToneOf(Tone::Pending))
                : std::make_pair(std::string(loc::T("desk.live.seating")), ToneOf(Tone::Pending)));
            float chipsW = 0;
            for (const auto& chip : chips) chipsW += v2::ChipWidth(chip.first) + 6 * s;
            v2::Text(d, in.min, in.W() - chipsW, setTitle(set), 15 * s, c.text, HeadingFont(), false, false);
            float chipX = in.max.x - chipsW + 6 * s;
            for (const auto& chip : chips) chipX += v2::Chip(d, ImVec2(chipX, in.min.y - 2 * s), chip.first, chip.second) + 6 * s;
            // The two players: picture, name and seed, fighter, score.
            for (int slot = 0; slot < 2; ++slot) {
                const float py = in.min.y + 30 * s + slot * 54 * s, face = 40 * s;
                const auto fighter = FighterOf(set.characters[slot]);
                const v2::Box pic{ImVec2(in.min.x, py), ImVec2(in.min.x + face, py + face)};
                d->AddRectFilled(pic.min, pic.max, c.frame, 3 * s);
                if (auto* art = MenuArt(); art && fighter.first >= 0)
                    if (const auto image = art->PortraitFor(fighter.first, face); image.texture && !image.missing) ImageInRect(image, pic.min, pic.max);
                d->AddRect(pic.min, pic.max, c.border, 3 * s);
                const float nx = pic.max.x + 10 * s, scoreW = 36 * s;
                const std::string seed = set.seeds[slot] ? " " + loc::Tf("desk.seed", set.seeds[slot]) : std::string();
                const float nameW = v2::Text(d, ImVec2(nx, py), in.max.x - nx - scoreW - ImGui::CalcTextSize(seed.c_str()).x, Name(set.players[slot]), 16 * s, c.text, HeadingFont(), false, false);
                if (!seed.empty()) v2::Text(d, ImVec2(nx + nameW, py + 2 * s), 60 * s, seed, 13 * s, c.muted, nullptr, false, false);
                if (!fighter.second.empty()) v2::Text(d, ImVec2(nx, py + 21 * s), in.max.x - nx - scoreW, fighter.second, 13 * s, c.muted, nullptr, false, false);
                v2::TextEnd(d, ImVec2(in.min.x, py + 4 * s), in.W(), std::to_string(set.score[slot]), 26 * s, c.text);
            }
            // Its games so far: who won each, or in review.
            float gy = in.min.y + 142 * s, gx = in.min.x;
            int number = 0;
            for (const int r : set.results) {
                ++number;
                const std::string chip = r == 2 ? loc::Tf("desk.game_review", number) : loc::Tf("desk.game_won", number, Name(set.players[r]));
                if (gx + v2::ChipWidth(chip) > in.max.x) break;
                gx += v2::Chip(d, ImVec2(gx, gy), chip, r == 2 ? ToneOf(Tone::Error) : ToneOf(Tone::Success)) + 4 * s;
            }
            const auto* messages = MessagesOf(board, set.id);
            std::string line;
            if (l.step == LiveStep::Playing) line = loc::Tf("desk.live.games_line", l.game, board.gamesToWin);
            else if (l.step == LiveStep::BothReady) line = loc::T("desk.live.both_ready_line");
            else if (l.step == LiveStep::ReadyCheck && messages) {
                const int ready = messages->ready[0] ? 0 : 1;
                line = loc::Tf("desk.live.ready_line", Name(set.players[ready]), Name(set.players[1 - ready]));
            } else line = loc::T("desk.live.seating_line");
            if (deck) line = loc::Tf("desk.live.held_after", SetNumber(sets, board.streamSet));
            // The connection, as the players' games last measured it.
            std::string route;
            if (set.linkRttMs) route = set.linkRelayed ? loc::Tf("tournament.set.route.relayed", set.linkRttMs) : loc::Tf("tournament.set.route.direct", set.linkRttMs);
            const float routeW = route.empty() ? 0 : ImGui::CalcTextSize(route.c_str()).x * 14 * s / ImGui::GetFontSize() + 12 * s;
            v2::Text(d, ImVec2(in.min.x, in.min.y + 172 * s), in.W() - routeW, line, 14 * s, c.muted, nullptr, false, false);
            if (!route.empty()) v2::TextEnd(d, ImVec2(in.min.x, in.min.y + 172 * s), in.W(), route, 14 * s, set.linkRelayed ? ToneOf(Tone::Pending) : c.muted);
            // Whether Discord reached both players.
            if (messages && (!messages->dm[0].empty() || !messages->dm[1].empty())) {
                const bool missed = messages->dm[0] == "refused" || messages->dm[0] == "stale" || messages->dm[1] == "refused" || messages->dm[1] == "stale";
                const std::string chip = missed ? loc::T("desk.dm.not_reached") : loc::T("desk.dm.sent");
                v2::Chip(d, ImVec2(in.max.x - v2::ChipWidth(chip), in.max.y - 22 * s), chip, missed ? ToneOf(Tone::Error) : ToneOf(Tone::Success));
            }
            if (focused) v2::Focus(d, b.min, b.max);
        }
        if (live.empty()) {
            v2::Text(d, ImVec2(x, y), w, loc::T("desk.live.none"), 15 * s, c.muted, nullptr, false, false);
            y += 30 * s;
        } else y += ((at + across - 1) / across) * (cardH + 10 * s);

        // The mini bracket: the rounds still being played, each set a box in its state.
        const std::size_t most = w / s >= 620 ? 5 : 3;
        const auto mini = Bracket(board, sets, most);
        if (!mini.columns.empty()) {
            y += 10 * s;
            heading(x, y, w, loc::T("desk.pane.bracket"), {});
            const float colGap = 8 * s, boxW = (w - (mini.columns.size() - 1) * colGap) / mini.columns.size(), boxH = 26 * s;
            std::size_t tallest = 0;
            for (const auto& col : mini.columns) tallest = (std::max)(tallest, col.boxes.size());
            for (std::size_t i = 0; i < mini.columns.size(); ++i) {
                const auto& col = mini.columns[i];
                const float bx = x + i * (boxW + colGap);
                v2::Text(d, ImVec2(bx, y), boxW, ShortRound(col.round, rounds, twice), 14 * s, c.muted, HeadingFont(), true, false);
                for (std::size_t j = 0; j < col.boxes.size(); ++j) {
                    const auto& box = col.boxes[j];
                    const v2::Box bb{ImVec2(bx, y + 24 * s + j * (boxH + 4 * s)), ImVec2(bx + boxW, y + 24 * s + j * (boxH + 4 * s) + boxH)};
                    const ImU32 tone = box.state == BoxState::Live ? ToneOf(Tone::Pending) : box.state == BoxState::Late || box.state == BoxState::Review ? ToneOf(Tone::Error)
                        : box.state == BoxState::Ready ? c.ready : c.muted;
                    const bool lit = box.state == BoxState::Live || box.state == BoxState::Late || box.state == BoxState::Review;
                    d->AddRectFilled(bb.min, bb.max, lit ? v2::color::Alpha(tone, .18f) : c.frame, 2 * s);
                    d->AddRect(bb.min, bb.max, box.onStream ? c.accentLight : c.border, 2 * s);
                    v2::Text(d, ImVec2(bb.min.x, bb.min.y + 5 * s), boxW, BoxText(box), 14 * s, lit || box.state == BoxState::Ready ? tone : c.muted, nullptr, true, false);
                }
            }
            y += 24 * s + tallest * (boxH + 4 * s) + 6 * s;
            if (!mini.doneRounds.empty()) {
                std::string done;
                for (const int round : mini.doneRounds) done += (done.empty() ? "" : ", ") + ShortRound(round, rounds, twice);
                v2::Text(d, ImVec2(x, y), w, loc::Tf("desk.bracket.done_rounds", done, mini.doneSets), 14 * s, c.muted, nullptr, false, false);
                y += 24 * s;
            }
        }
        if (hub && hub->centreEnd) { y += 8 * s; hub->centreEnd(x, y, w); }
    }

    // The stream first, in sight without scrolling; then Up next (sets to call, then later ones with what they wait for) and the event.
    {
        const int k = column(2);
        float& y = colY[k];
        const float x = colX[k], w = colW[k];
        // On the hub the stream tables hold the stream; its column starts with the chat.
        if (hub) {
            if (hub->right) hub->right(x, y, w);
        } else {
            // The stream: the set on it, the set on deck, the next one, and its queue.
            if (y > top) y += 10 * s;
            heading(x, y, w, loc::T("desk.pane.stream"), {});
            const auto* streamed = board.streamSet.empty() ? nullptr : FindSet(sets, board.streamSet);
            const auto versus = [&](const DeskSet& set) { return loc::Tf("desk.set_versus", SetNumber(sets, set.id), Name(set.players[0]), Name(set.players[1])); };
            {
                const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + (streamed ? 56 : 36) * s)};
                d->AddRectFilled(b.min, b.max, c.panel, 2 * s);
                d->AddRect(b.min, b.max, streamed ? c.accent : c.border, 2 * s);
                if (streamed) {
                    v2::Text(d, ImVec2(b.min.x + 10 * s, b.min.y + 6 * s), b.W() - 20 * s, loc::T("desk.stream.now"), 12 * s, c.accentLight, HeadingFont(), false, false);
                    v2::Text(d, ImVec2(b.min.x + 10 * s, b.min.y + 26 * s), b.W() - 70 * s, versus(*streamed), 15 * s, c.text, nullptr, false, false);
                    v2::TextEnd(d, ImVec2(b.min.x, b.min.y + 24 * s), b.W() - 10 * s, std::to_string(streamed->score[0]) + "-" + std::to_string(streamed->score[1]), 18 * s, c.text);
                } else {
                    v2::Text(d, ImVec2(b.min.x + 10 * s, b.min.y + 9 * s), b.W() - 20 * s, loc::T("desk.stream.none"), 15 * s, c.muted, nullptr, true, false);
                }
                y += b.H() + 8 * s;
            }
            // The set on stream waits on its hold with nothing on deck (the break Off): Go now starts it.
            if (const auto* go = RowOf(rows, "dk-go-now"); go && (board.onDeck.set.empty() || !FindSet(sets, board.onDeck.set))) {
                const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 42 * s)};
                const auto hit = press(go, b);
                v2::Button(d, b, go->label, v2::ButtonKind::Primary, focusedOn(go), hit.hovered, go->enabled);
                y += b.H() + 8 * s;
            }
            // On deck: both players in their room, held until the set on stream
            // ends and the break is over, or until Go now.
            if (const auto* deck = board.onDeck.set.empty() ? nullptr : FindSet(sets, board.onDeck.set)) {
                const auto& od = board.onDeck;
                const float pad = 10 * s;
                const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 180 * s)};
                d->AddRectFilled(b.min, b.max, c.panel, 3 * s);
                d->AddRectFilled(b.min, ImVec2(b.min.x + 3 * s, b.max.y), ToneOf(Tone::Pending));
                const auto in = v2::Inset(b, 12 * s, pad);
                v2::Text(d, in.min, in.W(), loc::T("desk.stream.on_deck"), 12 * s, c.muted, HeadingFont(), false, false);
                const std::string held = loc::T("desk.live.held_stream");
                v2::Chip(d, ImVec2(in.max.x - v2::ChipWidth(held), in.min.y - 3 * s), held, ToneOf(Tone::Pending));
                v2::Text(d, ImVec2(in.min.x, in.min.y + 20 * s), in.W(), versus(*deck), 15 * s, c.text, HeadingFont(), false, false);
                for (int slot = 0; slot < 2; ++slot) {
                    const float py = in.min.y + 46 * s + slot * 24 * s;
                    const bool ready = od.ready[slot];
                    const ImU32 tone = ready ? ToneOf(Tone::Success) : ToneOf(Tone::Pending);
                    d->AddCircleFilled(ImVec2(in.min.x + 5 * s, py + 9 * s), 5 * s, tone);
                    const std::string state = loc::T(ready ? "desk.stream.player_ready" : "desk.stream.player_waiting");
                    const float sw = ImGui::CalcTextSize(state.c_str()).x * 14 * s / ImGui::GetFontSize();
                    v2::Text(d, ImVec2(in.min.x + 18 * s, py), in.W() - sw - 26 * s, Name(deck->players[slot]), 14 * s, c.text, nullptr, false, false);
                    v2::TextEnd(d, ImVec2(in.min.x, py), in.W(), state, 14 * s, tone);
                }
                // When it starts: a countdown once the set on stream ended, else after which set.
                std::string when;
                if (od.startsAt && od.startsAt > now) when = loc::Tf("desk.stream.starts_in", Clock(now, od.startsAt));
                else if (!od.breakSeconds) when = loc::Tf("desk.stream.starts_after_go", streamed ? SetNumber(sets, streamed->id) : 0);
                else when = loc::Tf("desk.stream.starts_after", BreakText(od.breakSeconds), streamed ? SetNumber(sets, streamed->id) : 0);
                v2::Text(d, ImVec2(in.min.x, in.min.y + 98 * s), in.W(), when, 14 * s, c.muted, nullptr, false, false);
                if (const auto* go = RowOf(rows, "dk-go-now"); go || open) {
                    const v2::Box gb{ImVec2(in.min.x, in.max.y - 30 * s), ImVec2(in.min.x + (std::min)(in.W(), 160 * s), in.max.y)};
                    const auto hit = press(go, gb);
                    v2::Button(d, gb, go ? go->label : std::string(loc::T("desk.stream.go_now")), v2::ButtonKind::Primary, focusedOn(go), hit.hovered, !go || go->enabled);
                }
                y += b.H() + 8 * s;
                // The break after the set on stream: Off, 30 s, 60 s or 2 min; Left and Right change it.
                if (const auto* brk = RowOf(rows, "dk-break"); brk || open) {
                    const bool focused = focusedOn(brk);
                    v2::Text(d, ImVec2(x, y), w, loc::T("desk.stream.break"), 13 * s, c.muted, nullptr, false, false);
                    y += 20 * s;
                    constexpr unsigned options[] = {0, 30, 60, 120};
                    const float segW = w / 4;
                    const v2::Box all{ImVec2(x, y), ImVec2(x + w, y + 32 * s)};
                    const auto hit = press(brk, all);
                    d->AddRect(all.min, all.max, c.border, 3 * s);
                    for (int k = 0; k < 4; ++k) {
                        const v2::Box seg{ImVec2(x + k * segW, y), ImVec2(x + (k + 1) * segW, y + 32 * s)};
                        const bool on = options[k] == od.breakSeconds;
                        if (on) d->AddRectFilled(seg.min, seg.max, c.accent, 3 * s);
                        v2::Text(d, ImVec2(seg.min.x, seg.min.y + 7 * s), seg.W(), BreakText(options[k]), 14 * s, on ? c.ink : c.text, nullptr, true, false);
                    }
                    if (focused || hit.hovered) v2::Focus(d, all.min, all.max);
                    y += all.H() + 10 * s;
                }
            }
            if (const auto* nextRow = RowOf(rows, "dk-stream-next")) {
                const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 42 * s)};
                const auto hit = press(nextRow, b);
                v2::Button(d, b, nextRow->label, v2::ButtonKind::Secondary, nextRow->id == nav.Focus(), hit.hovered, nextRow->enabled);
                y += b.H() + 8 * s;
            }
            if (!board.streamQueue.empty()) {
                v2::Text(d, ImVec2(x, y), w, loc::T("desk.stream.queue"), 14 * s, c.muted, nullptr, false, false);
                y += 22 * s;
                int n = 0;
                for (const auto& id : board.streamQueue)
                    if (const auto* set = FindSet(sets, id)) {
                        v2::Text(d, ImVec2(x, y), w, std::to_string(++n) + ". " + versus(*set), 14 * s, c.text, nullptr, false, false);
                        y += 22 * s;
                    }
            }
        }
        y += 10 * s;
        heading(x, y, w, loc::T("desk.group.next"), loc::T("desk.pane.next_aside"));
        const auto next = UpNext(board, sets);
        std::size_t shown = 0;
        for (const auto& n : next) {
            const auto* row = RowOf(rows, std::string(SetPrefix) + n.set->id);
            if ((!row && !open) || shown >= 8) continue;
            ++shown;
            const auto& set = *n.set;
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 58 * s)};
            const auto hit = press(row, b);
            const bool focused = focusedOn(row);
            mark(set.id, b);
            v2::CardGround(d, b, focused, hit.hovered, false);
            const auto in = v2::Inset(b, 12 * s, 8 * s);
            const std::string call = loc::T("desk.call_short");
            const float callW = n.callable ? v2::ChipWidth(call) + 8 * s : 0;
            const std::string title = set.players[0].empty() && set.players[1].empty() ? setTitle(set)
                : loc::Tf("desk.set_versus", SetNumber(sets, set.id), Name(set.players[0]), Name(set.players[1]));
            v2::Text(d, in.min, in.W() - callW, title, 15 * s, c.text, HeadingFont(), false, false);
            std::string sub;
            if (n.callable) {
                std::vector<std::string> late;
                for (int slot = 0; slot < 2; ++slot) if (board.checkIn && !set.checkedIn[slot]) late.push_back(Name(set.players[slot]));
                sub = set.roundLabel + " \xC2\xB7 " + (late.empty() ? std::string(loc::T("desk.next.ready")) : loc::Tf("desk.next.not_checked", Joined(late)));
            } else if (set.held || set.state == "held") sub = set.roundLabel + " \xC2\xB7 " + std::string(loc::T("desk.state.held"));
            else if (n.waitsFor.size() == 1) sub = loc::Tf("desk.next.waits_one", n.waitsFor[0]);
            else if (n.waitsFor.size() >= 2) sub = loc::Tf("desk.next.waits_two", n.waitsFor[0], n.waitsFor[1]);
            else sub = set.roundLabel;
            v2::Text(d, ImVec2(in.min.x, in.min.y + 22 * s), in.W() - callW, sub, 14 * s, c.muted, nullptr, false, false);
            if (n.callable) v2::Chip(d, ImVec2(in.max.x - callW + 8 * s, in.min.y + 10 * s), call, c.accent);
            if (focused) v2::Focus(d, b.min, b.max);
            y += b.H() + 6 * s;
        }
        if (shown == 0) { v2::Text(d, ImVec2(x, y), w, loc::T("desk.next.none"), 14 * s, c.muted, nullptr, false, false); y += 26 * s; }
        else { y += v2::Paragraph(d, ImVec2(x, y + 4 * s), w, loc::T("desk.next.call_help"), 14 * s, c.muted) + 10 * s; }

        // The event's own rows: its state in words, its moves as buttons.
        bool first = true;
        for (const auto& e : rows) {
            if (e.id.compare(0, 5, "dk-e-") != 0 && e.id.compare(0, 8, "dk-move:") != 0 && e.id != "dk-start" && e.id != "dk-edit" && e.id != "dk-share") continue;
            if (first) { y += 10 * s; heading(x, y, w, loc::T("desk.group.event"), {}); first = false; }
            if (e.info) {
                v2::Text(d, ImVec2(x, y), w * .55f, e.label, 14 * s, c.muted, nullptr, false, false);
                if (!e.value.empty()) v2::TextEnd(d, ImVec2(x, y), w, e.value, 14 * s, c.text);
                y += 24 * s;
                continue;
            }
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 42 * s)};
            const auto hit = press(&e, b);
            v2::Button(d, b, e.label, e.confirm ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, e.id == nav.Focus(), hit.hovered, e.enabled);
            y += 50 * s;
        }
    }
    float bottom = (std::max)({colY[0], colY[1], colY[2]});
    // The open card over the desk, dimmed under it; a set not on the desk opens at the live sets' place.
    if (open) {
        d->AddRectFilled(ImVec2(origin.x - 4 * s, origin.y - 4 * s), ImVec2(origin.x + width + 4 * s, bottom), v2::color::Alpha(c.ink, .62f));
        if (!anchored) { anchor = ImVec2(colX[column(1)], top); anchorW = colW[column(1)]; }
        bottom = (std::max)(bottom, DrawDeskCard(v, rows, nav, action, changed, card, anchor, anchorW, origin.x, origin.x + width));
    }
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, bottom - origin.y + 8 * s));
}

} }
