#pragma once
#include "../netplay/TournamentHub.hxx"
#include <filesystem>
#include <optional>
#include <string>

// The overlay link for the stream PC's OBS: what the hub's Copy OBS link
// copies, for the stream table this player runs. Ember keeps it in
// %APPDATA%\sf4e\stream-host\obs-link.json, beside the Stream Host panel, whose
// Set up OBS row reads it (scripts/stream-host/EmberStreamHostObs.ps1).
namespace sf4e { namespace platform { namespace obs_link {

// `table` 1..4, as the hub shows it.
struct Link { std::string event, overlay; int table = 0; };

// The link of the table the asker of `hub` streams: their own table, the one
// naming their Discord account `discordUser` as its streamer, else table 1 for
// an organizer. None when they stream none or that table has no overlay link.
std::optional<Link> For(const netplay::Hub& hub, const std::string& discordUser);

// The file's text: {"event", "overlay", "table"}.
std::string Text(const Link& link);

// Unchanged: the file holds it, or this text failed before (or there is no path).
enum class Kept { Unchanged, Written, Failed };

// Keeps one file in step with the link. It writes only when the text differs
// from what the file holds, and tries a text that failed only once.
class File {
public:
    explicit File(std::filesystem::path path) : path_(std::move(path)) {}
    Kept Keep(const Link& link);
private:
    std::filesystem::path path_;
    std::string held_, failed_;
};

// %APPDATA%\<data folder>\stream-host\obs-link.json; empty when Windows names no folder.
std::filesystem::path DefaultPath();

} } }
