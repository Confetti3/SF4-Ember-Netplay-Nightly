// Shared fixtures of the TournamentPlay tests (tournament_play_test.cxx,
// tournament_room_open_test.cxx): two room ids, a match's binding and the
// claim and room views the bridge and the room hand a fighter.
#pragma once
#include "../netplay/TournamentPlay.hxx"

#include <optional>
#include <string>
#include <vector>
#include "test_support.hxx"

namespace sf4e { namespace netplay { namespace tournament { namespace test {

inline const std::string RoomA(32, 'a');
inline const std::string RoomB(32, 'b');

inline Binding MakeBinding(const std::string& roomId, int slot, std::uint64_t revision = 1) {
	Binding binding;
	binding.roomId = roomId;
	binding.localSlot = slot;
	binding.room.matchId = "emt_6f1c0d2a-6a9c-4f30-9c5e-0d8f4f0b9a12";
	binding.room.assignmentGeneration = 1;
	binding.room.bindingRevision = revision;
	binding.room.gamesToWin = 2;
	binding.room.fighters[0] = {std::string(64, 'a'), "emb1_aaaa"};
	binding.room.fighters[1] = {std::string(64, 'b'), "emb1_bbbb"};
	return binding;
}

inline ClaimReply Room(const std::string& roomId, std::optional<Binding> binding) {
	ClaimReply reply;
	reply.role = ClaimReply::Role::Room;
	reply.roomId = roomId;
	reply.invitation = "sf4e3:" + roomId;
	reply.binding = std::move(binding);
	return reply;
}

inline std::size_t Count(const std::vector<Output>& outputs, Output::Kind kind) {
	std::size_t count = 0;
	for (const auto& output : outputs) count += output.kind == kind;
	return count;
}

inline const Output* Find(const std::vector<Output>& outputs, Output::Kind kind) {
	for (const auto& output : outputs) if (output.kind == kind) return &output;
	return nullptr;
}

inline RoomView Joined(const std::string& roomId, const room::Snapshot* snapshot, bool writable = true) {
	RoomView view;
	view.joined = true;
	view.roomId = roomId;
	view.invitation = "sf4e3:" + roomId;
	view.authorityWritable = writable;
	view.snapshot = snapshot;
	return view;
}

inline RoomView Opening() {
	RoomView view;
	view.opening = true;
	return view;
}

// The join of the room the bridge named goes out. A match acts only on rooms
// it opened, so a test puts it in the match's room this way.
inline void JoinNamed(TournamentPlay& play, std::uint64_t now) {
	EXPECT(Count(play.Tick(now, {}), Output::Kind::Join) == 1);
}

} } } }
