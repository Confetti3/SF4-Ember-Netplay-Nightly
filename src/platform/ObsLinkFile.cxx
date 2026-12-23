#include "ObsLinkFile.hxx"
#include "DurableFile.hxx"
#include "../common/BoundedRead.hxx"
#include "../common/DataFolder.hxx"
#include <nlohmann/json.hpp>
#include <windows.h>
#include <shlobj.h>

namespace sf4e { namespace platform { namespace obs_link {

std::optional<Link> For(const netplay::Hub& hub) {
    const auto* stream = hub.Mine();
    if (!stream || stream->overlayUrl.empty() || hub.event.empty()) return std::nullopt;
    return Link{hub.event, stream->overlayUrl, stream->table};
}

std::string Text(const Link& link) {
    return nlohmann::json{{"event", link.event}, {"overlay", link.overlay}, {"table", link.table}}.dump(2) + "\n";
}

Kept File::Keep(const Link& link, std::uint64_t nowMs) {
    if (path_.empty() || held_ == link) return Kept::Unchanged;
    if (failed_ == link && nowMs - failedAt_ < RetryMs) return Kept::Waiting;
    const auto text = Text(link);
    // The first look reads the file, so a start with the same link writes nothing.
    if (!looked_) {
        looked_ = true;
        const auto read = durable::ReadBounded(path_, 64 * 1024);
        if (read.status == durable::ReadStatus::Read && std::string(read.bytes.begin(), read.bytes.end()) == text) {
            held_ = link;
            return Kept::Unchanged;
        }
    }
    std::error_code error;
    std::filesystem::create_directories(path_.parent_path(), error);
    if (error || !durable::PublishReplace(path_, durable::PartialPath(path_), text.data(), text.size())) {
        failed_ = link; failedAt_ = nowMs;
        return Kept::Failed;
    }
    held_ = link; failed_.reset();
    return Kept::Written;
}

std::filesystem::path DefaultPath() {
    PWSTR appData = nullptr;
    if (SHGetKnownFolderPath(FOLDERID_RoamingAppData, 0, nullptr, &appData) != S_OK) return {};
    std::filesystem::path path = std::filesystem::path(appData) / SF4E_DATA_FOLDER / L"stream-host" / L"obs-link.json";
    CoTaskMemFree(appData);
    return path;
}

} } }
