#include "ObsLinkFile.hxx"
#include "DurableFile.hxx"
#include "../common/BoundedRead.hxx"
#include "../common/DataFolder.hxx"
#include <nlohmann/json.hpp>
#include <windows.h>
#include <shlobj.h>

namespace sf4e { namespace platform { namespace obs_link {

std::optional<Link> For(const netplay::Hub& hub, const std::string& discordUser) {
    int n = hub.myStream;
    if (n < 0 && !discordUser.empty())
        for (const auto& s : hub.streams) if (s.streamerDiscord == discordUser) { n = s.n; break; }
    if (n < 0 && hub.role == "organizer") n = 0;
    const auto* stream = n >= 0 ? hub.Stream(n) : nullptr;
    if (!stream || stream->overlayUrl.empty() || hub.event.empty()) return std::nullopt;
    return Link{hub.event, stream->overlayUrl, stream->n + 1};
}

std::string Text(const Link& link) {
    return nlohmann::json{{"event", link.event}, {"overlay", link.overlay}, {"table", link.table}}.dump(2) + "\n";
}

Kept File::Keep(const Link& link) {
    const auto text = Text(link);
    if (text == held_ || text == failed_ || path_.empty()) return Kept::Unchanged;
    // The first look reads the file, so a start with the same link writes nothing.
    if (held_.empty()) {
        const auto read = durable::ReadBounded(path_, 64 * 1024);
        if (read.status == durable::ReadStatus::Read) held_.assign(read.bytes.begin(), read.bytes.end());
        if (text == held_) return Kept::Unchanged;
    }
    std::error_code error;
    std::filesystem::create_directories(path_.parent_path(), error);
    if (error || !durable::PublishReplace(path_, durable::PartialPath(path_), text.data(), text.size())) {
        failed_ = text;
        return Kept::Failed;
    }
    held_ = text; failed_.clear();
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
