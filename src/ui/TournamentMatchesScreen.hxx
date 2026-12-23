// My matches drawn (reports/tourn-room-mockups/my-matches.html): the started
// match or the one to play now as one large card with its buttons, then
// Coming up and Done, and beside them the focused match's facts and the
// screen's other rows. The rows are IdentityPanel::MatchesRows', so the pad
// and speech move over them as over any list. Only the drawing thread runs it.
#pragma once

#include "MenuNavigation.hxx"
#include "ShellView.hxx"
#include <vector>

namespace sf4e { namespace ui {

// Whether `rows` are the matches screen's list of matches, which this draws.
bool DrawsMyMatches(const std::vector<MenuEntry>& rows);
// The rows of no match (the right column) step Left to the first match button: on the large
// card it stands higher than a direction by placement reaches, past any match card beside the
// column. A row that already names its Left neighbour keeps it.
void LinkMyMatches(std::vector<MenuEntry>& rows);
// `changed`: the focus moved since the last frame, so its row scrolls into view.
void DrawMyMatches(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed);

} }
