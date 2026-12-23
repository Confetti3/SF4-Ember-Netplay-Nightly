#include "ObsLinkFile.hxx"
#include "DurableFile.hxx"
#include <nlohmann/json.hpp>
#include <ctime>

namespace sf4e { namespace platform { namespace obs_link {

std::optional<Link> For(const netplay::Hub& hub) {
    const auto* stream = hub.Mine();
    if (!stream || stream->overlayUrl.empty() || hub.event.empty()) return std::nullopt;
    return Link{hub.event, stream->overlayUrl, stream->table};
}

std::string Text(const Link& link, std::int64_t at) {
    return nlohmann::json{{"event", link.event}, {"overlay", link.overlay}, {"table", link.table}, {"at", at}}.dump(2) + "\n";
}

static std::string StepName(durable::WriteStep step) {
    switch (step) {
    case durable::WriteStep::Create: return "create";
    case durable::WriteStep::Write: return "write";
    case durable::WriteStep::Move: return "move";
    default: return "done";
    }
}

Kept File::Keep(const Link& link, std::uint64_t nowMs) {
    if (path_.empty() || held_ == link) return Kept::Unchanged;
    const bool retry = failed_ == link;
    if (retry && nowMs - failedAt_ < RetryMs) return Kept::Waiting;
    const auto text = Text(link, static_cast<std::int64_t>(std::time(nullptr)));
    std::error_code folder;
    std::filesystem::create_directories(path_.parent_path(), folder);
    durable::WriteResult written;
    if (!folder) written = durable::PublishReplace(path_, durable::PartialPath(path_), text.data(), text.size());
    if (folder || !written) {
        error_ = folder ? "folder: Windows error " + std::to_string(folder.value())
                        : StepName(written.failed) + ": Windows error " + std::to_string(written.error);
        failed_ = link; failedAt_ = nowMs;
        return retry ? Kept::Waiting : Kept::Failed;
    }
    held_ = link; failed_.reset(); error_.clear();
    return Kept::Written;
}

} } }
