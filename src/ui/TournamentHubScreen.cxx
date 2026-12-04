// The tournament hub drawn (TournamentHubScreen.hxx), laid out after
// reports/tourn-room/mockups/shots: the player's set and the people on the
// left, every set of the event as a live card in the middle, the streams and
// the event chat on the right. An organizer's hub is their desk (DrawDesk)
// with the people, the streams and the chat under it. The cards are the rows.
#include "TournamentHubScreen.hxx"
#include "GameMenu.hxx"
#include "TournamentDeskBoard.hxx"
#include "Theme.hxx"
#include "V2.hxx"
#include "../common/Localization.hxx"
#include <imgui.h>
#include <algorithm>
#include <cfloat>
#include <string>

namespace sf4e { namespace ui {
namespace {
using netplay::DeskSet;

bool Starts(const std::string& id, const char* prefix) { return id.compare(0, std::char_traits<char>::length(prefix), prefix) == 0; }
const MenuEntry* RowOf(const std::vector<MenuEntry>& rows, const std::string& id) {
    const auto it = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return e.id == id; });
    return it == rows.end() ? nullptr : &*it;
}
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
ImU32 ToneOf(Tone tone) { return ImGui::ColorConvertFloat4ToU32(ToneColor(tone)); }

// What every pane draws with: the rows, the pad, the hub and the list it draws into.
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
};

// The stream a set is on (-1 none), or the stream it is on deck for.
int StreamOf(const netplay::Hub& h, const std::string& set, bool deck) {
    for (const auto& st : h.streams) if (!set.empty() && (deck ? st.onDeck : st.set) == set) return st.n;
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
    if (stream >= 0) { chip = mine ? loc::T("hub.on_stream") : loc::Tf("hub.stream_n", stream + 1); tone = c.accent; }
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
    const v2::Box card{ImVec2(x, y), ImVec2(x + w, y + 96 * s)};
    SetCard(p, h, *set, nullptr, card);
    y += card.H() + 8 * s;
    const v2::Box button{ImVec2(x, y), ImVec2(x + (std::min)(w, 260 * s), y + 40 * s)};
    const auto hit = p.Press(row, button);
    v2::Button(p.d, button, row->label, v2::ButtonKind::Primary, p.Focused(row), hit.hovered, row->enabled);
    y += button.H() + 16 * s;
}

// People: each a row with where they are; an organizer opens one in place for Make streamer 2.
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
        } else if (Starts(e.id, "hb-promote:")) {
            // The inline expand: the button, and a line saying what the role does.
            const v2::Box b{ImVec2(x + 12 * s, y), ImVec2(x + (std::min)(w, 280 * s), y + 34 * s)};
            const auto hit = p.Press(&e, b);
            v2::Button(p.d, b, e.label, e.valueHighlighted ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, p.Focused(&e), hit.hovered, e.enabled);
            y += b.H() + 6 * s;
        }
    }
    if (any) y += 10 * s;
}

// The sets, grouped as HubRows grouped them, two across when there is room.
void Sets(const Pane& p, const netplay::Hub& h, float x, float& y, float w) {
    const float s = p.s;
    p.Heading(x, y, w, loc::T("desk.pane.live"), {});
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

// The streams: who streams each, its set now and on deck, Go now and Replays.
void Streams(const Pane& p, const netplay::Hub& h, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    p.Heading(x, y, w, loc::T("hub.streams"), {});
    for (const auto& st : h.streams) {
        const auto* row = RowOf(p.rows, "hb-stream:" + std::to_string(st.n));
        if (!row) continue;
        const auto* now = desk_board::FindSet(h.sets, st.set);
        const auto* deck = desk_board::FindSet(h.sets, st.onDeck);
        const bool mine = h.myStream == st.n;
        const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + (deck ? 92 : 70) * s)};
        p.d->AddRectFilled(b.min, b.max, c.panel, 3 * s);
        p.d->AddRect(b.min, b.max, now ? c.accent : c.border, 3 * s);
        const auto in = v2::Inset(b, 12 * s, 8 * s);
        const std::string head = row->label + " \xC2\xB7 " + row->value;
        v2::Text(p.d, in.min, in.W(), head, 13 * s, mine ? c.accentLight : c.muted, nullptr, false, false);
        if (now) {
            v2::Text(p.d, ImVec2(in.min.x, in.min.y + 20 * s), in.W() - 50 * s, loc::Tf("desk.players", Name(now->players[0]), Name(now->players[1])),
                15 * s, c.text, HeadingFont(), false, false);
            if (now->scored) v2::TextEnd(p.d, ImVec2(in.min.x, in.min.y + 20 * s), in.W(), std::to_string(now->score[0]) + "-" + std::to_string(now->score[1]), 16 * s, c.text);
        } else {
            v2::Text(p.d, ImVec2(in.min.x, in.min.y + 20 * s), in.W(), loc::T("hub.no_stream_set"), 14 * s, c.muted, nullptr, false, false);
        }
        if (deck)
            v2::Text(p.d, ImVec2(in.min.x, in.min.y + 46 * s), in.W(),
                std::string(loc::T("hub.on_deck")) + ": " + loc::Tf("desk.players", Name(deck->players[0]), Name(deck->players[1])), 13 * s, ToneOf(Tone::Pending), nullptr, false, false);
        y += b.H() + 8 * s;
        if (const auto* go = RowOf(p.rows, "hb-go-now:" + std::to_string(st.n))) {
            const v2::Box gb{ImVec2(x, y), ImVec2(x + (std::min)(w, 160 * s), y + 34 * s)};
            const auto hit = p.Press(go, gb);
            v2::Button(p.d, gb, go->label, v2::ButtonKind::Primary, p.Focused(go), hit.hovered, go->enabled);
            y += gb.H() + 8 * s;
        }
    }
    if (const auto* replays = RowOf(p.rows, "hb-replays")) {
        const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 38 * s)};
        const auto hit = p.Press(replays, b);
        v2::Button(p.d, b, replays->label, v2::ButtonKind::Secondary, p.Focused(replays), hit.hovered, replays->enabled);
        y += b.H() + 8 * s;
    }
    y += 8 * s;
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
        const auto hit = p.Press(say, b);
        p.d->AddRectFilled(b.min, b.max, c.frame, 3 * s);
        p.d->AddRect(b.min, b.max, p.Focused(say) || hit.hovered ? c.accent : c.border, 3 * s);
        v2::Text(p.d, ImVec2(b.min.x + 10 * s, b.min.y + 9 * s), b.W() - 20 * s, say->label, 14 * s, say->enabled ? c.muted : c.border, nullptr, false, false);
        if (p.Focused(say)) v2::Focus(p.d, b.min, b.max);
        y = b.max.y + 10 * s;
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
    const float s = Scale();
    auto* d = ImGui::GetWindowDrawList();
    const auto& h = v.identity.hub;
    const Pane p{v, rows, nav, action, changed, d, s};
    // An organizer's desk in place first; with a set card open only it is drawn.
    if (h.role == "organizer" && DrawsDesk(rows)) {
        DrawDesk(v, rows, nav, action, changed, card);
        if (!card.set.empty()) return;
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
        if (h.role != "organizer") MySet(p, h, colX[k], colY[k], colW[k]);
        People(p, colX[k], colY[k], colW[k]);
    }
    if (h.role == "organizer") {
        // Beside the desk above: the streams in the middle, the chat on the right.
        const int k = column(1);
        Streams(p, h, colX[k], colY[k], colW[k]);
    } else {
        const int k = column(1);
        Sets(p, h, colX[k], colY[k], colW[k]);
    }
    {
        const int k = column(2);
        if (h.role != "organizer") Streams(p, h, colX[k], colY[k], colW[k]);
        Chat(p, colX[k], colY[k], colW[k]);
    }
    const float bottom = (std::max)({colY[0], colY[1], colY[2]});
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, bottom - origin.y + 8 * s));
}

} }
