#pragma once

#include <array>
#include <cstdint>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include "../common/MatchResult.hxx"
#include "../session/RoomModel.hxx"
#include "MatchRoomFollower.hxx"

// Playing one bridge-run tournament match (spec 14 to 16), as a pure state
// machine the runtime ticks. It decides which helper request to send, when to
// host or join the match's room, when the room's leader applies the bridge's
// binding, when to fetch each game's permit and tell the room, and what to
// report after each game. It never touches the game, the helper or the room
// itself: the runtime turns each Output into the real call and feeds every
// answer back. Which room to join or leave is MatchRoomFollower's: a room the
// player opened by hand is never left, joined over or published.
namespace sf4e { namespace netplay { namespace tournament {

// How often a fighter claims the match again: it renews a provisioning lease
// and picks up a newer binding.
constexpr std::uint64_t ClaimIntervalMs = 10000;
// How soon after a claim a change of the fighter's Ready is claimed, so the
// bridge hears it at once, however often they press it.
constexpr std::uint64_t ReadyClaimSpacingMs = 2000;
// How soon a failed request is tried again.
constexpr std::uint64_t RetryMs = 5000;
// How often a fighter waiting for a permit asks the bridge, at most.
constexpr std::uint64_t PrepareIntervalMs = 2000;
// How long a host or join may take before it is given up (the room closed)
// and tried again, which is also how long one still opening counts as the
// match's.
constexpr std::uint64_t OpenTimeoutMs = 30000;
// Hosts and joins in a row that do not land in a room before the match stops
// as Failed with RoomNotOpenedReason; the player may start it again. It leaves
// room for two failed joins and the replacement host they lead to. Between
// them the bridge hands hosting to the other fighter when this one's host
// does not come up.
constexpr unsigned MaxFailedOpens = 4;
// Why a match failed whose room did not open (Reason()).
constexpr const char* RoomNotOpenedReason = "room_not_opened";
// Joins of the match's room that fail in a row before this fighter hosts a
// new room in its place: its host is gone (left, or closed the game). One is
// enough when the join could not reach the host at all.
constexpr unsigned ReplaceAfterFailedJoins = 2;
// How long this game may sit in the match's room with its control link lost,
// outside a battle, before it takes that room for gone: it leaves and opens a
// new room in its place, which the other fighter joins when it is back.
// Without it a host whose network died holds the other fighter for good.
constexpr std::uint64_t ControlLostReplaceMs = 20000;
// How long the other fighter may be away from the match's room (gone from its
// seat, or out of reach) before the organizer decides, as decided on
// 2 December: 90 s when it went during a game, 3 minutes between games.
// Nothing is forfeited: play carries on if they come back.
constexpr std::uint64_t AwayDuringGameMs = 90000;
constexpr std::uint64_t AwayBetweenGamesMs = 180000;
// How many times a game's report is handed to the helper before the match
// stops as unsaved; the tries are RetryMs apart.
constexpr int MaxReportAttempts = 6;
// Why a match finished whose last game ended on a lost connection (Reason()).
constexpr const char* ConnectionLostReason = "connection_lost";

// The bridge's binding, as the fighter's own helper checked it.
struct Binding {
	std::string roomId;
	room::TournamentBinding room;
	int localSlot = -1;
};

// The answer to a claim or a room publish.
struct ClaimReply {
	enum class Role { Host, Wait, Room } role = Role::Wait;
	std::string leaseId, fence, roomId, invitation;
	std::uint64_t retryAfterMs = 0;
	std::optional<Binding> binding;
};

// The answer to a prepare: the permit for `generation`, or not yet.
struct PrepareReply {
	bool permitted = false;
	std::uint64_t generation = 0;
	std::string permitId;
	// How long the game may start after the bridge issued the permit (its
	// start_by less its issued_at, both on the bridge's clock).
	std::uint64_t startWindowMs = 0;
	std::uint64_t retryAfterMs = 0;
};

// How this fighter's game saw a game played, for the report to a bridge that
// takes it: both fighters' three-letter codes by side, whether the inputs
// went through a relay at its end, and the median round trip. Empty when the
// game did not know all three.
struct GamePlayed {
	std::array<std::string, 2> fighters;
	bool relayed = false;
	unsigned rttMs = 0;
	bool Valid() const {
		const auto code = [](const std::string& c) { return c.size() == 3; };
		return code(fighters[0]) && code(fighters[1]) && rttMs >= 1 && rttMs <= 999;
	}
};

struct Output {
	enum class Kind {
		Claim, Publish, Prepare, Report,  // helper requests
		Host, Join, Leave,                // room commands
		Bind, PermitReady,                // room changes
		Forget,                           // the helper drops what it verified
	} kind = Kind::Claim;
	bool ready = false;                           // Claim: this fighter pressed Ready at the match's table
	std::string roomId, invitation;               // Publish, Join
	std::string leaseId, fence, replaces;         // Publish
	std::uint64_t generation = 0;                 // Prepare, Report, PermitReady
	std::string permitId;                         // PermitReady
	std::uint64_t startWindowMs = 0;              // PermitReady
	std::string result;                           // Report: p1_win, p2_win, draw, abort or cancel
	std::uint64_t captureFrame = 0, confirmedFrame = 0;  // Report; zero when absent
	GamePlayed played;                            // Report; sent only when Valid
	room::TournamentBinding binding;              // Bind
};

enum class Phase { Idle, Claiming, Opening, InRoom, Finished, Failed };

// Where the match's room stands while a match is under way, for the set
// screen. Only InRoom means the player is in the match's room.
enum class RoomStep {
	None,            // no match under way, or the bridge has not answered yet
	WaitingForHost,  // the other fighter opens the room; nothing to leave
	Hosting,         // this game is opening the room
	Joining,         // this game is joining the other fighter's room
	Replacing,       // the other fighter's room is gone: this game opens a new one
	InRoom,          // in the match's room
};

// Claiming, opening or in the room: a match under way. Idle, finished and
// failed ones hold nothing.
inline bool PlayUnderWay(Phase phase) { return phase == Phase::Claiming || phase == Phase::Opening || phase == Phase::InRoom; }

class TournamentPlay {
public:
	void Start(std::string bridgeId, std::string matchId, std::uint64_t nowMs);
	// Leaves the match's room and forgets it. Safe to call in any phase.
	void Stop();
	// Gives the match up for a reason outside it (the helper is gone): Failed
	// with `reason`. Nothing when no match is under way.
	void Abandon(const std::string& reason);
	std::vector<Output> Tick(std::uint64_t nowMs, const RoomView& room);

	// The answer to a Claim or a Publish: both name the match's room.
	void OnRoom(Output::Kind request, const ClaimReply& reply, std::uint64_t nowMs);
	void OnPrepare(const PrepareReply& reply, std::uint64_t nowMs);
	// A Claim, Publish or Prepare failed. Reports have their own answers.
	void OnFailure(Output::Kind request, const std::string& code, std::uint64_t nowMs);
	// The helper saved (and perhaps sent) generation's report.
	void OnReported(std::uint64_t generation);
	// The helper did not save generation's report.
	void OnReportFailed(std::uint64_t generation, const std::string& code, std::uint64_t nowMs);
	// A rollback-confirmed native result of the bound table's game.
	void OnTerminal(std::uint64_t generation, room::MatchResult result, std::uint64_t captureFrame, std::uint64_t confirmedFrame,
		const GamePlayed& played = {});
	// This fighter's game of `generation` lost its link to the other fighter.
	// Said before the game ends, whichever fighter's abort the room takes.
	void OnConnectionLost(std::uint64_t generation);
	// The battle of `generation` was running (GGPO frame `frame`) when its
	// link broke. Its abort report names that frame, so the bridge knows the
	// game had begun: a fighter who left during it loses it.
	void OnBattleBroke(std::uint64_t generation, std::uint64_t frame);

	Phase GetPhase() const { return phase_; }
	const std::string& BridgeId() const { return bridgeId_; }
	const std::string& MatchId() const { return matchId_; }
	// Why the match ended or failed: a stable code, empty otherwise. A match
	// whose last report was the abort of a game that lost its connection
	// finishes with ConnectionLostReason.
	const std::string& Reason() const { return reason_; }
	// Waiting for the other fighter's room, or for the bridge's permit.
	bool WaitingForOpponent() const { return waitingForOpponent_; }
	RoomStep Step() const;
	// Hosts and joins in a row that did not open the room: the set screen
	// says it is trying again. MaxFailedOpens of them fail the match.
	unsigned FailedOpens() const { return room_.FailedOpens(); }
	bool WaitingForPermit() const { return waitingForPermit_; }
	// The other fighter was in the match's room and is not now (left their
	// seat, or this game lost touch with the room): how long ago, 0 while they
	// are there. Their allowance is AwayDuringGameMs or AwayBetweenGamesMs, by
	// whether a game was under way when they went.
	std::uint64_t OpponentAwayMs() const { return awaySinceMs_ ? lastNowMs_ - awaySinceMs_ : 0; }
	std::uint64_t AwayAllowanceMs() const { return awayDuringGame_ ? AwayDuringGameMs : AwayBetweenGamesMs; }
	// The other fighter is away past their allowance: the organizer decides.
	bool OrganizerDecides() const { return awaySinceMs_ && OpponentAwayMs() >= AwayAllowanceMs(); }
	// The organizer holds this set's next game for the stream.
	bool HeldForStream() const { return heldForStream_; }
	// A game's report is not saved yet. Reports go out under the current
	// match, so another match waits until they are.
	bool SavingReports() const { return !unsaved_.empty(); }

private:
	void Fail(Phase phase, const std::string& reason);
	// This fighter is seated at the match's bound table in the match's room,
	// and has pressed Ready there.
	bool SeatReady(const RoomView& room) const;
	void FollowClaim(std::uint64_t nowMs, const RoomView& room, std::vector<Output>& out);
	void TrackOpponent(std::uint64_t nowMs, const RoomView& room);
	// A permit is held for a game not reported yet.
	bool GameUndecided() const;
	void TrackPermits(std::uint64_t nowMs, const RoomView& room, std::vector<Output>& out);
	// Hands `report` to the helper and keeps it until the helper saved it.
	void SendReport(Output report, std::vector<Output>& out);
	void ResendReports(std::uint64_t nowMs, std::vector<Output>& out);
	void ReportsSettled();
	// The match moved to another room: the last room's permits and games go (OnRoom).
	void RetireRoomAttempts();
	// No permit is held for a game not reported, no report waits to be saved,
	// and no prepare is out: a room may be replaced.
	bool AttemptsSettled() const;

	Phase phase_ = Phase::Idle;
	std::string bridgeId_, matchId_, reason_;
	std::vector<Output> pending_;
	bool claimInFlight_ = false, prepareInFlight_ = false, publishInFlight_ = false;
	std::uint64_t nextClaimMs_ = 0, nextPrepareMs_ = 0, nextPublishMs_ = 0;
	// The Ready the last claim said, and when it was sent. A claim that
	// failed waits out its retry, whatever changed.
	bool claimedReady_ = false, claimFailed_ = false;
	std::uint64_t claimedAtMs_ = 0;
	// The provisioning lease from a Host answer, until the room is published.
	std::string leaseId_, fence_;
	// The match's room that could not be joined: this game hosts a new one and
	// publishes it in that room's place, until the bridge names another.
	std::string replacing_;
	// The room the bridge last named for the match and this game accepted; a
	// replacement under way or refused leaves it as it is.
	std::string matchRoom_;
	// Rooms the match moved away from: an answer naming one is older than the move.
	std::set<std::string> retiredRooms_;
	bool published_ = false;
	std::string publishedInvitation_, publishingInvitation_;
	// The room the bridge names for the match, hosting or joining it, and
	// leaving: at once, or after the last battle of a finished match.
	MatchRoomFollower room_{OpenTimings{OpenTimeoutMs, OpenTimeoutMs, OpenTimeoutMs}};
	// When the binding was last handed to the room. The room can refuse it for
	// a moment (a quorum round in progress), so it is offered again, at most
	// once a second, until the room shows it.
	std::uint64_t boundAtMs_ = 0, offeredGeneration_ = 0, offeredRevision_ = 0;
	std::optional<Binding> binding_;
	bool waitingForOpponent_ = false, waitingForPermit_ = false, heldForStream_ = false;
	// In the match's room on the last tick.
	bool inRoom_ = false;
	std::uint64_t lastNowMs_ = 0;
	// Since when this game, in the match's room, has had its control link lost
	// outside a battle; 0 when it has not.
	std::uint64_t controlLostSinceMs_ = 0;
	// The other fighter was seen in the match's room; since when they are
	// away (0 when there), and whether a game was under way when they went.
	bool seenOpponent_ = false, awayDuringGame_ = false;
	std::uint64_t awaySinceMs_ = 0;
	// Permits this fighter holds, by generation; games that started; games reported.
	struct HeldPermit { std::string id; std::uint64_t startWindowMs = 0; };
	std::map<std::uint64_t, HeldPermit> permits_;
	std::map<std::uint64_t, std::uint64_t> permitToldMs_;
	std::set<std::uint64_t> started_, reported_;
	// Reports the helper has not saved yet, by generation: sent and waiting for
	// the answer, or waiting to be sent again. The helper keeps the match's
	// permits until they are saved, so Forget waits for them, and no further
	// game is prepared while one is unsaved.
	struct UnsavedReport { Output report; int attempts = 0; bool inFlight = false; std::uint64_t retryAtMs = 0; };
	std::map<std::uint64_t, UnsavedReport> unsaved_;
	// The prepare out when the room changed answers for the last room.
	bool dropPrepare_ = false;
	bool forgetAfterReports_ = false;
	// The last game whose link to the other fighter dropped, and whether the
	// last report sent was that game's abort. Any other report, a cancel or
	// a result, clears it, and so does an abort for another reason.
	std::uint64_t lostGeneration_ = 0;
	// The game whose battle broke, and the frame it broke at (OnBattleBroke).
	std::uint64_t brokeGeneration_ = 0, brokeFrame_ = 0;
	bool lastLostConnection_ = false;
};

// The wire name of a native result in a report.
const char* ResultName(room::MatchResult result);

} } }
