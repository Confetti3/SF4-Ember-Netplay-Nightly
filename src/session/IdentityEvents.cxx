#include "IdentityEvents.hxx"
#include "HubAnswers.hxx"
#include "../common/Utf8Text.hxx"
#include <nlohmann/json.hpp>
#include <algorithm>

namespace sf4e { namespace session {
namespace {
// The string at `key`, kept to `limit` characters, as the helper counts
// them: a name is never cut inside a character.
std::string Text(const nlohmann::json& object, const char* key, std::size_t limit = 256) {
    const auto it = object.find(key);
    return it == object.end() || !it->is_string() ? std::string() : Utf8Head(it->get_ref<const std::string&>(), limit);
}

// The whole number at `key`, or 0; and whether `key` is true.
std::uint64_t Number(const nlohmann::json& object, const char* key) {
    const auto it = object.find(key);
    return it != object.end() && it->is_number_unsigned() ? it->get<std::uint64_t>() : 0;
}
bool Flag(const nlohmann::json& object, const char* key) {
    const auto it = object.find(key);
    return it != object.end() && it->is_boolean() && it->get<bool>();
}

// Two values of a pair at `key` (a player each), read by `one`.
template<class F> void Pair(const nlohmann::json& object, const char* key, F one) {
    const auto it = object.find(key);
    if (it == object.end() || !it->is_array() || it->size() != 2) return;
    for (int slot = 0; slot < 2; ++slot) one(slot, (*it)[slot]);
}
std::vector<std::string> Names(const nlohmann::json& object, const char* key, std::size_t most) {
    std::vector<std::string> names;
    for (const auto& name : object.value(key, nlohmann::json::array()))
        if (name.is_string() && names.size() < most) names.push_back(Utf8Head(name.get<std::string>(), 64));
    return names;
}

// The desk's header and side panes (the helper's `board`, tournament/desk.rs).
netplay::DeskBoard BoardOf(const nlohmann::json& data) {
    netplay::DeskBoard b;
    const auto found = data.find("board");
    if (found == data.end() || !found->is_object()) return b;
    const auto& board = *found;
    b.event = Text(data, "event", 64);
    b.title = Text(board, "title", 64); b.state = Text(board, "state", 16); b.format = Text(board, "format", 16);
    b.rounds = static_cast<int>((std::min<std::uint64_t>)(Number(board, "rounds"), 16));
    if (const auto games = Number(board, "games_to_win")) b.gamesToWin = static_cast<int>((std::min<std::uint64_t>)(games, 9));
    b.entrants = Number(board, "entrants"); b.checkedIn = Number(board, "checked_in"); b.checkIn = Flag(board, "check_in");
    const auto stream = board.value("stream", nlohmann::json::object());
    if (stream.is_object()) {
        b.streamSet = Text(stream, "set", 64); b.streamQueue = Names(stream, "queue", 8);
        if (const auto it = stream.find("break_secs"); it != stream.end() && it->is_number_unsigned())
            b.onDeck.breakSeconds = static_cast<unsigned>((std::min<std::uint64_t>)(it->get<std::uint64_t>(), 600));
    }
    b.attention = board.contains("needs");
    for (const auto& need : board.value("needs", nlohmann::json::array()))
        if (need.is_object() && b.needs.size() < 32)
            b.needs.push_back({Text(need, "set", 64), Text(need, "reason", 16), Number(need, "since"), Names(need, "names", 2)});
    b.unlinked = Names(board, "unlinked", 8); b.notCheckedIn = Names(board, "not_checked_in", 8);
    b.waitingMinutes = static_cast<int>((std::min<std::uint64_t>)(Number(board, "waiting_minutes"), 600));
    for (const auto& m : board.value("messages", nlohmann::json::array()))
        if (m.is_object() && b.messages.size() < 160) {
            netplay::DeskMessages one; one.set = Text(m, "set", 64);
            Pair(m, "dm", [&](int slot, const nlohmann::json& v) { if (v.is_string()) one.dm[slot] = Utf8Head(v.get<std::string>(), 16); });
            Pair(m, "ready", [&](int slot, const nlohmann::json& v) { one.ready[slot] = v.is_boolean() && v.get<bool>(); });
            b.messages.push_back(std::move(one));
        }
    for (const auto& d : board.value("done", nlohmann::json::array()))
        if (d.is_object() && b.done.size() < 3) b.done.push_back({Text(d, "set", 64), Number(d, "at")});
    return b;
}

// The account at `data.account`, its user ID kept to `idLimit` characters;
// empty when there is none, and 0 for a connection time not given as a number.
netplay::IdentityAccount AccountOf(const nlohmann::json& data, std::size_t idLimit) {
    const auto account = data.value("account", nlohmann::json());
    if (!account.is_object()) return {};
    const auto at = account.find("connected_at");
    return {Text(account, "user_id", idLimit), Text(account, "username", 64),
        at != account.end() && at->is_number_unsigned() ? at->get<std::uint64_t>() : 0};
}
}

netplay::DeskSet DecodeDeskSet(const nlohmann::json& set) {
    netplay::DeskSet d;
    d.id = Text(set, "id", 64); d.roundLabel = Text(set, "round_label", 64);
    d.state = Text(set, "desk_state", 32); d.matchId = Text(set, "match_id", 64); d.revision = Text(set, "revision", 32);
    const auto players = set.value("players", nlohmann::json::array());
    for (std::size_t slot = 0; slot < 2 && slot < players.size(); ++slot)
        if (players[slot].is_string()) d.players[slot] = players[slot].get<std::string>(); // the helper keeps them to 64 characters
    const auto score = set.find("score");
    if (score != set.end() && score->is_array() && score->size() == 2 && (*score)[0].is_number_integer() && (*score)[1].is_number_integer()) {
        d.score[0] = (*score)[0].get<int>(); d.score[1] = (*score)[1].get<int>(); d.scored = true;
    }
    const auto round = set.find("round");
    if (round != set.end() && round->is_number_integer()) d.round = round->get<int>();
    d.held = set.value("held", false); d.startHeld = Flag(set, "start_held"); d.onDeck = Flag(set, "on_deck");
    d.releaseAt = Number(set, "release_at");
    d.bothReady = Flag(set, "both_ready");
    d.readyAt = Number(set, "ready_at");
    Pair(set, "entries", [&](int slot, const nlohmann::json& v) { if (v.is_string()) d.entries[slot] = Utf8Head(v.get<std::string>(), 64); });
    if (const auto position = set.find("position"); position != set.end() && position->is_number_unsigned())
        d.position = static_cast<int>((std::min<std::uint64_t>)(position->get<std::uint64_t>(), 1024));
    Pair(set, "seeds", [&](int slot, const nlohmann::json& v) { if (v.is_number_unsigned()) d.seeds[slot] = static_cast<int>((std::min<std::uint64_t>)(v.get<std::uint64_t>(), 999)); });
    Pair(set, "checked_in", [&](int slot, const nlohmann::json& v) { d.checkedIn[slot] = v.is_boolean() && v.get<bool>(); });
    Pair(set, "test", [&](int slot, const nlohmann::json& v) { d.test[slot] = v.is_boolean() && v.get<bool>(); });
    Pair(set, "characters", [&](int slot, const nlohmann::json& v) { if (v.is_string()) d.characters[slot] = Utf8Head(v.get<std::string>(), 4); });
    for (const auto& r : set.value("results", nlohmann::json::array()))
        if (r.is_number_unsigned() && r.get<std::uint64_t>() <= 2 && d.results.size() < 16) d.results.push_back(static_cast<int>(r.get<std::uint64_t>()));
    d.openSince = Number(set, "open_since"); d.forfeit = Text(set, "forfeit", 16);
    if (const auto link = set.find("link"); link != set.end() && link->is_object()) {
        const auto rtt = link->value("rtt_ms", nlohmann::json());
        if (rtt.is_number_unsigned() && rtt.get<std::uint64_t>() >= 1 && rtt.get<std::uint64_t>() <= 999) {
            d.linkRttMs = static_cast<unsigned>(rtt.get<std::uint64_t>());
            d.linkRelayed = link->value("relayed", false);
        }
    }
    for (const auto& game : set.value("games", nlohmann::json::array()))
        if (game.is_object() && d.games.size() < 16)
            d.games.push_back({Text(game, "attempt_id", 64), Text(game, "outcome", 32), Text(game, "state", 32)});
    return d;
}

void ApplyTournamentEvent(const nlohmann::json& event, netplay::IdentityView& live) {
    // The answer is decoded into a copy that replaces the live view only once
    // all of it has parsed. A malformed answer changes nothing, and never
    // reaches the room's own failure handling.
    netplay::IdentityView view = live;
    try {
    const auto status = event.find("identity");
    if (status != event.end() && status->is_object()) {
        view.known = true;
        view.state = Text(*status, "state", 32);
        view.reason = Text(*status, "reason", 64);
        view.emberId = Text(*status, "ember_id", 64);
        view.fingerprint = Text(*status, "fingerprint", 32);
        view.backend = Text(*status, "backend", 32);
        view.passphraseRequired = status->value("passphrase_required", false);
    }
    view.requestId = event.value("request_id", std::uint64_t(0));
    view.op = Text(event, "op", 64);
    view.ok = event.value("ok", false);
    view.failure = Text(event, "reason", 64);
    if (view.op == "identity_preview_import" || view.op == "identity_import" || view.op == "identity_reset") {
        view.previewEmberId.clear(); view.previewFingerprint.clear();
        view.previewSame = view.previewReplaces = false;
    }
    if (view.op == "desk_act") view.deskMade.clear();
    const auto found = event.find("data");
    if (!view.ok || found == event.end() || !found->is_object()) { live = std::move(view); return; }
    const auto& data = *found;
    if (view.op == "bridge_list") {
        view.bridges.clear();
        // Up to 16 the player approved, and the services built into the helper.
        for (const auto& bridge : data.value("bridges", nlohmann::json::array()))
            if (bridge.is_object() && view.bridges.size() < 24)
                view.bridges.push_back({Text(bridge, "bridge_id", 64), Text(bridge, "origin"), Text(bridge, "display_name", 64),
                    bridge.value("builtin", false), bridge.value("active", false)});
        view.removedBridges.clear();
        for (const auto& removed : data.value("removed", nlohmann::json::array()))
            if (removed.is_string() && view.removedBridges.size() < 64)
                view.removedBridges.push_back(Utf8Trim(removed.get<std::string>(), 64));
    } else if (view.op == "bridge_inspect") {
        const auto profile = data.value("profile", nlohmann::json::object());
        view.inspected = {Text(profile, "bridge_id", 64), Text(profile, "origin"), Text(profile, "display_name", 64)};
        // Reflect a rename in this screen without waiting for the next bridge list.
        const auto& inspected = view.inspected;
        for (auto& bridge : view.bridges)
            if (!bridge.builtin && bridge.id == inspected.id && bridge.origin == inspected.origin && !inspected.name.empty())
                bridge.name = inspected.name;
        view.connections.clear();
        const auto capabilities = data.value("capabilities", nlohmann::json::object());
        for (const auto& connection : capabilities.value("connections", nlohmann::json::array()))
            if (connection.is_object() && view.connections.size() < 16)
                view.connections.push_back({Text(connection, "id", 64), Text(connection, "display_name", 64)});
        view.inspectedDiscord = view.inspectedDiscordAccounts = false;
        for (const auto& feature : capabilities.value("features", nlohmann::json::array())) {
            view.inspectedDiscord = view.inspectedDiscord || feature == "discord";
            view.inspectedDiscordAccounts = view.inspectedDiscordAccounts || feature == "discord.accounts";
        }
        view.inspectedDesk = Text(capabilities, "tournaments", 256);
    } else if (view.op == "link_list") {
        view.links.clear(); view.pending.clear();
        for (const auto& link : data.value("links", nlohmann::json::array()))
            if (link.is_object() && view.links.size() < 32)
                view.links.push_back({Text(link, "link_id", 64), Text(link, "connection_id", 64), Text(link, "provider", 64), Text(link, "account_label", 64)});
        for (const auto& claim : data.value("pending", nlohmann::json::array()))
            if (claim.is_object() && view.pending.size() < 32)
                view.pending.push_back({Text(claim, "claim_id", 64), Text(claim, "connection_id", 64), Text(claim, "provider", 64), {}});
    } else if (view.op == "discord_status" || view.op == "discord_remove") {
        const auto account = AccountOf(data, 20);
        view.discordUser = account.user; view.discordName = account.name; view.discordConnectedAt = account.connectedAt;
    } else if (view.op == "desk_read" && data.contains("sets")) {
        view.deskEvent = Text(data, "event", 64);
        view.deskSets.clear();
        for (const auto& set : data.value("sets", nlohmann::json::array())) {
            if (!set.is_object() || view.deskSets.size() >= 160) continue;
            view.deskSets.push_back(DecodeDeskSet(set));
        }
        view.deskBoard = BoardOf(data);
        // On deck: the set the site holds as the stream's next, its players' ready state from its room.
        auto& deck = view.deskBoard.onDeck;
        for (const auto& s : view.deskSets)
            if (s.onDeck) { deck.set = s.id; deck.startsAt = s.releaseAt; break; }
        for (const auto& m : view.deskBoard.messages)
            if (!deck.set.empty() && m.set == deck.set) { deck.ready[0] = m.ready[0]; deck.ready[1] = m.ready[1]; }
    } else if (view.op == "desk_read") {
        // Whether Tournament Mode is the player's: by invitation, and redeemed.
        if (const auto access = data.find("access"); access != data.end() && access->is_object())
            view.deskAccess = {true, access->value("invite_only", false), access->value("allowed", true)};
        view.deskEvents.clear();
        for (const auto& event : data.value("events", nlohmann::json::array()))
            if (event.is_object() && view.deskEvents.size() < 32) {
                netplay::DeskEvent e{Text(event, "id", 64), Text(event, "title", 64), Text(event, "status", 16)};
                e.startsAt = Number(event, "starts_at"); e.signedUp = Number(event, "signed_up"); e.cap = Number(event, "cap");
                if (const auto games = event.find("games_to_win"); games != event.end() && games->is_number_integer()) e.gamesToWin = games->get<int>();
                e.checkIn = Flag(event, "check_in"); e.webhook = Flag(event, "discord");
                e.doubleElimination = Text(event, "format", 16) == "double"; e.official = Flag(event, "official");
                for (const auto& action : event.value("actions", nlohmann::json::array()))
                    if (action.is_string() && e.actions.size() < 12) e.actions.push_back(Utf8Trim(action.get<std::string>(), 32));
                view.deskEvents.push_back(std::move(e));
            }
    } else if (view.op == "hub_read" && data.contains("events")) {
        view.hubEvents = DecodeHubEvents(data);
        // A read by match link: where that match's set stands.
        if (const auto match = Text(data, "match", 64); !match.empty()) {
            view.linkSeat = data.contains("seat") ? DecodeHubSeat(data.at("seat")) : netplay::HubSeat{};
            view.linkSeatMatch = match;
        }
    } else if (view.op == "hub_read") {
        MergeHub(view.hub, DecodeHub(data));
    } else if (view.op == "desk_act") {
        // Only making a tournament answers with an ID.
        view.deskMade = Text(data, "id", 64);
    } else if (view.op == "link_claim") {
        view.claimFingerprint = Text(data, "fingerprint", 32);
    } else if (view.op == "identity_preview_import") {
        view.previewEmberId = Text(data, "ember_id", 64);
        view.previewFingerprint = Text(data, "fingerprint", 32);
        view.previewSame = data.value("same_identity", false);
        view.previewReplaces = data.value("replaces_existing", false);
    } else if (view.op == "identity_export") {
        view.exportPath = Text(data, "path", 1024);
    }
    } catch (const nlohmann::json::exception&) { return; }
    live = std::move(view);
}

std::string BuildTournamentRequest(const netplay::IdentityRequest& r) {
    using netplay::IdentityOp;
    nlohmann::json body = nlohmann::json::object();
    // The fields each op needs, in the helper's names; any one empty refuses it.
    const auto need = [&](std::initializer_list<std::pair<const char*, const std::string*>> fields) {
        for (const auto& field : fields) { if (field.second->empty()) return false; body[field.first] = *field.second; }
        return true;
    };
    bool complete = true;
    switch (r.op) {
    case IdentityOp::Status: body["op"] = "identity_status"; break;
    case IdentityOp::Enable:
        body["op"] = "identity_enable";
        if (!r.passphrase.empty()) body["passphrase"] = r.passphrase;
        break;
    case IdentityOp::Unlock: body["op"] = "identity_unlock"; complete = need({{"passphrase", &r.passphrase}}); break;
    case IdentityOp::Export: body["op"] = "identity_export"; complete = need({{"path", &r.path}, {"passphrase", &r.passphrase}}); break;
    case IdentityOp::PreviewImport:
        body["op"] = "identity_preview_import"; complete = need({{"path", &r.path}, {"passphrase", &r.passphrase}}); break;
    case IdentityOp::Import:
        body["op"] = "identity_import";
        complete = need({{"path", &r.path}, {"passphrase", &r.passphrase}, {"expected_ember_id", &r.emberId}});
        if (!r.localPassphrase.empty()) body["local_passphrase"] = r.localPassphrase;
        if (r.replace) body["replace"] = true;
        break;
    case IdentityOp::Reset:
        body["op"] = "identity_reset";
        if (!r.emberId.empty()) body["confirm_ember_id"] = r.emberId;
        break;
    case IdentityOp::BridgeList: body["op"] = "bridge_list"; break;
    case IdentityOp::BridgeInspect: body["op"] = "bridge_inspect"; complete = need({{"origin", &r.origin}}); break;
    case IdentityOp::BridgeApprove:
        body["op"] = "bridge_approve"; complete = need({{"origin", &r.origin}, {"bridge_id", &r.bridge}}); break;
    case IdentityOp::BridgeForget: body["op"] = "bridge_forget"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::LinkList: body["op"] = "link_list"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::LinkClaim:
        body["op"] = "link_claim";
        complete = need({{"bridge_id", &r.bridge}, {"connection_id", &r.connection}, {"code", &r.code}});
        break;
    case IdentityOp::LinkCancel:
        body["op"] = "link_cancel"; complete = need({{"bridge_id", &r.bridge}, {"claim_id", &r.target}}); break;
    case IdentityOp::LinkRemove:
        body["op"] = "link_remove"; complete = need({{"bridge_id", &r.bridge}, {"link_id", &r.target}}); break;
    case IdentityOp::DiscordStatus: body["op"] = "discord_status"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::DiscordConnect: body["op"] = "discord_connect"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::DiscordRemove: body["op"] = "discord_remove"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::DiscordCancel: body["op"] = "discord_cancel"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::DeskRead:
        body["op"] = "desk_read"; complete = need({{"bridge_id", &r.bridge}});
        if (!r.target.empty()) body["event"] = r.target;
        if (!r.target.empty() && !r.command.empty()) body["set"] = r.command;
        break;
    case IdentityOp::HubRead: {
        if (r.bridge.empty()) { complete = false; break; }
        // Without an event, the command is a match whose seat is asked.
        if (r.target.empty()) { body = BuildHubRead(r.bridge, {}, 0, r.command); break; }
        std::uint64_t since = 0;
        try { since = r.command.empty() ? 0 : std::stoull(r.command); } catch (const std::exception&) { since = 0; }
        body = BuildHubRead(r.bridge, r.target, since);
        break;
    }
    case IdentityOp::DeskOpen: body["op"] = "desk_open"; complete = need({{"bridge_id", &r.bridge}}); break;
    case IdentityOp::DeskRedeem:
        body["op"] = "desk_redeem"; complete = need({{"bridge_id", &r.bridge}, {"code", &r.command}});
        break;
    case IdentityOp::DeskAct: {
        body["op"] = "desk_act"; complete = need({{"bridge_id", &r.bridge}, {"path", &r.target}});
        auto command = nlohmann::json::parse(r.command, nullptr, false);
        if (!command.is_object()) complete = false; else body["command"] = std::move(command);
        break;
    }
    case IdentityOp::DeskStop:
        body["op"] = "desk_stop"; complete = need({{"bridge_id", &r.bridge}, {"event", &r.target}});
        break;
    default: complete = false; break;
    }
    std::string text;
    if (complete) {
        try { text = body.dump(); } catch (const nlohmann::json::exception&) { text.clear(); }
    }
    // The tree holds its own copies of any passphrase.
    for (const char* key : {"passphrase", "local_passphrase"}) {
        const auto it = body.find(key);
        if (it != body.end() && it->is_string()) WipeText(it->get_ref<std::string&>());
    }
    return text;
}
} }
