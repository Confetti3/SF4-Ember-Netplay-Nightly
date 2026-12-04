// The tournament hub drawn (reports/tourn-room/mockups: org, player-offline,
// player-stream, promote, streamer), as a hub with no room tables. The rows
// are IdentityPanel::HubRows', so the pad and speech move over them as over
// any list; Left and Right step between the columns. Everything is changed in
// place on its card or row. Only the drawing thread runs it.
#pragma once

#include "MenuNavigation.hxx"
#include "ShellView.hxx"
#include "TournamentDeskScreen.hxx"
#include <vector>

namespace sf4e { namespace ui {

// Whether `rows` are the hub's, which this draws.
bool DrawsHub(const std::vector<MenuEntry>& rows);
// An organizer's hub is the desk (DrawDesk) with the people, the streams and
// the chat under it; anyone else's has the player's set and the people on the
// left, the sets in the middle and the streams and the chat on the right.
// `changed`: the focus moved since the last frame, so its card scrolls into view.
void DrawHub(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed, const DeskCardState& card);

} }
