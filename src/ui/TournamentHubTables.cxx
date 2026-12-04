// The hub's stream tables drawn (reports/tourn-room/mockups: tables,
// tables-send, station): table 1 the organizer's, then the streamers' in
// table order, each a card with who streams it, what is on it now and on
// deck, and its queue's length. The open card goes full width and shows its
// queue and buttons in place. Then the event's replays, each with its game
// pick and, open, a Send row per table. The rows are IdentityPanel's
// (IdentityHubTables.cxx).
#include "TournamentHubPane.hxx"
#include "../common/Localization.hxx"
#include <string>

namespace sf4e { namespace ui {
std::string HubItemText(const netplay::Hub& h, const netplay::HubItem& item);
std::string HubTableWho(const netplay::HubStream& table);
namespace hub_draw {
namespace {
using netplay::HubItem;

// The card's three lines: Table N and who streams it, Now, On deck.
void TableFace(const Pane& p, const netplay::Hub& h, const netplay::HubStream& t, const MenuEntry* row, const v2::Box& b, bool open) {
    const auto& c = v2::Colors();
    const float s = p.s;
    const auto hit = p.Press(row, v2::Box{b.min, ImVec2(b.max.x, b.min.y + 84 * s)});
    const bool focused = p.Focused(row), mine = h.myStream == t.n;
    v2::CardGround(p.d, b, focused, hit.hovered, mine || open);
    if (mine) p.d->AddRectFilled(b.min, ImVec2(b.min.x + 4 * s, b.max.y), c.accent, 4 * s);
    const auto in = v2::Inset(b, 12 * s, 8 * s);
    const std::string title = loc::Tf("hub.table_n", t.table);
    const float tw = ImGui::CalcTextSize(title.c_str()).x * 14 * s / ImGui::GetFontSize() + 10 * s;
    v2::Text(p.d, in.min, tw, title, 14 * s, c.text, HeadingFont(), false, false);
    const std::string queue = loc::Tf("hub.queue_n", t.queue.size());
    const float qw = ImGui::CalcTextSize(queue.c_str()).x * 13 * s / ImGui::GetFontSize() + 8 * s;
    v2::Text(p.d, ImVec2(in.min.x + tw, in.min.y + 1 * s), in.W() - tw - qw, mine ? std::string(loc::T("hub.table_yours")) : HubTableWho(t), 13 * s,
        mine ? c.accentLight : c.muted, nullptr, false, false);
    v2::TextEnd(p.d, ImVec2(in.min.x, in.min.y + 1 * s), in.W(), queue, 13 * s, c.muted);
    const float label = 70 * s;
    const auto line = [&](float y, const char* key, const std::string& text, ImU32 tone, const std::string& end) {
        v2::Text(p.d, ImVec2(in.min.x, y), label, loc::T(key), 13 * s, c.muted, nullptr, false, false);
        const float ew = end.empty() ? 0 : ImGui::CalcTextSize(end.c_str()).x * 16 * s / ImGui::GetFontSize() + 8 * s;
        v2::Text(p.d, ImVec2(in.min.x + label, y), in.W() - label - ew, text, 14 * s, tone, nullptr, false, false);
        if (!end.empty()) v2::TextEnd(p.d, ImVec2(in.min.x, y - 2 * s), in.W(), end, 16 * s, c.text);
    };
    std::string score;
    if (t.current.kind == HubItem::Kind::Set)
        for (const auto& set : h.sets)
            if (set.id == t.current.set && set.scored) score = std::to_string(set.score[0]) + "-" + std::to_string(set.score[1]);
    line(in.min.y + 26 * s, "hub.now", t.current.Empty() ? std::string(loc::T("hub.table_empty")) : HubItemText(h, t.current),
        t.current.Empty() ? c.muted : c.text, score);
    if (!t.onDeck.Empty()) line(in.min.y + 50 * s, "hub.on_deck", HubItemText(h, t.onDeck), ToneOf(Tone::Pending), {});
    if (focused) v2::Focus(p.d, b.min, ImVec2(b.max.x, b.min.y + 84 * s));
}

// The open card's own rows under its face: the queue, then its buttons in a row that wraps, then the break.
float TableOpen(const Pane& p, const netplay::HubStream& t, float x, float y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s, top = y;
    const std::string n = std::to_string(t.n);
    for (std::size_t i = 0; i < t.queue.size(); ++i) {
        const auto* row = RowOf(p.rows, "hb-tq:" + n + ":" + std::to_string(i));
        if (!row) continue;
        const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 28 * s)};
        const auto hit = p.Press(row->info ? nullptr : row, b);
        p.d->AddRectFilled(b.min, b.max, p.Focused(row) || hit.hovered ? c.hover : c.panel, 2 * s);
        v2::Text(p.d, ImVec2(b.min.x + 8 * s, b.min.y + 6 * s), 20 * s, row->value, 13 * s, c.muted, nullptr, false, false);
        v2::Text(p.d, ImVec2(b.min.x + 30 * s, b.min.y + 6 * s), b.W() - 40 * s, row->label, 14 * s, row->valueHighlighted ? c.danger : c.text, nullptr, false, false);
        if (p.Focused(row)) v2::Focus(p.d, b.min, b.max);
        y += b.H() + 4 * s;
        // The item open in place: Move to table N, as buttons in a row that wraps (pv-move).
        const std::string move = "hb-tmove:" + n + ":" + std::to_string(i) + ":";
        float mx = x + 22 * s;
        bool any = false;
        for (const auto& e : p.rows) {
            if (!Starts(e.id, move.c_str())) continue;
            const float bw = ImGui::CalcTextSize(e.label.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
            if (mx > x + 22 * s && mx + bw > x + w) { mx = x + 22 * s; y += 36 * s; }
            mx += p.Button(&e, mx, y, 30 * s, v2::ButtonKind::Secondary) + 6 * s;
            any = true;
        }
        if (any) y += 36 * s;
    }
    if (!t.queue.empty()) {
        v2::Text(p.d, ImVec2(x, y), w, loc::T("hub.queue_detail"), 12 * s, c.muted, nullptr, false, false);
        y += 20 * s;
    }
    const char* buttons[] = {"hb-tgo:", "hb-tskip:", "hb-tobs:", "hb-twatch:", "hb-tstation:"};
    float bx = x;
    const float bh = 32 * s;
    for (const char* prefix : buttons) {
        const auto* row = RowOf(p.rows, prefix + n);
        if (!row) continue;
        const std::string text = row->value.empty() ? row->label : row->label + ": " + row->value;
        const float bw = ImGui::CalcTextSize(text.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
        if (bx > x && bx + bw > x + w) { bx = x; y += bh + 6 * s; }
        p.Button(row, bx, y, bh, Starts(row->id, "hb-tgo:") ? v2::ButtonKind::Primary : v2::ButtonKind::Secondary);
        bx += bw + 6 * s;
    }
    if (bx > x) y += bh + 8 * s;
    if (const auto* brk = RowOf(p.rows, "hb-tbreak:" + n)) {
        // The break before the next item: Off, 30 s, 1 min or 2 min; Left and Right change it.
        v2::Text(p.d, ImVec2(x, y + 7 * s), 70 * s, brk->label, 13 * s, c.muted, nullptr, false, false);
        constexpr int options[] = {0, 30, 60, 120};
        const float segW = (std::min)(w - 80 * s, 360 * s) / 4;
        const v2::Box all{ImVec2(x + 80 * s, y), ImVec2(x + 80 * s + segW * 4, y + 30 * s)};
        const auto hit = p.Press(brk, all);
        p.d->AddRect(all.min, all.max, c.border, 3 * s);
        for (int k = 0; k < 4; ++k) {
            const v2::Box seg{ImVec2(all.min.x + k * segW, y), ImVec2(all.min.x + (k + 1) * segW, y + 30 * s)};
            const bool on = options[k] == t.breakSeconds;
            if (on) p.d->AddRectFilled(seg.min, seg.max, c.accent, 3 * s);
            const std::string text = options[k] ? loc::Tf("desk.stream.seconds", options[k]) : std::string(loc::T("desk.stream.break_off"));
            v2::Text(p.d, ImVec2(seg.min.x, seg.min.y + 6 * s), seg.W(), text, 14 * s, on ? c.ink : c.text, nullptr, true, false);
        }
        if (p.Focused(brk) || hit.hovered) v2::Focus(p.d, all.min, all.max);
        y += all.H() + 8 * s;
    }
    return y - top;
}
}

void Tables(const Pane& p, float x, float& y, float w) {
    const auto& h = p.v.identity.hub;
    const float s = p.s;
    if (h.streams.empty()) return;
    p.Heading(x, y, w, loc::T("hub.tables"), {});
    // Closed cards two across when there is room; the open one on its own line, full width.
    const int across = w / s >= 620 ? 2 : 1;
    const float gap = 10 * s, cardW = (w - (across - 1) * gap) / across, face = 84 * s;
    int at = 0;
    for (const auto& t : h.streams) {
        const auto* row = RowOf(p.rows, "hb-table:" + std::to_string(t.n));
        const bool open = RowOf(p.rows, "hb-tbreak:" + std::to_string(t.n)) || RowOf(p.rows, "hb-tobs:" + std::to_string(t.n)) ||
            RowOf(p.rows, "hb-tq:" + std::to_string(t.n) + ":0");
        if (open) {
            if (at % across) { y += face + gap; at = 0; }
            // The face, then the open rows measured on a scratch pass would need a second list: the card grows as it draws.
            const float bodyTop = y + face;
            const v2::Box measure{ImVec2(x, y), ImVec2(x + w, bodyTop)};
            auto* d = p.d;
            d->ChannelsSplit(2);
            d->ChannelsSetCurrent(1);
            const float body = TableOpen(p, t, x + 12 * s, bodyTop, w - 24 * s);
            d->ChannelsSetCurrent(0);
            TableFace(p, h, t, row, v2::Box{measure.min, ImVec2(x + w, bodyTop + body + 4 * s)}, true);
            d->ChannelsMerge();
            y = bodyTop + body + 4 * s + gap;
            continue;
        }
        const float cx = x + (at % across) * (cardW + gap);
        TableFace(p, h, t, row, v2::Box{ImVec2(cx, y), ImVec2(cx + cardW, y + face)}, false);
        if (++at % across == 0) y += face + gap;
    }
    if (at % across) y += face + gap;
    y += 6 * s;
}

void Replays(const Pane& p, float x, float& y, float w) {
    const auto& c = v2::Colors();
    const float s = p.s;
    bool any = false;
    for (std::size_t i = 0; i < p.rows.size(); ++i) {
        const auto& e = p.rows[i];
        if (Starts(e.id, "hb-replay:")) {
            if (!any) { p.Heading(x, y, w, e.group, {}); any = true; }
            const v2::Box b{ImVec2(x, y), ImVec2(x + w, y + 32 * s)};
            const auto hit = p.Press(&e, b);
            const bool focused = p.Focused(&e);
            p.d->AddRectFilled(b.min, b.max, focused || hit.hovered ? c.hover : c.panel, 2 * s);
            const auto in = v2::Inset(b, 10 * s, 7 * s);
            // The game pick, with arrows when Left and Right change it.
            const std::string pick = e.adjustable ? "< " + e.value + " >" : e.value;
            const float pickW = ImGui::CalcTextSize(pick.c_str()).x * 13 * s / ImGui::GetFontSize() + 12 * s;
            const float roundW = (std::min)(in.W() * .32f, ImGui::CalcTextSize(e.detail.c_str()).x * 13 * s / ImGui::GetFontSize() + 10 * s);
            v2::Text(p.d, ImVec2(in.min.x, in.min.y + 1 * s), roundW, e.detail, 13 * s, c.muted, nullptr, false, false);
            v2::Text(p.d, ImVec2(in.min.x + roundW, in.min.y), in.W() - roundW - pickW, e.label, 14 * s, c.text, nullptr, false, false);
            v2::TextEnd(p.d, ImVec2(in.min.x, in.min.y + 1 * s), in.W(), pick, 13 * s, e.adjustable ? c.accentLight : c.muted);
            if (focused) v2::Focus(p.d, b.min, b.max);
            y += b.H() + 4 * s;
            // Open in place: its Send rows, which follow it, as buttons in a row that wraps.
            float bx = x + 12 * s;
            bool sends = false;
            for (; i + 1 < p.rows.size() && Starts(p.rows[i + 1].id, "hb-rsend:"); ++i) {
                const auto& send = p.rows[i + 1];
                const float bw = ImGui::CalcTextSize(send.label.c_str()).x * 14 * s / ImGui::GetFontSize() + 28 * s;
                if (bx > x + 12 * s && bx + bw > x + w) { bx = x + 12 * s; y += 38 * s; }
                bx += p.Button(&send, bx, y, 32 * s, v2::ButtonKind::Secondary) + 6 * s;
                sends = true;
            }
            if (sends) y += 40 * s;
        }
    }
    if (any) y += 8 * s;
}
} } }
