// Tournament rooms are private: a player gets in only by their own match
// link, which names their set. A set queued on a stream table waits its turn
// there, so a link first asks the site where the set stands (its seat: the
// helper's hub_read by match). Queued behind other items, the player waits
// in the hub, which says their place, and goes into their set room by
// themselves when it is up. Anything else opens the match as before; a site
// that does not answer never keeps a player out.
#include "IdentityPanel.hxx"
#include "IdentityRows.hxx"
#include "../common/Localization.hxx"
#include <spdlog/spdlog.h>
#include <string>

namespace sf4e { namespace ui {
using netplay::HubSeat;
using netplay::IdentityOp;
using netplay::IdentityRequest;
namespace {
// How long a link waits for its seat before it opens the match as before.
constexpr double SeatAskSeconds = 5;

// A place in a queue in words: 2nd to 12th.
std::string PlaceText(int place) {
    switch (place) {
    case 2: return loc::T("hub.place_2");
    case 3: return loc::T("hub.place_3");
    case 4: return loc::T("hub.place_4");
    case 5: return loc::T("hub.place_5");
    case 6: return loc::T("hub.place_6");
    case 7: return loc::T("hub.place_7");
    case 8: return loc::T("hub.place_8");
    case 9: return loc::T("hub.place_9");
    case 10: return loc::T("hub.place_10");
    case 11: return loc::T("hub.place_11");
    case 12: return loc::T("hub.place_12");
    default: return std::to_string(place);
    }
}
}

// The player's set row in words from its seat: waiting for a table without its
// streamer (`tableAway`), waiting in a queue, next at a table, or on one now.
// False when the seat says nothing more than the set row does.
bool HubSeatText(const HubSeat& seat, bool tableAway, std::string& line, bool& waiting) {
    waiting = (seat.state == HubSeat::State::Wait || seat.state == HubSeat::State::Play) && seat.table > 0 && tableAway;
    if (waiting) { line = loc::Tf("hub.waiting_table", seat.table); return true; }
    waiting = seat.state == HubSeat::State::Wait && seat.table > 0;
    if (waiting) line = loc::Tf("hub.seat_waiting", PlaceText(seat.place), seat.table);
    else if (seat.state == HubSeat::State::Play && seat.table > 0 && seat.place == 1) line = loc::Tf("hub.seat_on_deck", seat.table);
    else if (seat.state == HubSeat::State::Play && seat.table > 0 && seat.place == 0) line = loc::Tf("hub.seat_on_table", seat.table);
    else return false;
    return true;
}

const HubSeat* IdentityPanel::HeldSeat(const ShellView& v) const {
    const bool known = v.tournament.heldForStream && !heldSeat_.empty() && heldSeat_ == v.tournament.matchId && v.identity.linkSeatMatch == heldSeat_;
    return known ? &v.identity.linkSeat : nullptr;
}

void IdentityPanel::OpenLink(const std::string& bridge, const std::string& match, bool playNow, std::uint64_t linkSequence) {
    if (bridge.empty() || match.empty()) { OpenMatch(bridge, match, playNow, linkSequence); return; }
    seatAsk_ = SeatWait{bridge, match, {}, playNow, linkSequence, now_ + SeatAskSeconds, false};
    IdentityRequest read; read.op = IdentityOp::HubRead; read.bridge = bridge; read.command = match;
    Queue(std::move(read));
}

void IdentityPanel::SeatTick(const ShellView& v, MenuNavigation& nav) {
    if (seatAsk_ && (seatAsk_->answered || now_ >= seatAsk_->until)) {
        SeatWait ask = std::move(*seatAsk_);
        seatAsk_.reset();
        const auto& seat = v.identity.linkSeat;
        if (ask.answered && v.identity.linkSeatMatch == ask.match && seat.state == HubSeat::State::Wait && !seat.event.empty()) {
            spdlog::info("Hub: link to {} waits {} in table {}'s queue", ask.match, seat.place, seat.table);
            ask.event = seat.event;
            OpenHub(seat.event, nav);
            seatWait_ = std::move(ask);
            Say(loc::Tf("hub.seat_waiting", PlaceText(seat.place), seat.table), Tone::Pending, 10);
        } else {
            OpenMatch(ask.bridge, ask.match, ask.direct, ask.linkSequence);
        }
    }
    const auto& h = v.identity.hub;
    const bool read = !h.event.empty() && h.event == hubEvent_;
    // A streamer who plays waits for their own set queued later on their own table, like a linked
    // player: by their table's kind, so an organizer who also plays on a table of their own does too.
    // An organizer's own table 1 is theirs without being its streamer, so it counts only when named.
    const auto* mine = h.Stream(h.myStream);
    const bool theirs = mine && (h.role == "streamer" || h.myStream > 0 || (!v.identity.discordUser.empty() && mine->streamerDiscord == v.identity.discordUser));
    if (!seatWait_ && read && theirs && !h.meMatch.empty() && h.meSeat.state == HubSeat::State::Wait && h.meSeat.n == h.myStream)
        if (const auto* t = mine; t->streamerPlays)
            if (const auto* ember = TournamentBridge(v)) seatWait_ = SeatWait{ember->id, h.meMatch, h.event, true, 0, 0, true};
    if (!seatWait_) return;
    // Another event opened ends the wait; until its own hub is read it goes on.
    if (hubEvent_ != seatWait_->event) { seatWait_.reset(); return; }
    if (!read) return;
    if (h.meMatch != seatWait_->match || h.meSeat.state == HubSeat::State::Done || h.meSeat.state == HubSeat::State::None) { seatWait_.reset(); return; }
    if (h.meSeat.state != HubSeat::State::Play) return;
    const SeatWait wait = std::move(*seatWait_);
    seatWait_.reset();
    spdlog::info("Hub: {} is up at table {}", wait.match, h.meSeat.table);
    if (LinkMayPlay(v)) {
        // Their turn: the set room plays by itself, as a fresh link does.
        OpenMatch(wait.bridge, wait.match, true);
        if (nav.Screen() == HubScreenId && nav.Parent() == "tournament-matches") nav.Return();
        else if (nav.Screen() != "tournament-matches") { nav.Home(); nav.Push("online"); nav.Push("tournament-matches"); }
        nav.Prefer("tm-play:" + wait.match);
    } else {
        // In a room or a game: they are told, and the hub's set row takes them there.
        Say(loc::Tf("hub.seat_up", h.meSeat.table), Tone::Success, 20);
        if (nav.Screen() == HubScreenId) nav.Prefer("hb-myset");
    }
}
} }
