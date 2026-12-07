// The organizer's run page drawn as a desk
// (reports/tourn-room-mockups/organizer-desk.html): what needs them, the
// sets under way with their score and games, and what to call next with the
// event's own rows under it. The rows are IdentityPanel::DeskRows', so the
// pad and speech move over them as over any list; Left and Right step between
// the columns. Only the drawing thread runs it.
#pragma once

#include "MenuNavigation.hxx"
#include "ShellView.hxx"
#include <imgui.h>
#include <functional>
#include <string>
#include <vector>

namespace sf4e { namespace ui {

// The hub and the desk draw one step larger than the menus' own Scale(): their
// cards set text at 13 to 16 pixels where a menu row has 18, which read small at
// 1080p. While one lives, Scale() and the font size are the step larger, so the
// cards, their text and the v2 parts in them (chips, buttons, headings) all grow
// by it. Nested scopes (the hub drawing its desk) step once.
constexpr float HubSizeStep = 1.2f;
class HubSizeScope {
public:
    HubSizeScope();
    ~HubSizeScope();
    HubSizeScope(const HubSizeScope&) = delete;
    HubSizeScope& operator=(const HubSizeScope&) = delete;
private:
    float was_ = 0;
    bool stepped_ = false;
};
// Whether `rows` are a run page with sets, which this draws.
bool DrawsDesk(const std::vector<MenuEntry>& rows);
// The set card open in place (IdentityPanel::DeskCard): its set, empty when
// none, and whether its result is being fixed. The rows are then the card's own.
struct DeskCardState { std::string set; bool fixing = false; };
// The hub's own panes inside an organizer's desk (DrawHub): each draws at x
// in width w from y and moves y on. `left` goes under Needs you, `centre`
// over the live sets (then called the open sets), `centreEnd` under the
// bracket, and `right` in place of the desk's stream pane.
struct DeskHubPanes {
    std::function<void(float x, float& y, float w)> left, centre, centreEnd, right;
};
// `changed`: the focus moved since the last frame, so its card scrolls into view.
void DrawDesk(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed, const DeskCardState& card = {},
    const DeskHubPanes* hub = nullptr);
// The open card, drawn over the desk at `anchor` (its place there), as wide as it needs between `left` and
// `right` (TournamentDeskCard.cxx). Returns where it ends.
float DrawDeskCard(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed,
    const DeskCardState& card, ImVec2 anchor, float anchorW, float left, float right);

} }
