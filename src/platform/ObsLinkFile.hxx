#pragma once
#include "../netplay/TournamentHub.hxx"
#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>

// The overlay link for the stream PC's OBS: what the hub's Copy OBS link
// copies, for the stream table this player runs. Ember keeps it in
// obs-link.json in the Stream Host panel's folder
// (SettingsStore::StreamHostFolder), whose Set up OBS row reads it
// (scripts/stream-host/EmberStreamHostObs.ps1).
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

// The file's text: {"event", "overlay", "table", "at"}, `at` when Ember wrote
// it in Unix seconds, so the panel can show how old a link is.
std::string Text(const Link& link, std::int64_t at);

// Unchanged: this run wrote it already (or there is no folder). Failed: the
// first failure of this link, LastError says why. Waiting: it failed before
// and is tried again every RetryMs.
enum class Kept { Unchanged, Written, Failed, Waiting };

// Keeps obs-link.json in `folder` in step with the link. Each run writes it
// once, so `at` says when a running Ember last named it, then again only when
// the link changes.
class File {
public:
    static constexpr std::uint64_t RetryMs = 10000;
    explicit File(const std::filesystem::path& folder) : path_(folder.empty() ? folder : folder / L"obs-link.json") {}
    // `nowMs`: a millisecond tick (GetTickCount64).
    Kept Keep(const Link& link, std::uint64_t nowMs);
    // Why the last write failed: the step and the Windows error.
    const std::string& LastError() const { return error_; }
private:
    std::filesystem::path path_;
    std::optional<Link> held_, failed_;
    std::uint64_t failedAt_ = 0;
    std::string error_;
};

} } }
