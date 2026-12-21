// IrohRoom: how far a room got opening, in the log. Each coordination change
// while it opens, the helper's hosted event and each connection check leave
// a line, so a field log of a room that never opened says where it stopped.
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

// The helper hosted the room this PC was opening.
void IrohRoom::LogHosted() const {
	spdlog::info("Room: hosted, coordination writable={} rebound={}", room_.coordination.writable, room_.coordination.rebound);
}

// A hosted event while this PC was not opening a hosted room: how a host that
// never opens shows in the log.
void IrohRoom::LogHostedIgnored() const {
	spdlog::warn("Room: hosted event ignored (state={} hosting={})", static_cast<int>(room_.state), room_.hosting);
}

} }
