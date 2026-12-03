// The organizer's run page drawn as a desk (TournamentDeskScreen.hxx).
#include "TournamentDeskScreen.hxx"
#include "GameMenu.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include "../common/Localization.hxx"
#include <imgui.h>
#include <algorithm>
#include <cfloat>
#include <string>

namespace sf4e { namespace ui {
namespace {
constexpr const char* SetPrefix = "dk-set:";

bool IsSetRow(const MenuEntry& e) { return e.id.compare(0, 7, SetPrefix) == 0; }
const netplay::DeskSet* SetOf(const ShellView& v, const MenuEntry& e) {
    if (!IsSetRow(e)) return nullptr;
    const auto& sets = v.identity.deskSets;
    const auto it = std::find_if(sets.begin(), sets.end(), [&](const netplay::DeskSet& s) { return s.id == e.id.substr(7); });
    return it == sets.end() ? nullptr : &*it;
}
ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }
float HeadingTitle(ImDrawList* d, ImVec2 at, const std::string& text, float s) {
    const float w = v2::SectionHeading(d, at, text, v2::Colors().text);
    d->AddRectFilled(ImVec2(at.x, at.y + 22 * s), ImVec2(at.x + (std::min)(w, 72 * s), at.y + 25 * s), v2::Colors().accent);
    return 36 * s;
}
// A set row's state: its detail's last line (IdentityPanel::SetRows).
std::string LastLine(const std::string& detail) {
    const auto at = detail.rfind('\n');
    return at == std::string::npos ? detail : detail.substr(at + 1);
}
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
// Each game as the desk shows it: who won it, a draw, or in review.
std::vector<std::pair<std::string, ImU32>> GameChips(const netplay::DeskSet& s) {
    std::vector<std::pair<std::string, ImU32>> chips;
    int number = 0;
    for (const auto& game : s.games) {
        ++number;
        if (game.state == "review") chips.push_back({loc::Tf("desk.game_review", number), ToneOf(Tone::Error)});
        else if (game.state != "accepted") continue;
        else if (game.outcome == "draw") chips.push_back({loc::Tf("desk.game_draw", number), v2::Colors().muted});
        else if (game.outcome == "p1_win" || game.outcome == "p2_win")
            chips.push_back({loc::Tf("desk.game_won", number, Name(s.players[game.outcome == "p1_win" ? 0 : 1])), ToneOf(Tone::Success)});
    }
    return chips;
}
}

bool DrawsDesk(const std::vector<MenuEntry>& rows) {
    return std::any_of(rows.begin(), rows.end(), IsSetRow);
}

void DrawDesk(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed) {
    const float s = Scale();
    const auto& c = v2::Colors();
    auto* d = ImGui::GetWindowDrawList();
    const ImVec2 origin = ImGui::GetCursorScreenPos();
    const float width = ImGui::GetContentRegionAvail().x, gap = 16 * s;
    // Three columns on a wide screen; on a narrower one the live sets beside the rest; one column on a small one.
    const int columns = width / s >= 1180 ? 3 : width / s >= 760 ? 2 : 1;

    // The rows by column, as IdentityPanel::DeskRows orders them.
    std::vector<const MenuEntry*> needs, live, done, next, event;
    for (const auto& e : rows) {
        const auto* set = SetOf(v, e);
        if (e.id == "dk-myset" || (set && (set->state == "needs_review" || set->state == "held"))) needs.push_back(&e);
        else if (set && set->state == "playing") live.push_back(&e);
        else if (set && set->state == "done") done.push_back(&e);
        else if (set) next.push_back(&e);
        else event.push_back(&e);
    }
    float colW[3] = {width, 0, 0}, colX[3] = {origin.x, origin.x, origin.x};
    if (columns == 3) {
        colW[0] = (std::max)(300 * s, width * .28f); colW[2] = (std::max)(300 * s, width * .25f); colW[1] = width - colW[0] - colW[2] - 2 * gap;
        colX[1] = origin.x + colW[0] + gap; colX[2] = colX[1] + colW[1] + gap;
    } else if (columns == 2) {
        colW[0] = (width - gap) * .42f; colW[1] = width - colW[0] - gap; colW[2] = colW[0];
        colX[1] = origin.x + colW[0] + gap; colX[2] = origin.x;
    }
    float colY[3] = {origin.y, origin.y, origin.y};
    // Where a column draws next: the first, the live sets' own, the last; stacked under each other when they share a column.
    const auto column = [&](int k) -> int { return columns == 3 ? k : columns == 2 ? (k == 1 ? 1 : 0) : 0; };
    const auto press = [&](const MenuEntry& e, const v2::Box& b) { return PressEntry(nav, rows, e, b, action, changed && e.id == nav.Focus()); };

    // A set as a card: its round and state, the two players with the score, its games, and its button.
    const auto setCard = [&](int k, const MenuEntry& e, bool large) {
        const int col = column(k);
        const auto* set = SetOf(v, e);
        const float w = colW[col], x = colX[col];
        float& y = colY[col];
        const float rowH = (large ? 34 : 24) * s;
        const auto chips = set ? GameChips(*set) : std::vector<std::pair<std::string, ImU32>>{};
        const bool own = e.valueHighlighted;
        const bool callable = set && set->state == "waiting" && !set->held;
        const float h = 16 * s + 22 * s + (set ? 2 * rowH : 24 * s) + (chips.empty() ? 0 : 30 * s) + 12 * s;
        const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + h)};
        const auto hit = press(e, b);
        const bool focused = e.id == nav.Focus();
        v2::CardGround(d, b, focused, hit.hovered, e.enabled);
        const ImU32 tone = !set ? c.accent : set->state == "needs_review" ? ToneOf(Tone::Error) : set->state == "held" ? ToneOf(Tone::Pending) :
            set->state == "playing" ? ToneOf(Tone::Success) : c.muted;
        if (own || (set && (set->state == "needs_review" || set->state == "held"))) d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), own ? c.accent : tone, 4 * s);
        const v2::Box in = v2::Inset(b, 14 * s, 12 * s);
        // The round over the players; the state, or Your set, at its right.
        const std::string state = own ? std::string(loc::T("desk.own_set")) : set ? LastLine(e.detail) : std::string();
        const float chipW = state.empty() ? 0 : (std::min)(v2::ChipWidth(state), in.W() * .45f);
        v2::Text(d, in.min, in.W() - chipW - 8 * s, set ? set->roundLabel : e.label, 15 * s, c.text, HeadingFont(), false, false);
        if (!state.empty()) v2::Chip(d, ImVec2(in.max.x - chipW, in.min.y - 2 * s), state, own ? c.accent : tone);
        float py = in.min.y + 24 * s;
        if (set) {
            const float scoreW = (large ? 40 : 30) * s;
            for (int slot = 0; slot < 2; ++slot) {
                v2::Text(d, ImVec2(in.min.x, py + (rowH - (large ? 20 : 17) * s) * .5f), in.W() - scoreW - 8 * s, Name(set->players[slot]), (large ? 20 : 17) * s,
                         c.text, HeadingFont(), false, false);
                if (set->scored || set->state == "playing") {
                    const std::string score = std::to_string(set->score[slot]);
                    v2::TextEnd(d, ImVec2(in.min.x, py), in.W(), score, (large ? 30 : 20) * s, c.text);
                }
                py += rowH;
            }
        } else {
            v2::Text(d, ImVec2(in.min.x, py), in.W(), e.detail.substr(0, e.detail.find('\n')), 15 * s, c.muted, nullptr, false, false);
            py += 24 * s;
        }
        if (!chips.empty()) {
            float cx = in.min.x;
            for (const auto& chip : chips) {
                if (cx + v2::ChipWidth(chip.first) > in.max.x) break;
                cx += v2::Chip(d, ImVec2(cx, py + 6 * s), chip.first, chip.second) + 6 * s;
            }
        }
        // A set waiting for its players is called with Select: said on its card.
        if (callable) {
            const std::string call = loc::T("desk.call_short");
            const float cw = v2::ChipWidth(call);
            v2::Chip(d, ImVec2(in.max.x - cw, in.max.y - 22 * s), call, c.accent);
        }
        if (focused) v2::Focus(d, b.min, b.max);
        y += h + 10 * s;
    };
    const auto heading = [&](int k, const char* key) {
        const int col = column(k);
        if (colY[col] > origin.y) colY[col] += 8 * s;
        colY[col] += HeadingTitle(d, ImVec2(colX[col], colY[col]), loc::T(key), s);
    };

    if (!needs.empty()) { heading(0, "desk.group.needs_you"); for (const auto* e : needs) setCard(0, *e, false); }
    if (!live.empty()) { heading(1, "desk.group.playing"); for (const auto* e : live) setCard(1, *e, columns > 1); }
    if (!next.empty()) { heading(2, "desk.group.next"); for (const auto* e : next) setCard(2, *e, false); }
    // The event's own rows: its state in words, its moves as buttons.
    if (!event.empty()) {
        heading(2, "desk.group.event");
        const int col = column(2);
        float& y = colY[col];
        const float x = colX[col], w = colW[col];
        for (const auto* e : event) {
            if (e->info) {
                v2::Text(d, ImVec2(x, y), w * .55f, e->label, 15 * s, c.muted, nullptr, false, false);
                if (!e->value.empty()) v2::TextEnd(d, ImVec2(x, y), w, e->value, 15 * s, c.text);
                y += 26 * s;
                continue;
            }
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 46 * s)};
            const auto hit = press(*e, b);
            v2::Button(d, b, e->label, e->confirm ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, e->id == nav.Focus(), hit.hovered, e->enabled);
            y += 54 * s;
        }
    }
    if (!done.empty()) { heading(1, "desk.group.done"); for (const auto* e : done) setCard(1, *e, false); }
    const float bottom = (std::max)({colY[0], colY[1], colY[2]});
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, bottom - origin.y + 8 * s));
}

} }
