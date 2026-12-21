// IrohRoom: what the room writes to the log. A room that never opens, a
// connection check and the desk's answers leave a line each, so a field log
// says how far a room got without a debugger.
#include "IrohRoom.hxx"
#include <spdlog/spdlog.h>
#include <nlohmann/json.hpp>

namespace sf4e { namespace session {

// The figure the room card shows for the opponent and Auto readies with:
// logged once as each check ends, so a field log tells a check made on the
// relay from a direct one.
void IrohRoom::LogFinishedProbe(const ProbeSnapshot& probe) {
	spdlog::info("Connection check: request={} status={} route={} p50={} ms p95={} ms jitter={} ms samples={} lost={} recommended={}",
		probe.request, probe.status, probe.route, probe.p50RttUs / 1000, probe.p95RttUs / 1000, probe.jitterUs / 1000,
		probe.samples, probe.lost, probe.recommended);
}

// While the room is still opening, each coordination change (term `term`,
// before it is taken) says how far it got: a room that never opens waits for
// one of these.
void IrohRoom::LogOpeningCoordination(const nlohmann::json& event, std::uint64_t term) const {
	if (room_.state != State::Hosting && room_.state != State::Joining) return;
	const bool writable = event.at("writable").get<bool>();
	if (term == room_.coordination.term && writable == room_.coordination.writable) return;
	spdlog::info("Room: opening, coordination term={} writable={} leader_local={} rebound={}", term, writable,
		event.at("leader_local").get<bool>(), room_.coordination.rebound);
}

// The desk's answers: the screens say a failure, the log keeps it.
void IrohRoom::LogDeskAnswer() const {
	if (identity_.op.compare(0, 5, "desk_") != 0) return;
	spdlog::info("Desk: {} {} events={} sets={}{}", identity_.op, identity_.ok ? "ok" : "failed: " + identity_.failure,
		identity_.deskEvents.size(), identity_.deskSets.size(), identity_.deskEvent.empty() ? "" : " event=" + identity_.deskEvent);
}

// The helper's "hosted" event, `taken` when this PC was opening a hosted room;
// an ignored one is how a host that never opens shows in the log.
void IrohRoom::LogHosted(bool taken) const {
	if (taken) spdlog::info("Room: hosted, coordination writable={} rebound={}", room_.coordination.writable, room_.coordination.rebound);
	else spdlog::warn("Room: hosted event ignored (state={} hosting={})", static_cast<int>(room_.state), room_.hosting);
}

} }
