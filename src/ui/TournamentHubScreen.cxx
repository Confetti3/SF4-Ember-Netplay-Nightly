// The tournament hub drawn (TournamentHubScreen.hxx), laid out after
// reports/tourn-room/mockups/shots (tables, tables-send, station): the
// player's set and the people on the left; the stream tables, the open sets
// and the event's replays in the middle; the event chat on the right. An
// organizer's hub is their desk (DrawDesk) with the hub's panes in it: the
// people under Needs you, the tables over the open sets, the replays under
// the bracket and the chat in place of the desk's stream pane. The cards are the rows.
#include "TournamentHubScreen.hxx"
#include "TournamentHubPane.hxx"
#include "ChatDraftField.hxx"
#include "GameMenu.hxx"
#include "TournamentDeskBoard.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include "../common/Localization.hxx"
#include <imgui.h>
#include <imgui_internal.h>
#include <algorithm>
#include <cfloat>
#include <cstring>
#include <string>
#include <vector>

namespace sf4e { namespace ui {
namespace {
using netplay::DeskSet;

using hub_draw::Pane;
using hub_draw::RowOf;
using hub_draw::Starts;
using hub_draw::ToneOf;
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }

// The stream table a live set is on (-1 none), or the one it is on deck at.
int StreamOf(const netplay::Hub& h, const std::string& set, bool deck) {
    for (const auto& st : h.streams) {
        const auto& item = deck ? st.onDeck : st.current;
        if (!set.empty() && item.kind == netplay::HubItem::Kind::Set && item.set == set) return st.n;
    }
    return -1;
}

// One set as a card: its state chip, round, both players and the score, and where it is played.
void SetCard(const Pane& p, const netplay::Hub& h, const DeskSet& set, const MenuEntry* row, const v2::Box& b) {
    const auto& c = v2::Colors();
    const float s = p.s;
    const auto hit = p.Press(row, b);
    const bool focused = p.Focused(row);
    const int stream = StreamOf(h, set.id, false), deck = StreamOf(h, set.id, true);
    const bool mine = h.myStream >= 0 && stream == h.myStream;
    v2::CardGround(p.d, b, focused, hit.hovered, stream >= 0);
    if (stream >= 0) p.d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), c.accent, 4 * s);
    const auto in = v2::Inset(b, 12 * s, 8 * s);
    std::string chip;
    ImU32 tone = c.muted;
    if (stream >= 0) { chip = mine ? std::string(loc::T("hub.table_yours")) : loc::Tf("hub.table_n", stream + 1); tone = c.accent; }
    else if (deck >= 0) { chip = loc::T("hub.on_deck"); tone = ToneOf(Tone::Pending); }
    else if (set.state == "done") chip = loc::T("hub.done");
    else if (!set.matchId.empty()) { chip = loc::T("hub.playing"); tone = ToneOf(Tone::Success); }
    else chip = loc::T("hub.waiting");
    const float chipW = v2::ChipWidth(chip);
    v2::Text(p.d, in.min, in.W() - chipW - 8 * s, set.roundLabel, 13 * s, c.muted, nullptr, false, false);
    v2::Chip(p.d, ImVec2(in.max.x - chipW, in.min.y - 2 * s), chip, tone);
    for (int slot = 0; slot < 2; ++slot) {
        const float y = in.min.y + 22 * s + slot * 22 * s;
        const bool won = set.state == "done" && set.scored && set.score[slot] > set.score[1 - slot];
        v2::Text(p.d, ImVec2(in.min.x, y), in.W() - 30 * s, Name(set.players[slot]), 15 * s, won ? palette::Ember : c.text, HeadingFont(), false, false);
        if (set.scored) v2::TextEnd(p.d, ImVec2(in.min.x, y), in.W(), std::to_string(set.score[slot]), 16 * s, c.text);
    }
    std::string route;
    if (set.linkRttMs) route = set.linkRelayed ? loc::Tf("tournament.set.route.relayed", set.linkRttMs) : loc::Tf("tournament.set.route.direct", set.linkRttMs);
    if (!route.empty()) v2::Text(p.d, ImVec2(in.min.x, in.max.y - 16 * s), in.W(), route, 13 * s, set.linkRelayed ? ToneOf(Tone::Pending) : c.muted, nullptr, false, false);
    if (row && !row->hint.empty()) v2::TextEnd(p.d, ImVec2(in.min.x, in.max.y - 16 * s), in.W(), "A " + row->hint, 13 * s, c.accentLight);
    if (focused) v2::Focus(p.d, b.min, b.max);
}

// The player's own set: a card with its score and Go to my set room.
void MySet(const Pane& p, const netplay::Hub& h, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    if (const auto* none = RowOf(p.rows, "hb-noset")) {
        p.Heading(x, y, w, none->label, {});
        y += v2::Paragraph(p.d, ImVec2(x, y), w, none->detail, 14 * s, c.muted) + 12 * s;
        return;
    }
    const auto* row = RowOf(p.rows, "hb-myset");
    const auto* set = row ? desk_board::FindSet(h.sets, h.meSet) : nullptr;
    if (!set) return;
    p.Heading(x, y, w, row->group, set->roundLabel);
    // Where it stands at the stream tables, in the same card: its place in a queue, next, or on a table now.
    const bool seat = !row->hint.empty(), waiting = seat && row->valueHighlighted;
    const v2::Box card{ImVec2(x, y), ImVec2(x + w, y + (seat ? (waiting ? 144 : 122) : 96) * s)};
    SetCard(p, h, *set, nullptr, card);
    if (seat) {
        const float sy = card.min.y + 74 * s;
        v2::Text(p.d, ImVec2(x + 12 * s, sy), w - 24 * s, row->hint, 15 * s, c.accentLight, HeadingFont(), false, false);
        if (waiting) v2::Text(p.d, ImVec2(x + 12 * s, sy + 22 * s), w - 24 * s, loc::T("hub.seat_waiting_detail"), 13 * s, c.muted, nullptr, false, false);
    }
    y += card.H() + 8 * s;
    const v2::Box button{ImVec2(x, y), ImVec2(x + (std::min)(w, 260 * s), y + 40 * s)};
    const auto hit = p.Press(row, button);
    v2::Button(p.d, button, seat ? std::string(loc::T("hub.go_to_set_room")) : row->label, v2::ButtonKind::Primary, p.Focused(row), hit.hovered, row->enabled);
    y += button.H() + 16 * s;
}

// People: each a row with where they are; an organizer opens one in place to make them a streamer.
void People(const Pane& p, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    bool any = false;
    for (const auto& e : p.rows) {
        if (Starts(e.id, "hb-person:")) {
            if (!any) { p.Heading(x, y, w, loc::T("hub.people"), {}); any = true; }
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 34 * s)};
            const auto hit = p.Press(e.info ? nullptr : &e, b);
            const bool focused = p.Focused(&e);
            p.d->AddRectFilled(b.min, b.max, focused || hit.hovered ? c.hover : c.panel, 2 * s);
            const auto in = v2::Inset(b, 10 * s, 8 * s);
            const float vw = e.value.empty() ? 0 : v2::ChipWidth(e.value) + 8 * s;
            v2::Text(p.d, in.min, in.W() - vw, e.label, 15 * s, c.text, nullptr, false, false);
            if (!e.value.empty()) v2::Chip(p.d, ImVec2(in.max.x - vw + 8 * s, in.min.y - 2 * s), e.value, e.valueHighlighted ? c.accent : c.muted);
            if (focused) v2::Focus(p.d, b.min, b.max);
            y += b.H() + 4 * s;
        } else if (Starts(e.id, "hb-promote")) {
            // The inline expand: the button, and a line saying what the role does.
            const v2::Box b{ImVec2(x + 12 * s, y), ImVec2(x + (std::min)(w, 280 * s), y + 34 * s)};
            const auto hit = p.Press(&e, b);
            v2::Button(p.d, b, e.label, e.valueHighlighted ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, p.Focused(&e), hit.hovered, e.enabled);
            y += b.H() + 6 * s;
        }
    }
    if (any) y += 10 * s;
}

// An organizer's tables without their streamer: a card each saying how many sets wait, with
// Play off stream and Move to table M as buttons in it, in a row that wraps.
void AwayCards(const Pane& p, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    for (const auto& e : p.rows) {
        if (!Starts(e.id, "hb-away:")) continue;
        const std::string n = e.id.substr(8);
        std::vector<const MenuEntry*> buttons;
        for (const auto& b : p.rows)
            if (b.id == "hb-away-off:" + n || Starts(b.id, ("hb-away-move:" + n + ":").c_str())) buttons.push_back(&b);
        // The buttons' rows first, to size the card.
        float bx = x + 14 * s, rowsH = 36 * s;
        for (const auto* b : buttons) {
            const float bw = ImGui::CalcTextSize(b->label.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
            if (bx > x + 14 * s && bx + bw > x + w - 14 * s) { bx = x + 14 * s; rowsH += 36 * s; }
            bx += bw + 6 * s;
        }
        const float dh = ImGui::GetFont()->CalcTextSizeA(14 * s, FLT_MAX, w - 28 * s, e.detail.c_str()).y * 1.45f;
        const v2::Box card{ImVec2(x, y), ImVec2(x + w, y + 10 * s + 24 * s + dh + 8 * s + rowsH + 6 * s)};
        v2::CardGround(p.d, card, false, false, true);
        p.d->AddRectFilled(card.min, ImVec2(card.min.x + 4 * s, card.max.y), ToneOf(Tone::Pending), 4 * s);
        const auto in = v2::Inset(card, 14 * s, 10 * s);
        v2::Text(p.d, in.min, in.W(), e.label, 16 * s, c.text, HeadingFont(), false, false);
        v2::Paragraph(p.d, ImVec2(in.min.x, in.min.y + 24 * s), in.W(), e.detail, 14 * s, c.muted);
        float by = in.min.y + 24 * s + dh + 8 * s;
        bx = in.min.x;
        for (const auto* b : buttons) {
            const float bw = ImGui::CalcTextSize(b->label.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
            if (bx > in.min.x && bx + bw > in.max.x) { bx = in.min.x; by += 36 * s; }
            bx += p.Button(b, bx, by, 30 * s, b->id.compare(0, 12, "hb-away-off:") == 0 ? v2::ButtonKind::Primary : v2::ButtonKind::Secondary) + 6 * s;
        }
        y += card.H() + 8 * s;
    }
}

// The sets, grouped as HubRows grouped them, two across when there is room.
void Sets(const Pane& p, const netplay::Hub& h, float x, float& y, float w) {
    const float s = p.s;
    p.Heading(x, y, w, loc::T("hub.open_sets"), {});
    const int across = w / s >= 620 ? 2 : 1;
    const float cardW = (w - (across - 1) * 10 * s) / across, cardH = 96 * s;
    std::string group;
    int at = 0;
    for (const auto& e : p.rows) {
        if (!Starts(e.id, "hb-set:")) continue;
        const auto* set = desk_board::FindSet(h.sets, e.id.substr(7));
        if (!set) continue;
        if (e.group != group) {
            if (at) y += ((at + across - 1) / across) * (cardH + 10 * s);
            at = 0; group = e.group;
            v2::Text(p.d, ImVec2(x, y), w, group, 14 * s, v2::Colors().muted, HeadingFont(), false, false);
            y += 24 * s;
        }
        const float cx = x + (at % across) * (cardW + 10 * s), cy = y + (at / across) * (cardH + 10 * s);
        ++at;
        SetCard(p, h, *set, &e, v2::Box{ImVec2(cx, cy), ImVec2(cx + cardW, cy + cardH)});
    }
    if (at) y += ((at + across - 1) / across) * (cardH + 10 * s);
    if (group.empty()) { v2::Text(p.d, ImVec2(x, y), w, loc::T("desk.no_sets"), 14 * s, v2::Colors().muted, nullptr, false, false); y += 26 * s; }
}

// The chat's box while it is written in (MenuEntry::inPlace): a field over the menu's draft in the
// box's place, the messages still above it. The keyboard types into it, Enter sends and Escape
// leaves; a pad's on-screen keyboard (GameMenu) types into the same draft, which the field follows.
// What the field last held, to tell the on-screen keyboard's typing from its own: the drawing thread's.
std::string sayFieldText;
void SayField(const Pane& p, const MenuEntry& say, const v2::Box& b) {
    const float s = p.s;
    std::vector<char> buffer(say.textLimit + 1, 0);
    std::strncpy(buffer.data(), p.nav.Draft().c_str(), say.textLimit);
    ImGui::SetCursorScreenPos(b.min);
    ImGui::PushStyleVar(ImGuiStyleVar_FramePadding, ImVec2(10 * s, (std::max)(2 * s, (b.H() - ImGui::GetFontSize()) * .5f)));
    ImGui::PushStyleColor(ImGuiCol_FrameBg, ImGui::ColorConvertU32ToFloat4(v2::Colors().frame));
    // Only the keyboard writes in the field itself; it takes the keys while nothing else holds them.
    const bool keys = KeyboardPrompts();
    const auto field = DrawChatDraftField("##hub-chat", buffer.data(), buffer.size(), b.W(), keys && !ImGui::IsAnyItemActive(), sayFieldText != p.nav.Draft());
    const bool hovered = ImGui::IsItemHovered();
    ImGui::PopStyleColor(); ImGui::PopStyleVar();
    if (field.edited) p.nav.Draft(buffer.data());
    sayFieldText = p.nav.Draft();
    if (!keys) p.d->AddRect(field.min, field.max, palette::Ember, 4 * s, 0, 2 * s);
    // The room left in the message, at the right under the box's edge.
    const auto counter = ChatCounterOf(static_cast<int>(say.textLimit) - static_cast<int>(p.nav.Draft().size()));
    p.d->AddText(ImVec2(field.max.x - counter.width, field.max.y + 2 * s), counter.color, counter.text.c_str());
    // A click elsewhere in the hub leaves the box, as Escape does.
    if (ImGui::IsMouseClicked(ImGuiMouseButton_Left) && ImGui::IsWindowHovered() && !hovered) p.nav.Cancel();
}
// Typing on the box while it has the focus starts writing in it, with what was typed.
void StartTyping(const Pane& p, const MenuEntry& say) {
    const auto& typed = ImGui::GetIO().InputQueueCharacters;
    if (!p.Focused(&say) || !say.enabled || typed.empty() || !KeyboardPrompts() || ImGui::IsAnyItemActive()) return;
    std::string text;
    for (const ImWchar ch : typed) {
        if (ch < 0x20) continue;
        char utf8[5] = {};
        ImTextCharToUtf8(utf8, ch);
        text += utf8;
    }
    if (text.empty() || text == " ") return;
    p.nav.Choose(p.rows);
    if (p.nav.Editing() && p.nav.EditingId() == say.id) p.nav.Draft(text.substr(0, say.textLimit));
}

// The event chat: the last messages, name then text, and the line to type into under them.
void Chat(const Pane& p, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    p.Heading(x, y, w, loc::T("hub.chat"), {});
    const float top = y;
    y += 8 * s;
    for (const auto& e : p.rows) {
        if (e.id == "hb-chat-none") {
            v2::Text(p.d, ImVec2(x + 10 * s, y), w - 20 * s, e.label, 14 * s, c.muted, nullptr, false, false);
            y += 24 * s;
            continue;
        }
        if (!Starts(e.id, "hb-chat:")) continue;
        // An armed message says Delete in red where its sender's name was.
        const bool armed = e.valueHighlighted;
        const std::string& name = e.label;
        const float nameW = ImGui::CalcTextSize(name.c_str()).x * 14 * s / ImGui::GetFontSize() + 8 * s;
        const float th = ImGui::GetFont()->CalcTextSizeA(14 * s, FLT_MAX, w - 28 * s - nameW, e.detail.c_str()).y * 1.45f;
        const v2::Box b{ImVec2(x + 4 * s, y - 2 * s), ImVec2(x + w - 4 * s, y + (std::max)(20 * s, th) + 4 * s)};
        const auto hit = p.Press(e.info ? nullptr : &e, b);
        if (p.Focused(&e) || hit.hovered) p.d->AddRectFilled(b.min, b.max, c.hover, 2 * s);
        v2::Text(p.d, ImVec2(x + 10 * s, y), nameW, name, 14 * s, armed ? c.danger : c.accentLight, HeadingFont(), false, false);
        v2::Paragraph(p.d, ImVec2(x + 10 * s + nameW, y), w - 28 * s - nameW, e.detail, 14 * s, c.text);
        if (p.Focused(&e)) v2::Focus(p.d, b.min, b.max);
        y = b.max.y + 6 * s;
    }
    if (const auto* say = RowOf(p.rows, "hb-chat-say")) {
        const v2::Box b{ImVec2(x + 10 * s, y + 4 * s), ImVec2(x + w - 10 * s, y + 40 * s)};
        if (p.nav.Editing() && p.nav.EditingId() == say->id) SayField(p, *say, b);
        else {
            const auto hit = p.Press(say, b);
            p.d->AddRectFilled(b.min, b.max, c.frame, 3 * s);
            p.d->AddRect(b.min, b.max, p.Focused(say) || hit.hovered ? c.accent : c.border, 3 * s);
            v2::Text(p.d, ImVec2(b.min.x + 10 * s, b.min.y + (b.H() - 14 * s) * .5f), b.W() - 20 * s, say->label, 14 * s, say->enabled ? c.muted : c.border, nullptr, false, false);
            if (p.Focused(say)) v2::Focus(p.d, b.min, b.max);
            StartTyping(p, *say);
        }
        y = b.max.y + 6 * s;
        // Why the last message did not go (too fast, too long), under the box, in place.
        if (const auto* note = RowOf(p.rows, "hb-chat-note")) {
            y += v2::Paragraph(p.d, ImVec2(x + 10 * s, y), w - 20 * s, note->label, 13 * s, ToneOf(Tone::Error)) + 2 * s;
        }
        y += 4 * s;
    }
    p.d->AddRect(ImVec2(x, top), ImVec2(x + w, y), c.border, 3 * s);
    y += 10 * s;
}
}

bool DrawsHub(const std::vector<MenuEntry>& rows) {
    return std::any_of(rows.begin(), rows.end(), [](const MenuEntry& e) {
        return e.id.compare(0, 3, "hb-") == 0 && e.id != "hb-loading" && e.id != "hb-retry";
    });
}

void DrawHub(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed, const DeskCardState& card) {
    const HubSizeScope step;
    const float s = Scale();
    auto* d = ImGui::GetWindowDrawList();
    const auto& h = v.identity.hub;
    const Pane p{v, rows, nav, action, changed, d, s};
    // An organizer's hub is their desk with the hub's panes in it; with a set card open only it takes presses.
    if (h.role == "organizer" && DrawsDesk(rows)) {
        DeskHubPanes panes;
        panes.left = [&](float x, float& y, float w) { AwayCards(p, x, y, w); People(p, x, y, w); };
        panes.centre = [&](float x, float& y, float w) { hub_draw::Tables(p, x, y, w); };
        panes.centreEnd = [&](float x, float& y, float w) { hub_draw::Replays(p, x, y, w); };
        panes.right = [&](float x, float& y, float w) { Chat(p, x, y, w); };
        DrawDesk(v, rows, nav, action, changed, card, &panes);
        return;
    }
    const ImVec2 origin = ImGui::GetCursorScreenPos();
    const float width = ImGui::GetContentRegionAvail().x, gap = 16 * s;
    // Three columns from 1100 logical pixels (1280x800 included), two from 760, else one under the other.
    const bool wide = width / s >= 1100, mid = width / s >= 760;
    float colW[3], colX[3];
    if (wide) {
        colW[0] = (std::max)(280 * s, width * .25f); colW[2] = (std::max)(300 * s, width * .27f);
        colW[1] = width - colW[0] - colW[2] - 2 * gap;
        colX[0] = origin.x; colX[1] = colX[0] + colW[0] + gap; colX[2] = colX[1] + colW[1] + gap;
    } else if (mid) {
        colW[0] = colW[2] = (width - gap) * .42f; colW[1] = width - colW[0] - gap;
        colX[0] = colX[2] = origin.x; colX[1] = origin.x + colW[0] + gap;
    } else {
        colW[0] = colW[1] = colW[2] = width; colX[0] = colX[1] = colX[2] = origin.x;
    }
    const auto column = [&](int k) { return wide ? k : mid ? (k == 1 ? 1 : 0) : 0; };
    float colY[3] = {origin.y, origin.y, origin.y};
    {
        const int k = column(0);
        AwayCards(p, colX[k], colY[k], colW[k]);
        MySet(p, h, colX[k], colY[k], colW[k]);
        People(p, colX[k], colY[k], colW[k]);
    }
    {
        // The stream tables first, then the open sets, then the event's replays.
        const int k = column(1);
        hub_draw::Tables(p, colX[k], colY[k], colW[k]);
        Sets(p, h, colX[k], colY[k], colW[k]);
        hub_draw::Replays(p, colX[k], colY[k], colW[k]);
    }
    {
        const int k = column(2);
        Chat(p, colX[k], colY[k], colW[k]);
    }
    const float bottom = (std::max)({colY[0], colY[1], colY[2]});
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, bottom - origin.y + 8 * s));
}

} }
