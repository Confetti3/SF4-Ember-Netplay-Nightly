// My matches drawn (TournamentMatchesScreen.hxx).
#include "TournamentMatchesScreen.hxx"
#include "GameMenu.hxx"
#include "Theme.hxx"
#include "TournamentMatchesView.hxx"
#include "V2.hxx"
#include "../common/Localization.hxx"
#include <imgui.h>
#include <algorithm>
#include <cfloat>
#include <set>

namespace sf4e { namespace ui {
namespace {
using netplay::tournament::Assignment;
using tournament_matches::Flow;
using tournament_matches::Opponent;
constexpr const char* PlayPrefix = "tm-play:";

bool IsMatchRow(const MenuEntry& e) { return e.id.compare(0, 8, PlayPrefix) == 0; }
const Assignment* MatchOf(const ShellView& v, const std::string& id) {
    if (id.compare(0, 8, PlayPrefix) != 0) return nullptr;
    const auto& items = v.tournament.list.items;
    const auto it = std::find_if(items.begin(), items.end(), [&](const Assignment& m) { return m.matchId == id.substr(8); });
    return it == items.end() ? nullptr : &*it;
}
using tournament_matches::VersusLine;
std::string OpponentWords(Opponent o, const std::string& name) {
    switch (o) {
    case Opponent::Waiting: return loc::Tf("tournament.opp.waiting", name);
    case Opponent::NotYet: return loc::Tf("tournament.opp.not_yet", name);
    case Opponent::Here: return loc::Tf("tournament.opp.here", name);
    case Opponent::Playing: return loc::T("tournament.opp.playing");
    default: return {};
    }
}
ImU32 OpponentTone(Opponent o) {
    const auto& c = v2::Colors();
    return o == Opponent::Waiting || o == Opponent::Here ? ImGui::ColorConvertFloat4ToU32(ToneColor(Tone::Success)) : o == Opponent::Playing ? c.accent : c.muted;
}
// A row's words after its first blank line: what Select does, or why it cannot.
std::string LastParagraph(const std::string& detail) {
    const auto at = detail.rfind("\n\n");
    return at == std::string::npos ? detail : detail.substr(at + 2);
}
float HeadingTitle(ImDrawList* d, ImVec2 at, const std::string& text, float s) {
    const float w = v2::SectionHeading(d, at, text, v2::Colors().text);
    d->AddRectFilled(ImVec2(at.x, at.y + 22 * s), ImVec2(at.x + (std::min)(w, 72 * s), at.y + 25 * s), v2::Colors().accent);
    return 36 * s;
}
}

bool DrawsMyMatches(const std::vector<MenuEntry>& rows) {
    return std::any_of(rows.begin(), rows.end(), [](const MenuEntry& e) { return IsMatchRow(e) || e.id == "tm-current"; });
}

void LinkMyMatches(std::vector<MenuEntry>& rows) {
    // The first button of the started match or match that can be played, in the order drawn: the large
    // card's button, or a match card below it when the large card has none.
    const auto ofMatch = [](const MenuEntry& e) { return e.id == "tm-room" || e.id == "tm-stop" || IsMatchRow(e); };
    const auto button = std::find_if(rows.begin(), rows.end(), [&](const MenuEntry& e) { return ofMatch(e) && !e.info; });
    if (button == rows.end()) return;
    const std::string target = button->id;
    for (auto& e : rows) if (!ofMatch(e) && !e.info && e.left.empty()) e.left = target;
}

void DrawMyMatches(const ShellView& v, const std::vector<MenuEntry>& rows, MenuNavigation& nav, MenuAction& action, bool changed) {
    const float s = Scale();
    const auto& c = v2::Colors();
    auto* d = ImGui::GetWindowDrawList();
    const ImVec2 origin = ImGui::GetCursorScreenPos();
    const float width = ImGui::GetContentRegionAvail().x, gap = 16 * s;
    const bool side = width / s >= 1000;
    const float sideW = side ? (std::max)(320 * s, (std::min)(440 * s, width * .27f)) : 0;
    const float leftW = side ? width - sideW - gap : width;
    const bool small = leftW / s < 900;
    const auto& t = v.tournament;
    const auto flow = tournament_matches::FlowOf(t.phase, t.waitingForOpponent, t.roomStep);

    // The rows by where they stand: the started match's card and its buttons, Now, Coming up, Done, and the rest.
    const MenuEntry* current = nullptr;
    std::vector<const MenuEntry*> buttons, now, coming, done, others;
    const auto sorted = tournament_matches::SortMatches(t.list.items, v.unixNow, std::string());
    std::set<std::string> comingIds, doneIds;
    for (const auto i : sorted.coming) comingIds.insert(t.list.items[i].matchId);
    for (const auto i : sorted.done) doneIds.insert(t.list.items[i].matchId);
    for (const auto& e : rows) if (e.id == "tm-current") current = &e;
    for (const auto& e : rows) {
        if (&e == current) continue;
        if (current && (e.id == "tm-room" || e.id == "tm-stop" || e.id == std::string(PlayPrefix) + t.matchId)) buttons.push_back(&e);
        else if (IsMatchRow(e)) {
            const auto id = e.id.substr(8);
            (doneIds.count(id) ? done : comingIds.count(id) ? coming : now).push_back(&e);
        } else others.push_back(&e);
    }
    // With no match started, the first match of Now is the large card, and its Play the button.
    const MenuEntry* hero = current;
    const Assignment* heroMatch = current ? MatchOf(v, std::string(PlayPrefix) + t.matchId) : nullptr;
    if (!hero && !now.empty()) { hero = now.front(); heroMatch = MatchOf(v, hero->id); buttons = {hero}; now.erase(now.begin()); }

    const auto press = [&](const MenuEntry& e, const v2::Box& b) { return PressEntry(nav, rows, e, b, action, changed && e.id == nav.Focus()); };
    float y = origin.y;
    const float x0 = origin.x;
    y += HeadingTitle(d, ImVec2(x0, y), loc::T("tournament.section.now"), s);

    // The large card: what is happening, the opponent, and its buttons beside it (under it on a small screen).
    if (hero) {
        const bool beside = leftW / s >= 640;
        const float buttonsW = beside ? (std::max)(230 * s, (std::min)(320 * s, leftW * .26f)) : 0;
        const float textW = leftW - 40 * s - (beside ? buttonsW + 20 * s : 0);
        const ImU32 tone = flow == Flow::Failed ? ImGui::ColorConvertFloat4ToU32(ToneColor(Tone::Error)) :
            flow == Flow::InRoom ? ImGui::ColorConvertFloat4ToU32(ToneColor(Tone::Success)) :
            current && flow != Flow::Finished ? ImGui::ColorConvertFloat4ToU32(ToneColor(Tone::Pending)) : c.accent;
        const std::string eye = current ? current->label : std::string(loc::T("tournament.your_match"));
        const std::string event = heroMatch ? tournament_matches::EventLine(*heroMatch) : std::string();
        const std::string title = heroMatch ? VersusLine(*heroMatch) : current ? current->value : hero->label;
        const float titleSize = (small ? 24 : 34) * s, saySize = (small ? 15 : 18) * s;
        const std::string say = current ? current->detail : LastParagraph(hero->detail);
        const Opponent opponent = heroMatch ? tournament_matches::OpponentOf(*heroMatch, current ? flow : Flow::None, t.waitingForOpponent) : Opponent::Unknown;
        const std::string oppText = heroMatch ? OpponentWords(opponent, tournament_matches::OpponentLabelOf(*heroMatch).text) : std::string();
        const float sayH = ImGui::GetFont()->CalcTextSizeA(saySize, FLT_MAX, textW, say.c_str()).y * 1.45f;
        const float titleH = v2::HeadingHeight(title, textW, titleSize);
        std::vector<float> heights;
        for (std::size_t i = 0; i < buttons.size(); ++i) heights.push_back((i == 0 ? (small ? 52 : 64) : 48) * s);
        float buttonsH = 0;
        for (const float h : heights) buttonsH += h + 10 * s;
        const float textH = 18 * s + 20 * s + titleH + 8 * s + 30 * s + 10 * s + sayH;
        const float cardH = 36 * s + (beside ? (std::max)(textH, buttonsH) : textH + 16 * s + buttonsH);
        const v2::Box card{ImVec2(x0, y), ImVec2(x0 + leftW, y + cardH)};
        d->AddRectFilled(card.min, card.max, v2::color::Alpha(tone, .12f), 4 * s);
        d->AddRect(card.min, card.max, v2::color::Alpha(tone, .7f), 4 * s, 0, s);
        d->AddRectFilled(card.min, ImVec2(card.min.x + 5 * s, card.max.y), tone, 4 * s);
        ImVec2 at(card.min.x + 22 * s, card.min.y + 18 * s);
        const float eyeW = v2::SectionHeading(d, at, eye, tone);
        if (!event.empty()) v2::Text(d, ImVec2(at.x + eyeW + 8 * s, at.y), textW - eyeW - 8 * s, "\xC2\xB7 " + event, 14 * s, c.muted, HeadingFont(), false, false);
        at.y += 24 * s;
        // The round and the opponent's name are the site's words: shown as far as they fit.
        at.y += v2::Heading(d, at, textW, title, titleSize, c.text) + 8 * s;
        float cx = at.x;
        if (!oppText.empty()) cx += v2::Chip(d, ImVec2(cx, at.y), oppText, OpponentTone(opponent)) + 8 * s;
        if (heroMatch && heroMatch->gamesToWin) cx += v2::Chip(d, ImVec2(cx, at.y), loc::Tf("tournament.set.first_to", heroMatch->gamesToWin), c.muted) + 8 * s;
        if (((!current && heroMatch && heroMatch->Finished()) || flow == Flow::Finished) && !hero->value.empty() && cx < at.x + textW - 40 * s) v2::Text(d, ImVec2(cx, at.y + 2 * s), at.x + textW - cx, hero->value, 15 * s, c.muted, nullptr, false, false);
        at.y += 30 * s + 10 * s;
        v2::Paragraph(d, at, textW, say, saySize, c.text);
        float by = beside ? card.min.y + 18 * s : at.y + sayH + 16 * s;
        const float bx = beside ? card.max.x - 20 * s - buttonsW : card.min.x + 22 * s, bw = beside ? buttonsW : leftW - 44 * s;
        for (std::size_t i = 0; i < buttons.size(); ++i) {
            const auto& e = *buttons[i];
            const v2::Box b{ImVec2(bx, by), ImVec2(bx + bw, by + heights[i])};
            const auto hit = press(e, b);
            const bool primary = e.id == "tm-room" || IsMatchRow(e);
            const std::string label = !current && IsMatchRow(e) ? std::string(loc::T("tournament.play")) : e.label;
            v2::Button(d, b, label, primary ? v2::ButtonKind::Primary : e.confirm ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, e.id == nav.Focus(), hit.hovered, e.enabled);
            by += heights[i] + 10 * s;
        }
        y = card.max.y + 14 * s;
    } else if (!t.list.loading) {
        // Nothing to play: the words wrap on a small screen, and the card grows with them.
        const float textW = leftW - 44 * s, size = (small ? 20 : 26) * s;
        const std::string detail = loc::T("tournament.nothing_now_detail");
        const float titleH = v2::HeadingHeight(loc::T("tournament.nothing_now"), textW, size);
        const float detailH = ImGui::GetFont()->CalcTextSizeA(15 * s, FLT_MAX, textW, detail.c_str()).y * 1.45f;
        const v2::Box card{ImVec2(x0, y), ImVec2(x0 + leftW, y + 40 * s + titleH + detailH)};
        d->AddRectFilled(card.min, card.max, c.frame, 4 * s);
        d->AddRect(card.min, card.max, c.border, 4 * s, 0, s);
        const float h = v2::Heading(d, ImVec2(card.min.x + 22 * s, card.min.y + 16 * s), textW, loc::T("tournament.nothing_now"), size, c.text);
        v2::Paragraph(d, ImVec2(card.min.x + 22 * s, card.min.y + 24 * s + h), textW, detail, 15 * s, c.muted);
        y = card.max.y + 14 * s;
    }

    // A match as a card: its event over its round and opponent, the score or result and the opponent's state at its right.
    const auto matchCard = [&](const MenuEntry& e) {
        const Assignment* m = MatchOf(v, e.id);
        const float h = (small ? 64 : 72) * s;
        const v2::Box b{ImVec2(x0, y), ImVec2(x0 + leftW, y + h)};
        const auto hit = press(e, b);
        const bool focused = e.id == nav.Focus();
        v2::CardGround(d, b, focused, hit.hovered, e.enabled);
        const v2::Box in = v2::Inset(b, 14 * s, 10 * s);
        const float valueW = (std::min)(in.W() * .4f, 220 * s);
        const std::string event = m ? tournament_matches::EventLine(*m) : std::string();
        if (!event.empty()) v2::Text(d, in.min, in.W() - valueW - 12 * s, event, 13 * s, c.muted, HeadingFont(), false, false);
        v2::Text(d, ImVec2(in.min.x, in.min.y + (event.empty() ? 10 : 20) * s), in.W() - valueW - 12 * s, m ? VersusLine(*m) : e.label, (small ? 16 : 18) * s, c.text,
                 HeadingFont(), false, false);
        v2::TextEnd(d, in.min, in.W(), e.value, (small ? 16 : 19) * s, c.text);
        if (m) {
            const auto opp = tournament_matches::OpponentOf(*m, Flow::None, false);
            const std::string chip = e.enabled ? std::string(loc::T("tournament.play")) : m->Finished() ? std::string() : OpponentWords(opp, tournament_matches::OpponentLabelOf(*m).text);
            if (!chip.empty()) {
                const float w = (std::min)(v2::ChipWidth(chip), valueW);
                v2::Chip(d, ImVec2(in.max.x - w, in.max.y - 20 * s), chip, e.enabled ? c.accent : OpponentTone(opp));
            }
        }
        if (focused) v2::Focus(d, b.min, b.max);
        y += h + 8 * s;
    };
    for (const auto* e : now) matchCard(*e);
    if (!coming.empty()) { y += 6 * s; y += HeadingTitle(d, ImVec2(x0, y), loc::T("tournament.section.coming"), s); for (const auto* e : coming) matchCard(*e); }
    if (!done.empty()) { y += 6 * s; y += HeadingTitle(d, ImVec2(x0, y), loc::T("tournament.section.done"), s); for (const auto* e : done) matchCard(*e); }

    // The rest (the service, watching, Refresh, a link): buttons, or words for those with nothing to do.
    const auto otherRows = [&](float x, float& at, float w) {
        for (const auto* e : others) {
            if (e->info) {
                at += v2::Heading(d, ImVec2(x, at), w, e->label, 16 * s, c.text, ImGui::GetFont()) + 2 * s;
                if (!e->value.empty()) at += v2::Paragraph(d, ImVec2(x, at), w, e->value, 14 * s, c.muted);
                at += 8 * s;
                continue;
            }
            const v2::Box b{ImVec2(x, at), ImVec2(x + w, at + 48 * s)};
            const auto hit = press(*e, b);
            v2::Button(d, b, e->label, e->confirm ? v2::ButtonKind::Danger : v2::ButtonKind::Secondary, e->id == nav.Focus(), hit.hovered, e->enabled);
            at += 56 * s;
        }
    };
    float bottom = y;
    if (side) {
        // The focused match's facts, else the large card's.
        const MenuEntry* focusedRow = nullptr;
        for (const auto& e : rows) if (e.id == nav.Focus()) focusedRow = &e;
        const Assignment* m = focusedRow ? MatchOf(v, focusedRow->id) : nullptr;
        if (!m) m = heroMatch;
        const float x = origin.x + leftW + gap;
        float sy = origin.y;
        if (m) {
            const float top = sy;
            // The panel's ground goes under what is drawn on it, once its height is known.
            d->ChannelsSplit(2);
            d->ChannelsSetCurrent(1);
            const float w = sideW - 32 * s;
            float py = sy + 16 * s;
            py += HeadingTitle(d, ImVec2(x + 16 * s, py), loc::T(m->Finished() ? "tournament.section.done" : "tournament.your_match"), s);
            v2::Text(d, ImVec2(x + 16 * s, py), w, loc::T("tournament.opponent"), 14 * s, c.muted);
            py += 20 * s;
            const auto label = tournament_matches::OpponentLabelOf(*m);
            v2::Text(d, ImVec2(x + 16 * s, py), w, label.text, 24 * s, c.text, HeadingFont(), false, false);
            py += 38 * s;
            const std::pair<const char*, std::string> facts[] = {
                {"tournament.fact.event", m->eventName},
                {"tournament.fact.round", m->roundLabel},
                {"tournament.fact.organizer", m->organizerName},
                {"tournament.fact.set", m->gamesToWin ? loc::Tf("tournament.set.first_to", m->gamesToWin) : std::string()},
                {"tournament.fact.seat", m->slot == 0 || m->slot == 1 ? loc::Tf("tournament.fact.seat_value", m->slot + 1) : std::string()}};
            for (const auto& fact : facts) {
                if (fact.second.empty()) continue;
                const float keyW = (std::min)(110 * s, w * .35f);
                v2::Text(d, ImVec2(x + 16 * s, py), keyW, loc::T(fact.first), 15 * s, c.muted, nullptr, false, false);
                py += v2::Paragraph(d, ImVec2(x + 16 * s + keyW + 8 * s, py), w - keyW - 8 * s, fact.second, 15 * s, c.text) + 4 * s;
            }
            if (focusedRow && MatchOf(v, focusedRow->id) == m) py += 6 * s + v2::Paragraph(d, ImVec2(x + 16 * s, py + 6 * s), w, LastParagraph(focusedRow->detail), 14 * s, c.muted);
            py += 16 * s;
            d->ChannelsSetCurrent(0);
            d->AddRectFilled(ImVec2(x, top), ImVec2(x + sideW, py), v2::PanelGround(), 4 * s);
            d->AddRect(ImVec2(x, top), ImVec2(x + sideW, py), c.border, 4 * s, 0, s);
            d->ChannelsMerge();
            sy = py + 14 * s;
        }
        if (!others.empty()) {
            sy += HeadingTitle(d, ImVec2(x, sy), loc::T("tournament.more"), s);
            otherRows(x, sy, sideW);
        }
        bottom = (std::max)(bottom, sy);
    } else if (!others.empty()) {
        y += 6 * s;
        y += HeadingTitle(d, ImVec2(x0, y), loc::T("tournament.more"), s);
        otherRows(x0, y, leftW);
        bottom = y;
    }
    ImGui::SetCursorScreenPos(origin);
    ImGui::Dummy(ImVec2(width, bottom - origin.y + 8 * s));
}

} }
