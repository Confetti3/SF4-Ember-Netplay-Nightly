// The organizer's run page drawn as a desk
// (reports/tourn-room-mockups/organizer-desk.html): what needs them, the
// sets under way with their score and games, and what to call next with the
// event's own rows under it. The rows are IdentityPanel::DeskRows', so the
// pad and speech move over them as over any list; Left and Right step between
// the columns. Only the drawing thread runs it.
#pragma once

#include "MenuNavigation.hxx"
#include "ShellView.hxx"
#include <vector>

namespace sf4e { namespace ui {

// Whether `rows` are a run page with sets, which this draws.
bool DrawsDesk(const std::vector<MenuEntry>& rows);
// `changed`: the focus moved since the last frame, so its card scrolls into view.
void DrawDesk(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed);

} }
