// What the tournament hub's drawing files share (TournamentHubScreen.cxx,
// TournamentHubTables.cxx): the rows, the pad and the list a pane draws into.
// Only the drawing thread uses it.
#pragma once

#include "GameMenu.hxx"
#include "ShellView.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include <imgui.h>
#include <algorithm>
#include <string>
#include <vector>

namespace sf4e { namespace ui { namespace hub_draw {
inline bool Starts(const std::string& id, const char* prefix) { return id.compare(0, std::char_traits<char>::length(prefix), prefix) == 0; }
inline const MenuEntry* RowOf(const std::vector<MenuEntry>& rows, const std::string& id) {
    const auto it = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == id; });
    return it == rows.end() ? nullptr : &*it;
}
inline ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }

struct Pane {
    const ShellView& v;
    const std::vector<MenuEntry>& rows;
    MenuNavigation& nav;
    MenuAction& action;
    bool changed;
    ImDrawList* d;
    float s;
    EntryHit Press(const MenuEntry* e, const v2::Box& b) const {
        return e ? PressEntry(nav, rows, *e, b, action, changed && e->id == nav.Focus()) : EntryHit{false, false};
    }
    bool Focused(const MenuEntry* e) const { return e && e->id == nav.Focus(); }
    void Heading(float x, float& y, float w, const std::string& title, const std::string& aside) const {
        const auto& c = v2::Colors();
        const float tw = v2::SectionHeading(d, ImVec2(x, y), title, c.text);
        d->AddRectFilled(ImVec2(x, y + 22 * s), ImVec2(x + (std::min)(tw, 72 * s), y + 25 * s), c.accent);
        if (!aside.empty()) v2::Text(d, ImVec2(x + tw + 10 * s, y + 1 * s), w - tw - 10 * s, aside, 13 * s, c.muted, nullptr, false, false);
        y += 34 * s;
    }
    // A row drawn as a button of its own width at (x, y); returns its width.
    float Button(const MenuEntry* e, float x, float y, float h, v2::ButtonKind kind) const {
        if (!e) return 0;
        const std::string text = e->value.empty() ? e->label : e->label + ": " + e->value;
        const float w = ImGui::CalcTextSize(text.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
        const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + h)};
        const auto hit = Press(e, b);
        v2::Button(d, b, text, kind, Focused(e), hit.hovered, e->enabled);
        return w;
    }
};

// The stream tables (TournamentHubTables.cxx): each table a card, the open one
// full width with its queue and buttons; then, from the hub's rows, the
// event's replays with their game picks and Send rows.
void Tables(const Pane& p, float x, float& y, float w);
void Replays(const Pane& p, float x, float& y, float w);
} } }
