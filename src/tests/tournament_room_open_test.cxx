// Opening a tournament match's room with both fighters' state machines
// running against a model of the bridge's claims (seat() in
// server/ember/bridge/src/routes/play/mod.rs) and of each game's room: who
// presses Play first, both at once, a host whose room never comes up (the
// two-PC test of 3 December), two games that cannot open one at all, a host
// whose network dies under the set, a fighter who leaves mid-set, and a
// table held for the stream, which asks for no permit and stops the away clock.
#include "../netplay/TournamentPlay.hxx"

#include <array>
#include <cstdio>
#include <optional>
#include <string>
#include "test_support.hxx"
#include "tournament_play_support.hxx"

using namespace sf4e;
using namespace sf4e::netplay::tournament;
using namespace sf4e::netplay::tournament::test;
using Kind = Output::Kind;

namespace {

constexpr std::uint64_t TickMs = 100;
// A host or join that works lands this long after it is sent.
constexpr std::uint64_t LandMs = 500;
constexpr std::uint64_t LeaseMs = 30000;

std::string RoomOf(int fighter) { return std::string(32, fighter == 0 ? 'a' : 'b'); }

// The bridge's claims and room for one match, as seat() and publish() decide them.
struct Bridge {
	std::optional<std::string> room;
	int holder = -1;
	std::uint64_t leaseUntil = 0, fence = 0;
	// A replaced room starts a new assignment.
	std::uint64_t generation = 1;
	std::array<std::uint64_t, 2> claimedAt{};
	std::array<bool, 2> claimed{};

	ClaimReply Claim(int fighter, std::uint64_t now) {
		claimed[fighter] = true;
		claimedAt[fighter] = now;
		ClaimReply reply;
		if (room) {
			reply.role = ClaimReply::Role::Room;
			reply.roomId = *room;
			reply.invitation = "sf4e3:" + *room;
			if (claimed[0] && claimed[1]) {
				Binding binding;
				binding.roomId = *room;
				binding.localSlot = fighter;
				binding.room.matchId = "emt_x";
				binding.room.assignmentGeneration = generation;
				binding.room.bindingRevision = 1;
				reply.binding = binding;
			}
			return reply;
		}
		const int other = 1 - fighter;
		const bool live = leaseUntil > now, mine = holder == fighter;
		const bool present = claimed[other] && claimedAt[other] + LeaseMs > now;
		if (live && !mine) { reply.role = ClaimReply::Role::Wait; reply.retryAfterMs = 1000; return reply; }
		if (!live && mine && present) {
			holder = other; ++fence; leaseUntil = now + LeaseMs;
			reply.role = ClaimReply::Role::Wait; reply.retryAfterMs = 2000;
			return reply;
		}
		if (live && mine) { if (!present) leaseUntil = now + LeaseMs; }
		else { holder = fighter; ++fence; leaseUntil = now + LeaseMs; }
		reply.role = ClaimReply::Role::Host;
		reply.leaseId = "lse_" + std::to_string(fence);
		reply.fence = std::to_string(fence);
		return reply;
	}
	// True when the room is now the match's.
	bool Publish(int fighter, const Output& publish, std::uint64_t now) {
		// A replacement, accepted while no game of the match is undecided.
		if (room && !publish.replaces.empty() && publish.replaces == *room) { room = publish.roomId; ++generation; return true; }
		if (room) return *room == publish.roomId;
		if (holder != fighter || leaseUntil <= now || publish.leaseId != "lse_" + std::to_string(fence)) return false;
		room = publish.roomId;
		return true;
	}
};

// One fighter's game: its state machine and the room as its runtime sees it.
struct Fighter {
	int index = 0;
	TournamentPlay play;
	// A host from this game never comes up: it stays opening until left.
	bool hostStuck = false;
	bool started = false;
	// The last join failed for a host that could not be reached.
	bool hostUnreachable = false;
	unsigned joins = 0;
	// This game's room control link is lost (the room's leader out of reach);
	// a battle is being prepared or played.
	bool controlLost = false, fighting = false;
	enum class Room { Idle, Hosting, Joining, Joined } room = Room::Idle;
	std::string roomId, target;
	std::uint64_t openedAt = 0;
	std::optional<ClaimReply> claimAnswer;
	std::optional<Output> publish;
	unsigned hosts = 0, leaves = 0;
	room::Snapshot snapshot;

	RoomView View() const {
		RoomView view;
		view.opening = room == Room::Hosting || room == Room::Joining;
		view.hostUnreachable = room == Room::Idle && hostUnreachable;
		view.fighting = fighting;
		if (room != Room::Joined) return view;
		view.controlLost = controlLost;
		view.joined = true;
		view.roomId = roomId;
		view.invitation = "sf4e3:" + roomId;
		view.authorityWritable = true;
		view.snapshot = &snapshot;
		return view;
	}
};

struct Set {
	Bridge bridge;
	std::array<Fighter, 2> fighters;
	std::uint64_t now = 0;

	Set() { fighters[0].index = 0; fighters[1].index = 1; }

	void Press(int fighter) {
		fighters[fighter].play.Start("brg_x", "emt_x", now);
		fighters[fighter].started = true;
	}
	bool Hosted(int fighter) const {
		const auto& f = fighters[fighter];
		return f.room == Fighter::Room::Joined && f.roomId == RoomOf(fighter);
	}
	void Land(Fighter& f) {
		if (f.room == Fighter::Room::Hosting && !f.hostStuck && now - f.openedAt >= LandMs) {
			f.room = Fighter::Room::Joined;
			f.roomId = RoomOf(f.index);
		} else if (f.room == Fighter::Room::Joining && now - f.openedAt >= LandMs) {
			// A join lands in a room whose host is in it, or fails.
			const int host = f.target == RoomOf(0) ? 0 : 1;
			if (Hosted(host)) { f.room = Fighter::Room::Joined; f.roomId = f.target; }
			else { f.room = Fighter::Room::Idle; f.hostUnreachable = true; }
		}
	}
	void Execute(Fighter& f, const Output& output) {
		switch (output.kind) {
		case Kind::Claim: f.claimAnswer = bridge.Claim(f.index, now); break;
		case Kind::Publish: f.publish = output; break;
		case Kind::Host:
			if (f.room == Fighter::Room::Idle) { f.room = Fighter::Room::Hosting; f.openedAt = now; ++f.hosts; f.hostUnreachable = false; }
			break;
		case Kind::Join:
			if (f.room == Fighter::Room::Idle) {
				f.room = Fighter::Room::Joining; f.openedAt = now; ++f.joins; f.hostUnreachable = false;
				f.target = output.invitation.substr(6);
			}
			break;
		case Kind::Leave:
			if (f.room != Fighter::Room::Idle) { f.room = Fighter::Room::Idle; f.roomId.clear(); ++f.leaves; }
			break;
		default: break;
		}
	}
	bool In(int fighter, const std::string& roomId) const {
		return fighters[fighter].room == Fighter::Room::Joined && fighters[fighter].roomId == roomId;
	}
	void Step() {
		for (auto& f : fighters) {
			if (!f.started) continue;
			Land(f);
			// Seated at the match's table while in the room, P1 by slot.
			auto& table = f.snapshot.tables[room::TournamentTable];
			table.p1 = In(0, f.roomId) ? 1 : 0;
			table.p2 = In(1, f.roomId) ? 2 : 0;
			// Answers arrive on the tick after their request.
			if (f.claimAnswer) { const auto answer = *f.claimAnswer; f.claimAnswer.reset(); f.play.OnRoom(Kind::Claim, answer, now); }
			if (f.publish) {
				const auto publish = *f.publish; f.publish.reset();
				if (bridge.Publish(f.index, publish, now)) f.play.OnRoom(Kind::Publish, bridge.Claim(f.index, now), now);
				else f.play.OnFailure(Kind::Publish, "lease_conflict", now);
			}
			for (const auto& output : f.play.Tick(now, f.View())) Execute(f, output);
		}
		now += TickMs;
	}
	bool BothInRoom() const {
		return fighters[0].play.Step() == RoomStep::InRoom && fighters[1].play.Step() == RoomStep::InRoom &&
			fighters[0].roomId == fighters[1].roomId;
	}
	// Runs until both fighters are in the match's room, or `limitMs` passes.
	bool RunUntilSeated(std::uint64_t limitMs) {
		const auto end = now + limitMs;
		while (now < end) { Step(); if (BothInRoom()) return true; }
		return false;
	}
};

// Player 1 first, player 2 first, or both on the same tick: the first claim
// hosts, the other joins its room, and both end in one room within seconds.
void TestEitherOrderSeatsBoth() {
	for (int first = 0; first < 3; ++first) {
		Set set;
		if (first == 2) { set.Press(0); set.Press(1); }
		else {
			set.Press(first);
			for (int tick = 0; tick < 20; ++tick) set.Step();
			// The first fighter is alone: it hosts and waits in its room.
			EXPECT(set.fighters[first].play.Step() == RoomStep::InRoom);
			set.Press(1 - first);
		}
		EXPECT_MSG(set.RunUntilSeated(10000), "order %d", first);
		EXPECT(set.fighters[0].hosts + set.fighters[1].hosts == 1);
	}
}

// Tonight's failure: player 2 pressed Play first and its host never came up;
// player 1 waited for good and player 2 stayed opening. Now player 2's open is
// given up after OpenTimeoutMs and closed, the lease goes to player 1, who
// hosts, and player 2 joins its room.
void TestStuckHostHandsOver() {
	Set set;
	set.fighters[1].hostStuck = true;
	set.Press(1);
	for (int tick = 0; tick < 50; ++tick) set.Step();
	set.Press(0);
	for (int tick = 0; tick < 20; ++tick) set.Step();
	EXPECT(set.fighters[1].play.Step() == RoomStep::Hosting);
	EXPECT(set.fighters[0].play.Step() == RoomStep::WaitingForHost);
	EXPECT(set.RunUntilSeated(2 * OpenTimeoutMs + 10000));
	EXPECT(set.fighters[0].roomId == RoomOf(0));
	// The open that never landed was closed, not left hanging.
	EXPECT(set.fighters[1].leaves >= 1 && set.fighters[1].play.FailedOpens() == 0);
}

// Neither game can open a room: each gives its open up and the lease passes
// between them, until MaxFailedOpens fail the match on both sides with
// RoomNotOpenedReason. Nothing is left opening, and it is bounded in time.
void TestNoRoomFailsWithAReason() {
	Set set;
	set.fighters[0].hostStuck = set.fighters[1].hostStuck = true;
	set.Press(0);
	set.Press(1);
	bool retried = false;
	const auto end = (2 * MaxFailedOpens + 2) * (OpenTimeoutMs + LeaseMs);
	while (set.now < end && (PlayUnderWay(set.fighters[0].play.GetPhase()) || PlayUnderWay(set.fighters[1].play.GetPhase()))) {
		set.Step();
		for (const auto& f : set.fighters) retried |= f.play.FailedOpens() > 0 && PlayUnderWay(f.play.GetPhase());
	}
	EXPECT(retried);
	for (const auto& f : set.fighters) {
		EXPECT(f.play.GetPhase() == Phase::Failed && f.play.Reason() == RoomNotOpenedReason);
		EXPECT(f.play.Step() == RoomStep::None);
		EXPECT(f.room == Fighter::Room::Idle);
	}
}

// One game alone whose host never comes up: its open is closed after
// OpenTimeoutMs and hosted again, MaxFailedOpens times, then the match fails.
// A Retry (Start) begins again from nothing.
void TestLoneStuckHostStops() {
	Set set;
	set.fighters[0].hostStuck = true;
	set.Press(0);
	while (set.now < (MaxFailedOpens + 1) * (OpenTimeoutMs + 5000) && PlayUnderWay(set.fighters[0].play.GetPhase())) set.Step();
	const auto& f = set.fighters[0];
	EXPECT(f.play.GetPhase() == Phase::Failed && f.play.Reason() == RoomNotOpenedReason);
	EXPECT(f.hosts == MaxFailedOpens && f.leaves == MaxFailedOpens && f.room == Fighter::Room::Idle);
	set.fighters[0].hostStuck = false;
	set.Press(0);
	EXPECT(set.fighters[0].play.FailedOpens() == 0);
	for (int tick = 0; tick < 20; ++tick) set.Step();
	EXPECT(set.fighters[0].play.Step() == RoomStep::InRoom);
}

// Stop while the room is still opening closes it, however long it has been
// opening (it once closed only an open younger than OpenTimeoutMs), and says
// nothing about a room while the fighter only waits.
void TestStopClosesAnOpen() {
	Set set;
	set.fighters[0].hostStuck = true;
	set.Press(0);
	// Into the second host, which has been opening for 10 s.
	while (set.now < OpenTimeoutMs + 10000) set.Step();
	EXPECT(set.fighters[0].hosts == 2);
	EXPECT(set.fighters[0].room == Fighter::Room::Hosting);
	set.fighters[0].play.Stop();
	set.Step();
	EXPECT(set.fighters[0].room == Fighter::Room::Idle && set.fighters[0].play.Step() == RoomStep::None);

	// The other fighter only waits for the host: no room, nothing to leave.
	Set waiting;
	waiting.fighters[0].hostStuck = true;
	waiting.Press(0);
	waiting.Step();
	waiting.Step();
	waiting.Press(1);
	for (int tick = 0; tick < 10; ++tick) waiting.Step();
	auto& f = waiting.fighters[1];
	EXPECT(f.play.Step() == RoomStep::WaitingForHost);
	f.play.Stop();
	EXPECT(f.play.GetPhase() == Phase::Idle);
	EXPECT(f.play.Tick(waiting.now, f.View()).size() <= 1);  // at most the helper's Forget
	EXPECT(f.leaves == 0 && f.room == Fighter::Room::Idle);
}

// The host's game closes under the match's room (3 December, 00:56). The
// other fighter is sent to that room, which cannot be reached: it once tried
// twice, 30 s apart, before hosting a new room. One join that cannot reach
// the host is enough now; the new room replaces the old one at the bridge.
void TestGoneHostIsReplacedAfterOneJoin() {
	Set set;
	set.Press(0);
	set.Press(1);
	EXPECT(set.RunUntilSeated(10000));
	const int host = set.Hosted(0) ? 0 : 1, guest = 1 - host;
	// The host's game shuts down: its room is gone for the guest too.
	set.fighters[host].started = false;
	set.fighters[host].room = set.fighters[guest].room = Fighter::Room::Idle;
	const auto joinsBefore = set.fighters[guest].joins;
	bool replacing = false;
	const auto end = set.now + 15000;
	while (set.now < end && !(set.bridge.room == RoomOf(guest) && set.fighters[guest].play.Step() == RoomStep::InRoom)) {
		set.Step();
		replacing |= set.fighters[guest].play.Step() == RoomStep::Replacing;
	}
	EXPECT(set.bridge.room == RoomOf(guest) && set.fighters[guest].play.Step() == RoomStep::InRoom);
	EXPECT(replacing && set.fighters[guest].joins == joinsBefore + 1);
}


// The organizer test of 3 December: after game 1 the host's network died
// (its game could still reach the bridge). Game 2 never linked, and the other
// fighter sat in the dead room with "Room control is recovering" until the
// host restarted its game. Now, past ControlLostReplaceMs outside a battle,
// the other fighter leaves and opens a new room in that one's place, and the
// host joins it when it is back.
void TestDeadHostRoomIsReplaced() {
	Set set;
	set.Press(0);
	set.Press(1);
	EXPECT(set.RunUntilSeated(10000));
	const int host = set.Hosted(0) ? 0 : 1, guest = 1 - host;
	const auto deadRoom = set.fighters[guest].roomId;
	// The host's game goes quiet; both games still show the room, unreachable.
	set.fighters[host].started = false;
	set.fighters[guest].controlLost = true;
	// Not during a battle: the game keeps its connection and its room.
	set.fighters[guest].fighting = true;
	for (int tick = 0; tick < 2 * ControlLostReplaceMs / TickMs; ++tick) set.Step();
	EXPECT(set.fighters[guest].leaves == 0 && set.fighters[guest].roomId == deadRoom);
	set.fighters[guest].fighting = false;
	const auto end = set.now + ControlLostReplaceMs + 10000;
	while (set.now < end && !(set.bridge.room == RoomOf(guest) && set.fighters[guest].play.Step() == RoomStep::InRoom)) set.Step();
	EXPECT(set.bridge.room == RoomOf(guest));  // the dead room was replaced
	EXPECT(set.fighters[guest].leaves == 1 && set.fighters[guest].play.Step() == RoomStep::InRoom);
	// The old room was not published as its own replacement.
	EXPECT(set.bridge.generation == 2);
	// The host comes back, still in its old room, and follows the bridge.
	set.fighters[guest].controlLost = false;
	set.fighters[host].controlLost = true;
	set.fighters[host].started = true;
	const auto back = set.now + 15000;
	while (set.now < back && !set.BothInRoom()) {
		set.Step();
		if (set.fighters[host].roomId != deadRoom) set.fighters[host].controlLost = false;
	}
	EXPECT(set.BothInRoom() && set.fighters[host].roomId == RoomOf(guest));
}

// A fighter who leaves mid-set gets AwayBetweenGamesMs, or AwayDuringGameMs
// when they went during a game; past it the organizer decides. Nothing is
// forfeited, and the clock clears when they are back in their seat.
void TestAwayOpponentGetsTheirAllowance() {
	for (int duringGame = 0; duringGame < 2; ++duringGame) {
		Set set;
		set.Press(0);
		set.Press(1);
		EXPECT(set.RunUntilSeated(10000));
		for (int tick = 0; tick < 20; ++tick) set.Step();
		auto& stays = set.fighters[0];
		EXPECT(stays.play.OpponentAwayMs() == 0 && !stays.play.OrganizerDecides());
		const auto allowance = duringGame ? AwayDuringGameMs : AwayBetweenGamesMs;
		stays.fighting = duringGame != 0;
		// Fighter 2 closes their game.
		set.fighters[1].started = false;
		set.fighters[1].room = Fighter::Room::Idle;
		set.fighters[1].roomId.clear();
		const auto wentAt = set.now;
		set.Step();
		stays.fighting = false;
		EXPECT_MSG(stays.play.AwayAllowanceMs() == allowance, "during a game %d", duringGame);
		while (set.now + TickMs < wentAt + allowance) set.Step();
		EXPECT(stays.play.OpponentAwayMs() > 0 && !stays.play.OrganizerDecides());
		for (int tick = 0; tick < 3; ++tick) set.Step();
		EXPECT(stays.play.OrganizerDecides());
		EXPECT(PlayUnderWay(stays.play.GetPhase()));
		// They come back and press Play again: the clock clears.
		set.Press(1);
		EXPECT(set.RunUntilSeated(20000));
		set.Step();
		EXPECT(stays.play.OpponentAwayMs() == 0 && !stays.play.OrganizerDecides());
	}
}

}

// A table the organizer holds for the stream shows as held, asks for no
// permit, and stops showing it once let go.
static void TestHeldForStream() {
	TournamentPlay play;
	play.Start("brg_x", "emt_x", 0);
	play.Tick(0, {});
	play.OnRoom(Kind::Claim, Room(RoomA, MakeBinding(RoomA, 1)), 0);
	JoinNamed(play, 50);
	room::Snapshot snapshot;
	snapshot.tournament = MakeBinding(RoomA, 1).room;
	snapshot.tournament.startHeld = true;
	auto& table = snapshot.tables[room::TournamentTable];
	table.phase = room::TablePhase::Ready;
	table.streamHold = true;
	auto out = play.Tick(100, Joined(RoomA, &snapshot, false));
	EXPECT(play.HeldForStream() && !play.WaitingForPermit() && Count(out, Kind::Prepare) == 0);
	table.streamHold = false;
	table.permitGeneration = 7;
	out = play.Tick(200, Joined(RoomA, &snapshot, false));
	EXPECT(!play.HeldForStream() && play.WaitingForPermit() && Count(out, Kind::Prepare) == 1);
}

// A fighter who drops out of a room held for the stream is not on the away
// clock; once the hold ends, an empty seat is.
static void TestAHeldSetStopsTheAwayClock() {
	TournamentPlay play;
	play.Start("brg_x", "emt_x", 0);
	play.Tick(0, {});
	play.OnRoom(Kind::Claim, Room(RoomA, MakeBinding(RoomA, 1)), 0);
	JoinNamed(play, 50);
	room::Snapshot snapshot;
	snapshot.tournament = MakeBinding(RoomA, 1).room;
	auto& table = snapshot.tables[room::TournamentTable];
	table.p1 = 1;
	table.p2 = 2;
	table.streamHold = true;
	play.Tick(100, Joined(RoomA, &snapshot, false));
	table.p2 = 0;
	play.Tick(200, Joined(RoomA, &snapshot, false));
	play.Tick(200 + AwayBetweenGamesMs * 2, Joined(RoomA, &snapshot, false));
	EXPECT(play.OpponentAwayMs() == 0 && !play.OrganizerDecides());
	table.streamHold = false;
	play.Tick(300 + AwayBetweenGamesMs * 2, Joined(RoomA, &snapshot, false));
	play.Tick(400 + AwayBetweenGamesMs * 2, Joined(RoomA, &snapshot, false));
	EXPECT(play.OpponentAwayMs() == 100);
}

int main() {
	TestEitherOrderSeatsBoth();
	TestStuckHostHandsOver();
	TestNoRoomFailsWithAReason();
	TestLoneStuckHostStops();
	TestStopClosesAnOpen();
	TestGoneHostIsReplacedAfterOneJoin();
	TestDeadHostRoomIsReplaced();
	TestAwayOpponentGetsTheirAllowance();
	TestHeldForStream();
	TestAHeldSetStopsTheAwayClock();
	if (TEST_FAILURES()) std::printf("%d failure(s)\n", TEST_FAILURES());
	else std::printf("tournament room open tests passed\n");
	return TEST_EXIT_CODE();
}
