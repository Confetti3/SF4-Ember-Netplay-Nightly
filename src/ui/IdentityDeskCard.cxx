// A set card opened on the desk or the bracket (TournamentDeskCard.cxx draws it in place):
// the set's actions as buttons on the card, and Fix result, the organizer's
// fallback for any set (live, in review or done) when Ember's count is wrong
// or the set has to be decided by hand. Fixing edits a draft on the card: each
// side's games (the winner follows them), a swap of the two sides, a
// disqualification, or a reset that plays the set again; Save sends it to
// the site's fix route, naming the players by Ember ID. An action that cannot be taken back, and
// Save, ask once more on the button itself; B closes the card or drops the draft.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "TournamentDeskBoard.hxx"
#include "../common/Localization.hxx"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <string>

namespace sf4e { namespace ui {
namespace {
std::string Name(const std::string& player) { return player.empty() ? std::string(loc::T("desk.tbd")) : player; }
// The slot ahead on games, -1 when level.
int Ahead(const int score[2]) { return score[0] == score[1] ? -1 : score[0] > score[1] ? 0 : 1; }
}

void IdentityPanel::OpenCard(const std::string& set, const std::string& from, MenuNavigation& nav) {
    deskOpen_ = set; deskOpenFrom_ = from; deskArmed_.clear();
    fix_ = ResultFix{};
    // The card's first button takes the focus (ApplicationShell__Tournaments.cxx).
    nav.Prefer({});
}

void IdentityPanel::StartFix(const netplay::DeskSet& s, int gamesToWin) {
    fix_ = ResultFix{};
    fix_.set = s.id;
    fix_.most = (std::max)(gamesToWin, 1);
    for (int slot = 0; slot < 2; ++slot) fix_.from[slot] = fix_.score[slot] = s.scored ? (std::min)(s.score[slot], fix_.most) : 0;
}

void IdentityPanel::CardRows(const ShellView& v, const netplay::DeskSet& s, std::vector<MenuEntry>& rows, bool busy) const {
    const std::string names[2] = {Name(s.players[0]), Name(s.players[1])};
    if (fix_.set != s.id) {
        // Open: the set's actions, each asking once more on its button where desk-set asked in a question.
        // Deciding their own set is the organizer's call to make with care: said on the card.
        if (OwnSet(v, s)) rows.push_back(InfoRow("dk-own", loc::T("desk.own_warning"), {}, loc::T("desk.own_warning_detail")));
        SetActionRows(v, s, rows, busy);
        for (auto& row : rows) {
            if (!row.confirm) continue;
            row.confirm = false;
            if (row.id == deskArmed_) { row.label = loc::Tf("desk.card.confirm", row.label); row.valueHighlighted = true; }
        }
        rows.push_back(Row("dk-fix", loc::T("desk.fix"), loc::T("desk.fix_detail"), !busy));
        rows.push_back(Row("dk-close", loc::T("desk.card.close"), {}));
        return;
    }
    // Fixing: each player's games where their score stands; the one ahead is the winner (the row's highlight).
    // The site names players by Ember ID: a side not known yet cannot be scored or disqualified.
    const bool known = !s.entries[0].empty() && !s.entries[1].empty();
    const bool scoring = fix_.dq < 0 && !fix_.reset && known;
    const int winner = Ahead(fix_.score);
    for (int slot = 0; slot < 2; ++slot) {
        auto score = Value("dk-fix-score:" + std::to_string(slot), loc::Tf("desk.fix.games", names[slot]), std::to_string(fix_.score[slot]),
            loc::T("desk.fix_detail"), scoring && !busy);
        score.valueHighlighted = winner == slot;
        rows.push_back(std::move(score));
    }
    rows.push_back(Row("dk-fix-swap", loc::T("desk.fix.swap"), loc::T("desk.fix.swap_detail"), scoring && !busy));
    for (int slot = 0; slot < 2; ++slot) {
        auto dq = Row("dk-fix-dq:" + std::to_string(slot), loc::Tf("desk.fix.dq", names[slot]), loc::Tf("desk.fix.dq_detail", names[slot], names[1 - slot]),
            !fix_.reset && known && !busy);
        dq.valueHighlighted = fix_.dq == slot;
        rows.push_back(std::move(dq));
    }
    auto reset = Row("dk-fix-reset", loc::T("desk.fix.reset"), loc::T("desk.fix.reset_detail"), fix_.dq < 0 && !busy);
    reset.valueHighlighted = fix_.reset;
    rows.push_back(std::move(reset));
    // Save names what it will do, and asks once more before it does it.
    std::string change;
    if (fix_.reset) change = loc::T("desk.fix.change_reset");
    else if (fix_.dq >= 0) change = loc::Tf("desk.fix.change_dq", names[fix_.dq]);
    else if (winner >= 0 && known) change = loc::Tf("desk.fix.change_win", names[winner], fix_.score[winner], fix_.score[1 - winner]);
    const bool armed = deskArmed_ == "dk-fix-save";
    auto save = Row("dk-fix-save", change.empty() ? std::string(loc::T("desk.fix.unchanged")) : loc::Tf(armed ? "desk.card.confirm" : "desk.fix.save", change),
        loc::T("desk.fix.save_detail"), !change.empty() && !busy);
    save.valueHighlighted = armed;
    rows.push_back(std::move(save));
    rows.push_back(Row("dk-fix-cancel", loc::T("desk.fix.cancel"), {}));
}

bool IdentityPanel::CardActivate(const MenuAction& a, const ShellView& v, MenuNavigation& nav) {
    if (deskOpen_.empty() || (nav.Screen() != "desk-event" && nav.Screen() != "tm-bracket" && nav.Screen() != HubScreenId)) return false;
    const auto close = [&] {
        nav.Prefer(deskOpenFrom_);
        deskOpen_.clear(); deskOpenFrom_.clear(); deskArmed_.clear(); fix_ = ResultFix{};
    };
    // B drops the draft first, then closes the card.
    if (a.kind == MenuAction::Back || a.id == "dk-fix-cancel") {
        if (fix_.set == deskOpen_) { fix_ = ResultFix{}; deskArmed_.clear(); nav.Prefer("dk-fix"); }
        else close();
        return true;
    }
    if (a.id == "dk-close") { close(); return true; }
    const auto* s = desk_board::FindSet(v.identity.deskSets, deskOpen_);
    if (!s) { close(); return true; }
    if (a.id == "dk-fix") {
        const auto* shown = DeskShown(v);
        StartFix(*s, shown && shown->gamesToWin ? shown->gamesToWin : v.identity.deskBoard.gamesToWin);
        deskArmed_.clear(); nav.Prefer("dk-fix-score:0");
        return true;
    }
    if (a.id.compare(0, 7, "dk-fix-") == 0) {
        if (a.id == "dk-fix-save") {
            // Asked once more on the button, then sent: a reset, a disqualification, a
            // swap of a decided set's result as it was, or the score by each side's Ember ID.
            if (deskArmed_ != a.id) { deskArmed_ = a.id; return true; }
            nlohmann::json fix = {{"reason", "Fixed at the tournament desk"}};
            if (fix_.reset) fix["action"] = "reset";
            else if (fix_.dq >= 0) { fix["action"] = "dq"; fix["player"] = s->entries[fix_.dq]; }
            else if (s->state == "done" && fix_.score[0] == fix_.from[1] && fix_.score[1] == fix_.from[0] && fix_.from[0] != fix_.from[1]) fix["action"] = "swap";
            else { fix["action"] = "score"; fix["scores"] = {{s->entries[0], fix_.score[0]}, {s->entries[1], fix_.score[1]}}; }
            DeskSend(v, "/tournaments/" + deskEvent_ + "/sets/" + s->id + "/fix", fix);
            deskReadAt_ = 0;
            close();
            return true;
        }
        deskArmed_.clear();
        if (a.id == "dk-fix-swap") {
            std::swap(fix_.score[0], fix_.score[1]);
        } else if (a.id.compare(0, 10, "dk-fix-dq:") == 0) {
            const int slot = a.id[10] - '0';
            fix_.dq = fix_.dq == slot ? -1 : slot;
        } else if (a.id == "dk-fix-reset") {
            fix_.reset = !fix_.reset;
        }
        return true;
    }
    // The set's own actions: one that cannot be taken back asks once more on its button.
    deskSet_ = deskOpen_;
    const bool asks = a.id == "dk-hold" || a.id == "dk-hold-start" || a.id.compare(0, 7, "dk-win:") == 0 || a.id.compare(0, 8, "dk-draw:") == 0 ||
        a.id.compare(0, 8, "dk-void:") == 0 || a.id.compare(0, 7, "dk-add:") == 0;
    if (asks && deskArmed_ != a.id) { deskArmed_ = a.id; return true; }
    deskArmed_.clear();
    return false;
}

bool IdentityPanel::FixAdjust(const MenuAction& a) {
    if (a.kind != MenuAction::Adjust || a.id.compare(0, 7, "dk-fix-") != 0) return false;
    deskArmed_.clear();
    const int step = a.delta > 0 ? 1 : -1;
    if (a.id.compare(0, 13, "dk-fix-score:") == 0) {
        auto& score = fix_.score[a.id[13] - '0'];
        score = (std::max)(0, (std::min)(fix_.most, score + step));
    }
    return true;
}

} }
