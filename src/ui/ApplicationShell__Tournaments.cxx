// The Tournaments area: tabs for the player's matches, a tournament's
// bracket, organizing and Setup, and the organizer's pages under Organize
// (a tournament's run page, a set, a new tournament). The Ember ID panel
// builds the rows (IdentityDesk.cxx, IdentityMatches.cxx), as it holds the
// requests they send; this panel dresses the screens and draws the bracket.
#include "ApplicationShell.hxx"
#include "BracketLayout.hxx"
#include "MenuPresentation.hxx"
#include "QrCode.hxx"
#include "ScreenPanel.hxx"
#include "TournamentMatchesScreen.hxx"
#include "TournamentDeskBoard.hxx"
#include "TournamentDeskScreen.hxx"
#include "TournamentHubScreen.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include "../common/Localization.hxx"
#include "../platform/Links.hxx"
#include <imgui.h>
#include <algorithm>
#include <cmath>
#include <iterator>
#include <map>

namespace sf4e { namespace ui {
namespace {
// The tabs, in order. The organizer's pages under Organize show none, but for the desk opened from Organize.
constexpr const char* Tabs[] = {"tournament-matches", "tm-bracket", "tournament-desk", "tm-setup"};
// The desk, or the live tournament's hub that holds it, opened from Organize.
bool OnOrganizeTab(const std::string& screen, const MenuNavigation& nav) {
    return (screen == "desk-event" || screen == IdentityPanel::HubScreenId) && nav.Parent() == "tournament-desk";
}

// The set a row is about: a set's own row, or a need about it ("dk-need:<kind>:<set>").
const netplay::DeskSet* SetOf(const ShellView& v, const std::string& row) {
    std::string id;
    if (row.compare(0, 7, "dk-set:") == 0) id = row.substr(7);
    else if (row.compare(0, 8, "dk-need:") == 0 && row.find(':', 8) != std::string::npos) id = row.substr(row.find(':', 8) + 1);
    return id.empty() ? nullptr : desk_board::FindSet(v.identity.deskSets, id);
}

// The bracket: each side's rounds as columns, the losers under the winners,
// each set a card of its two players and their games, and a line from each
// set to the one its winner goes on to. The cards are the rows, so the pad
// and speech move over them as over any list (IdentityPanel::SetRows).
// `changed`: the focus moved since the last frame, so its card scrolls into view.
// With a set card open (`opened`) the rows are its own: the bracket is drawn still, dimmed, and the card over it at its set.
void DrawBracket(const ShellView& v, const netplay::DeskEvent& event, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed,
    const DeskCardState& opened) {
    const float s = Scale();
    const auto& c = v2::Colors();
    std::vector<int> played;
    for (const auto& set : v.identity.deskSets) played.push_back(set.round);
    const int rounds = bracket::WinnersRounds(played, event.doubleElimination);
    struct Card { const MenuEntry* row; const netplay::DeskSet* set; bracket::Place at; };
    std::vector<Card> cards;
    int columns = 1;
    float winnersRows = 0;
    const bool open = !opened.set.empty();
    for (const auto& set : v.identity.deskSets) {
        const auto row = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == "dk-set:" + set.id; });
        if ((row == rows.end() && !open) || bracket::PositionOf(set.id) < 0) continue;
        cards.push_back({row == rows.end() ? nullptr : &*row, &set, bracket::PlaceOf(set.round, bracket::PositionOf(set.id), rounds)});
        columns = (std::max)(columns, cards.back().at.column + 1);
        if (!cards.back().at.losers) winnersRows = (std::max)(winnersRows, cards.back().at.row + 1);
    }
    if (cards.empty()) return;
    // The columns share the width; a row is a card and the line over it for its state.
    const float pitch = (std::min)(260 * s, ImGui::GetContentRegionAvail().x / columns), width = (std::max)(120 * s, pitch - 36 * s);
    const float card = 56 * s, unit = card + 26 * s, head = event.doubleElimination ? 26 * s : 0;
    const ImVec2 origin = ImGui::GetCursorScreenPos();
    const float losersTop = head + winnersRows * unit + 12 * s + head;
    const auto boxOf = [&](const bracket::Place& at) {
        const ImVec2 min(origin.x + at.column * pitch, origin.y + (at.losers ? losersTop : head) + at.row * unit + 18 * s);
        return v2::Box{min, ImVec2(min.x + width, min.y + card)};
    };
    auto* d = ImGui::GetWindowDrawList();
    if (event.doubleElimination) {
        v2::SectionHeading(d, origin, loc::T("tm.bracket.winners"), palette::Ember);
        v2::SectionHeading(d, ImVec2(origin.x, origin.y + losersTop - head), loc::T("tm.bracket.losers"), palette::Ember);
    }
    // The lines first, so the cards cover their ends.
    std::map<std::pair<int, int>, v2::Box> placed;
    for (const auto& k : cards) placed[{k.set->round, bracket::PositionOf(k.set->id)}] = boxOf(k.at);
    for (const auto& k : cards) {
        const auto next = bracket::Next(k.set->round, bracket::PositionOf(k.set->id), rounds, event.doubleElimination);
        const auto to = next ? placed.find(*next) : placed.end();
        if (to == placed.end()) continue;
        const auto from = boxOf(k.at);
        const ImVec2 a(from.max.x, (from.min.y + from.max.y) * .5f), b(to->second.min.x, (to->second.min.y + to->second.max.y) * .5f);
        const float mid = to->second.min.x - 14 * s;
        const ImVec2 line[] = {a, ImVec2(mid, a.y), ImVec2(mid, b.y), b};
        d->AddPolyline(line, 4, c.border, 0, 1.5f * s);
    }
    float bottom = 0;
    for (const auto& k : cards) {
        const auto box = boxOf(k.at);
        bottom = (std::max)(bottom, box.max.y - origin.y);
        const bool focused = k.row && k.row->id == nav.Focus();
        const auto hit = k.row ? PressEntry(nav, rows, *k.row, box, action, focused && changed) : EntryHit{false, false};
        const auto& set = *k.set;
        v2::CardGround(d, box, focused, hit.hovered, set.state == "playing" || set.state == "needs_review");
        // Live and disputed sets say so over the card, in words.
        if (set.state == "playing" || set.state == "needs_review")
            v2::Chip(d, ImVec2(box.min.x, box.min.y - 18 * s), loc::T(set.state == "playing" ? "desk.state.playing" : "desk.state.needs_review"),
                set.state == "playing" ? palette::Ember : c.danger);
        const bool done = set.state == "done";
        for (int slot = 0; slot < 2; ++slot) {
            const float y = box.min.y + 6 * s + slot * 24 * s, size = 16 * s;
            const bool won = done && set.scored && set.score[slot] > set.score[1 - slot];
            // The winner is in the scores too, not only in the colour.
            const std::string name = set.players[slot].empty() ? std::string(loc::T("desk.tbd")) : set.players[slot];
            const std::string score = set.scored ? std::to_string(set.score[slot]) : "-";
            const float scoreWidth = 24 * s;
            v2::Text(d, ImVec2(box.min.x + 10 * s, y), box.W() - 20 * s - scoreWidth, name, size, won ? palette::Ember : set.players[slot].empty() ? c.muted : palette::Ivory,
                nullptr, false, false);
            v2::Text(d, ImVec2(box.max.x - 10 * s - scoreWidth, y), scoreWidth, score, size, won ? palette::Ember : c.muted, nullptr, true, false);
        }
        if (focused) v2::Focus(d, box.min, box.max);
    }
    // The open card over the dimmed bracket, from its set's place.
    if (open) {
        const float right = origin.x + (std::max)(columns * pitch, ImGui::GetContentRegionAvail().x);
        d->AddRectFilled(ImVec2(origin.x - 4 * s, origin.y - 4 * s), ImVec2(right, origin.y + bottom + 8 * s), v2::color::Alpha(c.ink, .62f));
        const auto at = std::find_if(cards.begin(), cards.end(), [&](const Card& k) { return k.set->id == opened.set; });
        const auto box = at == cards.end() ? v2::Box{origin, ImVec2(origin.x + width, origin.y)} : boxOf(at->at);
        bottom = (std::max)(bottom, DrawDeskCard(v, rows, nav, action, changed, opened, box.min, box.W(), origin.x, right) - origin.y);
    }
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(columns * pitch, bottom + 8 * s));
}
}

class ApplicationShell::TournamentsScreens final : public ScreenPanel {
public:
    bool Owns(const std::string& screen) const override { return IdentityPanel::TournamentScreen(screen); }
    std::vector<MenuEntry> Rows(const ScreenFrame& f, bool, std::string& title) const override {
        // Each move between the area's pages goes in the log, for reports of a page that changed by itself.
        if (f.screen != shown_) {
            if (f.shell.chatLog_) f.shell.chatLog_("Tournaments: page " + (shown_.empty() ? std::string("(none)") : shown_) + " -> " + f.screen);
            shown_ = f.screen;
        }
        // Another tab: Organize opens the live tournament's desk again when the organizer comes back to it.
        if (!IdentityPanel::OrganizePage(f.screen)) f.shell.identity_.LeaveOrganize();
        // Organize: straight to the desk of a tournament under way.
        if (f.screen == "tournament-desk" && f.shell.identity_.EnterLiveDesk(f.view, f.shell.menu_.navigation)) return {};
        auto rows = f.shell.identity_.Rows(f.view, f.screen, title);
        // A match link's row is focused once the matches screen lists it.
        if (f.screen == "tournament-matches") {
            const auto focus = f.shell.identity_.TakeFocus(rows);
            if (!focus.empty()) f.shell.menu_.navigation.Focus(focus, rows);
        }
        // A set card just opened on the desk, or a row gone from it: its first button takes the focus.
        auto& nav = f.shell.menu_.navigation;
        if ((f.screen == "desk-event" || f.screen == "tm-bracket" || f.screen == IdentityPanel::HubScreenId) && !f.shell.identity_.DeskCard().set.empty() && !rows.empty() &&
            std::none_of(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == nav.Focus(); }))
            if (const auto first = std::find_if(rows.begin(), rows.end(), [](const MenuEntry& e) { return !e.info; }); first != rows.end()) nav.Focus(first->id, rows);
        return rows;
    }
    void Status(const ScreenFrame& f, std::string& status, Tone& tone) const override {
        std::string own; Tone ownTone = Tone::Neutral;
        if (f.shell.identity_.Status(own, ownTone, ImGui::GetTime())) { status = own; tone = ownTone; }
    }
    bool Activate(const ScreenFrame& f, const MenuAction& a, const Submit& submit) const override {
        // Who to ask for an invite to organize: Ember's Discord server.
        if (a.id == "tm-ask") {
            commands::Service r; r.service = platform::ServiceAction::OpenLink; r.link = platform::FindLink("discord"); r.generation = f.view.session.generation;
            f.shell.Send(std::move(r), submit);
            return true;
        }
        // The hub's Replays of this event: the Archive tab on the event's games.
        if (a.id == "hb-replays") {
            if (!f.view.identity.hub.archiveEvent.empty()) f.shell.archive_.OpenForEvent(f.view.identity.hub.archiveEvent, f.shell.menu_.navigation);
            return true;
        }
        f.shell.identity_.Activate(a, f.view, f.shell.menu_.navigation);
        return true;
    }
    bool Adjust(const ScreenFrame& f, const MenuAction& a, const Submit&) const override { f.shell.identity_.Accept(a, f.view); return true; }
    bool Choose(const ScreenFrame& f, const MenuAction& a, const Submit&) const override { f.shell.identity_.Accept(a, f.view); return true; }
    void Shortcut(const ScreenFrame& f, const MenuAction& a) const override { f.shell.identity_.DeskShortcut(a, f.view, f.shell.menu_.navigation); }
    // An organizer runs a tournament from a room too: X and Y on its sets are the desk's there.
    bool TakesShortcut(const ScreenFrame& f, const MenuAction& a) const override {
        return (a.delta == MenuInput::Fighter || a.delta == MenuInput::Options) &&
            (f.screen == "desk-event" || f.screen == "tm-bracket" || f.screen == "tm-setup" || f.screen == IdentityPanel::HubScreenId);
    }
    // A tournament's facts under its card, and its page as a QR code to pass on.
    GameMenu::Detail Detail(const ScreenFrame& f) const override {
        ApplicationShell* shell = &f.shell; const ShellView* view = &f.view;
        return [shell, view](const std::string& id) {
            if (id == "dk-share") {
                ImGui::Dummy(ImVec2(0, 8 * Scale()));
                DrawQrCode(shell->identity_.DeskShareLink());
                return;
            }
            if (id.compare(0, 9, "dk-event:") != 0) return;
            const auto& events = view->identity.deskEvents;
            const auto e = std::find_if(events.begin(), events.end(), [&](const netplay::DeskEvent& ev) { return ev.id == id.substr(9); });
            if (e == events.end()) return;
            ImGui::Dummy(ImVec2(0, 8 * Scale()));
            v2::Fact(loc::T("tm.draft.format"), loc::T(e->doubleElimination ? "tm.format.double" : "tm.format.single"));
            v2::Fact(loc::T("desk.draft.first_to"), loc::Tf("desk.draft.ft", e->gamesToWin));
            v2::Fact(loc::T("desk.event.signed_up"), e->cap ? loc::Tf("tm.signed_up_of", e->signedUp, e->cap) : std::to_string(e->signedUp));
            if (e->official) v2::Fact(loc::T("tm.official"), loc::T("tm.official_detail"));
        };
    }
    GameMenu::Body Body(const ScreenFrame& f) const override {
        // My matches: the match to play now as one large card, then Coming up and Done.
        if (f.screen == "tournament-matches" && f.rows && DrawsMyMatches(*f.rows)) {
            const ShellView* view = &f.view; std::string* drawn = &matchesFocus_;
            return [view, drawn](const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, float, const MenuVisualFeedback&) {
                const bool changed = nav.Focus() != *drawn;
                *drawn = nav.Focus();
                DrawMyMatches(*view, rows, nav, action, changed);
            };
        }
        // The hub: the event's sets, streams and chat; an organizer's desk is in it.
        if (f.screen == IdentityPanel::HubScreenId && f.rows && (DrawsHub(*f.rows) || DrawsDesk(*f.rows))) {
            const ShellView* view = &f.view; std::string* drawn = &hubFocus_;
            const auto card = f.shell.identity_.DeskCard();
            return [view, drawn, card](const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, float, const MenuVisualFeedback&) {
                const bool changed = nav.Focus() != *drawn;
                *drawn = nav.Focus();
                DrawHub(*view, rows, nav, action, changed, {card.set, card.fixing});
            };
        }
        // The run page: what needs the organizer, the live sets and what to call next, as the desk.
        if (f.screen == "desk-event" && f.rows && DrawsDesk(*f.rows)) {
            const ShellView* view = &f.view; std::string* drawn = &deskFocus_;
            const auto card = f.shell.identity_.DeskCard();
            return [view, drawn, card](const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, float, const MenuVisualFeedback&) {
                const bool changed = nav.Focus() != *drawn;
                *drawn = nav.Focus();
                DrawDesk(*view, rows, nav, action, changed, {card.set, card.fixing});
            };
        }
        const auto card = f.shell.identity_.DeskCard();
        if (f.screen != "tm-bracket" || !f.rows ||
            (card.set.empty() && std::none_of(f.rows->begin(), f.rows->end(), [](const MenuEntry& e) { return e.id.compare(0, 7, "dk-set:") == 0; })))
            return {};
        ApplicationShell* shell = &f.shell; const ShellView* view = &f.view; std::string* drawn = &bracketFocus_;
        return [shell, view, drawn, card](const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, float, const MenuVisualFeedback&) {
            const bool changed = nav.Focus() != *drawn;
            *drawn = nav.Focus();
            if (const auto* event = shell->identity_.DeskShown(*view)) DrawBracket(*view, *event, rows, nav, action, changed, {card.set, card.fixing});
        };
    }
    // The tabs, where the screen sits, an official tournament's badge, and what X and Y do here.
    void Dress(const ScreenFrame& f, GameMenu& menu) const override {
        const auto& identity = f.shell.identity_;
        // A tournament's desk opened from Organize is Organize's page: the tabs stay, LB and RB leave it for the others.
        const std::string at = OnOrganizeTab(f.screen, f.shell.menu_.navigation) ? std::string("tournament-desk") : f.screen;
        for (const char* tab : Tabs) {
            if (at == tab) menu.tab = static_cast<int>(menu.tabs.size());
            menu.tabs.push_back({tab, MenuScreenName(tab)});
        }
        if (menu.tab < 0) menu.tabs.clear();
        menu.eyebrow = std::string(loc::T("screen.tournaments")) + " \xC2\xB7 " + MenuScreenName(menu.tab < 0 ? std::string("tournament-desk") : at);
        const auto* event = f.screen == "desk-event" || f.screen == "desk-draft" || f.screen == "tm-bracket" ? identity.DeskShown(f.view) : nullptr;
        // The desk's header: the event's state, format and first-to, and who has checked in.
        // On a narrow screen only the state fits beside the title.
        const bool roomy = ImGui::GetIO().DisplaySize.x >= 1100 * Scale();
        if (f.screen == "desk-event" && event)
            menu.headerChips.push_back({identity.EventState(*event), event->status == "live" ? v2::Colors().ready : v2::Colors().muted});
        if (f.screen == "desk-event" && event && roomy) {
            const auto& board = f.view.identity.deskBoard;
            menu.headerChips.push_back({loc::T(event->doubleElimination ? "tm.format.double" : "tm.format.single"), v2::Colors().muted});
            menu.headerChips.push_back({loc::Tf("desk.draft.ft", event->gamesToWin), v2::Colors().muted});
            if (board.event == event->id && board.checkIn && board.entrants)
                menu.headerChips.push_back({loc::Tf("desk.checked_in", board.checkedIn, board.entrants), v2::Colors().muted});
        }
        if (event && event->official) menu.headerChips.push_back({loc::T("tm.official"), v2::TierColor(v2::Tier::Gold).stripe});
        // The hub's header: the event's state, format and first-to, and who the player is there.
        const auto& hub = f.view.identity.hub;
        if (f.screen == IdentityPanel::HubScreenId && hub.event == identity.HubEvent() && !hub.event.empty()) {
            menu.headerChips.push_back({identity.EventState({hub.event, hub.title, hub.status}), hub.status == "live" ? v2::Colors().ready : v2::Colors().muted});
            if (roomy) {
                menu.headerChips.push_back({loc::T(hub.format == "double" ? "tm.format.double" : "tm.format.single"), v2::Colors().muted});
                if (hub.gamesToWin) menu.headerChips.push_back({loc::Tf("desk.draft.ft", hub.gamesToWin), v2::Colors().muted});
            }
            if (hub.role == "organizer") menu.headerChips.push_back({loc::T("hub.role_organizer"), v2::Colors().accent});
            else if (hub.role == "streamer") menu.headerChips.push_back({loc::Tf("hub.role_streamer", hub.myStream + 1), v2::Colors().accent});
            else if (hub.role == "player") menu.headerChips.push_back({loc::T("hub.role_player"), v2::Colors().muted});
        }
        // An open set card takes B, to close it or drop its draft.
        if ((f.screen == "desk-event" || f.screen == "tm-bracket" || f.screen == IdentityPanel::HubScreenId) && !identity.DeskCard().set.empty()) menu.ownsBack = true;
        std::vector<std::pair<unsigned, std::string>> hints;
        const auto* set = SetOf(f.view, menu.navigation.Focus());
        if (f.screen == "tm-setup" && !identity.SetupNext(f.view).empty()) hints.push_back({MenuInput::Fighter, loc::T("tm.setup.fix_all")});
        const bool hubScreen = f.screen == IdentityPanel::HubScreenId;
        if ((f.screen == "desk-event" || hubScreen) && set) hints.push_back({MenuInput::Fighter, loc::T(set->held ? "desk.release" : "desk.hold")});
        const std::string& focus = menu.navigation.Focus();
        if (hubScreen && hub.role == "streamer" && focus.compare(0, 7, "hb-set:") == 0) hints.push_back({MenuInput::Fighter, loc::T("hub.watch")});
        if (hubScreen && hub.role == "organizer" && focus.compare(0, 8, "hb-chat:") == 0) hints.push_back({MenuInput::Options, loc::T("hub.chat_delete")});
        if (f.screen == "tm-bracket" && f.view.identity.deskEvents.size() > 1) hints.push_back({MenuInput::Fighter, loc::T("tm.bracket.next")});
        if ((f.screen == "desk-event" || f.screen == "tm-bracket" || hubScreen) && set) hints.push_back({MenuInput::Options, loc::T("tm.set.open")});
        menu.shortcutHints = ShortcutHints(hints);
    }
private:
    // The bracket card focused when it was last drawn, and My matches' row.
    mutable std::string bracketFocus_, matchesFocus_, deskFocus_, hubFocus_, shown_;
};

const ScreenPanel& ApplicationShell::TournamentsOwner() {
    static const TournamentsScreens owner{};
    return owner;
}
} }
