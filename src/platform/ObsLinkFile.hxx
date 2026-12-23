#pragma once
#include "../netplay/TournamentHub.hxx"
#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>

// The overlay link for the stream PC's OBS: what the hub's Copy OBS link
// copies, for the stream table this player runs. Ember keeps it in
// %APPDATA%\sf4e\stream-host\obs-link.json, beside the Stream Host panel, whose
// Set up OBS row reads it (scripts/stream-host/EmberStreamHostObs.ps1).
namespace sf4e { namespace platform { namespace obs_link {

// `table` 1..4, as the hub shows it.
struct Link {
    std::string event, overlay;
    int table = 0;
    bool operator==(const Link& o) const { return table == o.table && event == o.event && overlay == o.overlay; }
    bool operator!=(const Link& o) const { return !(*this == o); }
};

// The link of the stream table the site says the asker of `hub` runs
// (Hub::Mine). None when they run none or that table has no overlay link.
std::optional<Link> For(const netplay::Hub& hub);

// The file's text: {"event", "overlay", "table"}.
std::string Text(const Link& link);

// Unchanged: the file holds it (or there is no path). Waiting: this link
// failed less than RetryMs ago and is tried again after that.
enum class Kept { Unchanged, Written, Failed, Waiting };

// Keeps one file in step with the link. It writes only when the link differs
// from what the file holds, and tries a link that failed again every RetryMs.
class File {
public:
    static constexpr std::uint64_t RetryMs = 10000;
    explicit File(std::filesystem::path path) : path_(std::move(path)) {}
    // `nowMs`: a millisecond tick (GetTickCount64).
    Kept Keep(const Link& link, std::uint64_t nowMs);
private:
    std::filesystem::path path_;
    std::optional<Link> held_, failed_;
    std::uint64_t failedAt_ = 0;
    bool looked_ = false;
};

// %APPDATA%\<data folder>\stream-host\obs-link.json; empty when Windows names no folder.
std::filesystem::path DefaultPath();

} } }
