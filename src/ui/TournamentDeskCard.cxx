// A set card opened on the desk (TournamentDeskScreen.hxx), drawn over the
// desk where the set's card is, as wide as it needs: the set's players,
// fighters, score and games, then its actions as buttons on the card. While its
// result is being fixed (IdentityDeskCard.cxx) each score is a stepper where
// the score stands, the player ahead is marked the winner on their line, the other
// changes are buttons under them, and Save and Cancel close the card's foot.
// The rows are the card's own (IdentityPanel::CardRows). Only the drawing
// thread runs it.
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
#include <string>

namespace sf4e { namespace ui {
namespace {
using netplay::DeskSet;

ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }
const MenuEntry* RowOf(const std::vector<MenuEntry>& rows, const std::string& id) {
    const auto it = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == id; });
    return it == rows.end() ? nullptr : &*it;
}
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
std::pair<int, std::string> FighterOf(const std::string& code) {
    if (code.empty()) return {-1, {}};
    for (int id = 0; id < 64; ++id)
        if (const auto* f = selection::FindFighter(id); f && code == f->code) return {id, f->name};
    return {-1, {}};
}
// The width `text` takes at `size` in the heading font, with a little to spare.
float TextWidth(const std::string& text, float size) { return ImGui::CalcTextSize(text.c_str()).x * size / ImGui::GetFontSize() * 1.08f; }
// A board button whose label is drawn smaller when the card is too narrow for it at the button's own size.
void CardAction(ImDrawList* d, v2::Box b, const std::string& label, v2::ButtonKind kind, bool focused, bool hovered, bool enabled) {
    const float s = Scale(), room = b.W() - 24 * s;
    const float need = HeadingFont()->CalcTextSizeA(17 * s, FLT_MAX, 0, label.c_str()).x;
    if (need <= room) { v2::Button(d, b, label, kind, focused, hovered, enabled); return; }
    v2::Button(d, b, {}, kind, focused, hovered, enabled);
    const auto& c = v2::Colors();
    const ImU32 ink = !enabled ? c.muted : kind == v2::ButtonKind::Danger ? c.danger : kind == v2::ButtonKind::Primary ? c.ink : c.text;
    const float size = (std::max)(11 * s, 17 * s * room / need);
    v2::Text(d, ImVec2(b.min.x + 12 * s, b.min.y + (b.H() - size) * .5f), room, label, size, ink, HeadingFont(), true);
}
bool Starts(const std::string& id, const char* prefix) { return id.compare(0, std::char_traits<char>::length(prefix), prefix) == 0; }
}

float DrawDeskCard(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed,
    const DeskCardState& card, ImVec2 anchor, float anchorW, float left, float right) {
    const auto* set = desk_board::FindSet(v.identity.deskSets, card.set);
    if (!set) return anchor.y;
    const float s = Scale();
    const auto& c = v2::Colors();
    auto* d = ImGui::GetWindowDrawList();
    const float w = (std::min)(right - left, (std::max)(anchorW, 620 * s));
    const float x = (std::max)(left, (std::min)(anchor.x, right - w)), top = anchor.y;
    const auto press = [&](const MenuEntry& e, const v2::Box& b) { return PressEntry(nav, rows, e, b, action, changed && e.id == nav.Focus()); };
    const bool fixing = card.fixing;
    // The card's ground goes under what is drawn on it, once its height is known.
    d->ChannelsSplit(2);
    d->ChannelsSetCurrent(1);
    const float pad = 16 * s, inX = x + pad, inW = w - 2 * pad;
    float y = top + 14 * s;

    // Its head: the set and round, and what the card is doing.
    const auto& sets = v.identity.deskSets;
    const std::string mode = fixing ? std::string(loc::T("desk.fix")) : std::string();
    const float modeW = mode.empty() ? 0 : v2::ChipWidth(mode) + 8 * s;
    v2::Text(d, ImVec2(inX, y), inW - modeW, loc::Tf("desk.set_title", desk_board::SetNumber(sets, set->id), set->roundLabel), 17 * s, c.text, HeadingFont(), false, false);
    if (!mode.empty()) v2::Chip(d, ImVec2(inX + inW - modeW + 8 * s, y - 1 * s), mode, c.accent);
    y += 34 * s;

    // The players: picture, name and seed, fighter, and the score; fixing, the score is a stepper and the winner is marked.
    int dq = -1; bool reset = false;
    for (int slot = 0; slot < 2; ++slot)
        if (const auto* r = RowOf(rows, "dk-fix-dq:" + std::to_string(slot)); r && r->valueHighlighted) dq = slot;
    if (const auto* r = RowOf(rows, "dk-fix-reset")) reset = r->valueHighlighted;
    for (int slot = 0; slot < 2; ++slot) {
        const float face = 46 * s, rowH = 58 * s;
        const auto fighter = FighterOf(set->characters[slot]);
        const v2::Box pic{ImVec2(inX, y), ImVec2(inX + face, y + face)};
        d->AddRectFilled(pic.min, pic.max, c.frame, 3 * s);
        if (auto* art = MenuArt(); art && fighter.first >= 0)
            if (const auto image = art->PortraitFor(fighter.first, face); image.texture && !image.missing) ImageInRect(image, pic.min, pic.max);
        d->AddRect(pic.min, pic.max, c.border, 3 * s);
        const float stepW = fixing ? 132 * s : 48 * s;
        const v2::Box who{ImVec2(pic.max.x + 8 * s, y - 4 * s), ImVec2(inX + inW - stepW - 10 * s, y + face + 4 * s)};
        const float nx = who.min.x + 6 * s;
        const auto* step = fixing ? RowOf(rows, "dk-fix-score:" + std::to_string(slot)) : nullptr;
        float nameW = v2::Text(d, ImVec2(nx, y + 2 * s), who.max.x - nx, Name(set->players[slot]), 17 * s, dq == slot ? c.muted : c.text, HeadingFont(), false, false);
        if (set->seeds[slot]) nameW += v2::Text(d, ImVec2(nx + nameW + 6 * s, y + 4 * s), 60 * s, loc::Tf("desk.seed", set->seeds[slot]), 13 * s, c.muted, nullptr, false, false) + 6 * s;
        if (!fighter.second.empty()) v2::Text(d, ImVec2(nx, y + 25 * s), who.max.x - nx, fighter.second, 13 * s, c.muted, nullptr, false, false);
        // The winner's mark on their own line: the player ahead on games, or the one left after a disqualification.
        const float chipX = nx + nameW + 10 * s;
        if (dq == slot) v2::Chip(d, ImVec2(chipX, y + 1 * s), loc::T("desk.fix.dq_chip"), ToneOf(Tone::Error));
        else if (!reset && ((step && step->valueHighlighted && dq < 0) || dq == 1 - slot)) v2::Chip(d, ImVec2(chipX, y + 1 * s), loc::T("desk.fix.winner"), ToneOf(Tone::Success));
        // The score, or its stepper.
        const v2::Box sb{ImVec2(inX + inW - stepW, y + 2 * s), ImVec2(inX + inW, y + face - 2 * s)};
        if (step) {
            const auto hit = press(*step, sb);
            const bool focused = step->id == nav.Focus(), live = step->enabled;
            d->AddRectFilled(sb.min, sb.max, focused || hit.hovered ? c.header : c.frame, 4 * s);
            d->AddRect(sb.min, sb.max, live ? v2::color::Alpha(c.accent, .45f) : c.border, 4 * s);
            const ImU32 arrow = live ? c.accent : c.border;
            v2::Text(d, ImVec2(sb.min.x, sb.min.y + 7 * s), 30 * s, "<", 22 * s, arrow, HeadingFont(), true, false);
            v2::Text(d, ImVec2(sb.max.x - 30 * s, sb.min.y + 7 * s), 30 * s, ">", 22 * s, arrow, HeadingFont(), true, false);
            v2::Text(d, ImVec2(sb.min.x + 30 * s, sb.min.y + 3 * s), sb.W() - 60 * s, reset ? std::string("0") : step->value, 30 * s,
                live ? c.text : c.muted, HeadingFont(), true, false);
            if (focused) v2::Focus(d, sb.min, sb.max);
        } else {
            v2::TextEnd(d, ImVec2(inX, y + 4 * s), inW, set->scored ? std::to_string(set->score[slot]) : std::string("-"), 30 * s, c.text);
        }
        y += rowH;
    }

    // Its games so far.
    {
        float gx = inX;
        int number = 0;
        for (const int r : set->results) {
            ++number;
            const std::string chip = r == 2 ? loc::Tf("desk.game_review", number) : loc::Tf("desk.game_won", number, Name(set->players[r]));
            if (gx + v2::ChipWidth(chip) > inX + inW) break;
            gx += v2::Chip(d, ImVec2(gx, y), chip, r == 2 ? ToneOf(Tone::Error) : ToneOf(Tone::Success)) + 4 * s;
        }
        if (number) y += 30 * s;
    }
    d->AddRectFilled(ImVec2(inX, y), ImVec2(inX + inW, y + 1 * s), c.border);
    y += 12 * s;

    // The organizer's own set warns before anything is decided on it.
    if (const auto* own = RowOf(rows, "dk-own")) {
        y += v2::Paragraph(d, ImVec2(inX, y), inW, own->label, 14 * s, ToneOf(Tone::Pending)) + 10 * s;
    }
    // The buttons on the card, in rows as they fit: the set's actions, or the changes to its result.
    const auto foot = [&](const MenuEntry& e) {
        return e.id == "dk-close" || e.id == "dk-fix-save" || e.id == "dk-fix-cancel" || Starts(e.id, "dk-fix-score:");
    };
    const float bh = 40 * s, gap = 8 * s;
    float bx = inX;
    bool any = false;
    for (const auto& e : rows) {
        if (foot(e) || e.info) continue;
        const float bw = (std::min)(inW, TextWidth(e.label, 17 * s) + 32 * s);
        if (bx > inX && bx + bw > inX + inW) { bx = inX; y += bh + gap; }
        const v2::Box b{ImVec2(bx, y), ImVec2(bx + bw, y + bh)};
        const auto hit = press(e, b);
        // A chosen change, or an action waiting for its Confirm, in the danger tone.
        CardAction(d, b, e.label, e.valueHighlighted ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, e.id == nav.Focus(), hit.hovered, e.enabled);
        if (e.valueHighlighted) d->AddRect(b.min, b.max, c.danger, 4 * s, 0, 2 * s);
        bx += bw + gap; any = true;
    }
    if (any) y += bh + 12 * s;

    // What the focused button does, in words.
    if (const auto* focused = RowOf(rows, nav.Focus()); focused && !focused->detail.empty()) {
        y += v2::Paragraph(d, ImVec2(inX, y), inW, focused->detail.substr(0, focused->detail.find('\n')), 14 * s, c.muted) + 10 * s;
    }

    // The card's foot: Save (which says what it saves, then asks once more) and Cancel; or Close.
    {
        float fx = inX;
        for (const char* id : {"dk-fix-save", "dk-fix-cancel", "dk-close"}) {
            const auto* e = RowOf(rows, id);
            if (!e) continue;
            const bool save = e->id == "dk-fix-save";
            const float bw = (std::min)(inW, (std::max)(save ? 240 * s : 120 * s, TextWidth(e->label, 17 * s) + 36 * s));
            // A button that does not fit beside the one before goes under it.
            if (fx > inX && fx + bw > inX + inW) { fx = inX; y += 44 * s + gap; }
            const v2::Box b{ImVec2(fx, y), ImVec2(fx + bw, y + 44 * s)};
            const auto hit = press(*e, b);
            const auto kind = save ? (e->valueHighlighted ? v2::ButtonKind::Danger : v2::ButtonKind::Primary) : v2::ButtonKind::Secondary;
            CardAction(d, b, e->label, kind, e->id == nav.Focus(), hit.hovered, e->enabled);
            if (save && e->valueHighlighted) d->AddRect(b.min, b.max, c.danger, 4 * s, 0, 2 * s);
            fx += bw + gap;
        }
        if (fx > inX) y += 44 * s;
    }
    y += 16 * s;

    // The ground under it all, lifted off the dimmed desk.
    d->ChannelsSetCurrent(0);
    const v2::Box b{ImVec2(x, top), ImVec2(x + w, y)};
    d->AddRectFilled(ImVec2(b.min.x + 6 * s, b.min.y + 8 * s), ImVec2(b.max.x + 6 * s, b.max.y + 8 * s), v2::color::Alpha(c.ink, .5f), 6 * s);
    d->AddRectFilled(b.min, b.max, c.panel, 6 * s);
    d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), c.accent, 4 * s);
    d->AddRect(b.min, b.max, c.accent, 6 * s, 0, 2 * s);
    d->ChannelsMerge();
    return y;
}

} }
