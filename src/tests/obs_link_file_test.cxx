// The Stream Host's OBS link file: the overlay link of the table the site says
// the asker streams, and a file written only when that link changes.
#include "../platform/ObsLinkFile.hxx"
#include "test_support.hxx"
#include <nlohmann/json.hpp>
#include <filesystem>
#include <fstream>
#include <sstream>
#include <cstdint>
#include <ctime>
#include <windows.h>

namespace fs = std::filesystem;
using namespace sf4e;
using platform::obs_link::Kept;

namespace {
const std::string One = "https://brackets.example/overlay/larps/scoreboard?stream=1";
const std::string Two = "https://brackets.example/overlay/larps/scoreboard?stream=2";

netplay::Hub Sample(const std::string& role, int myStream) {
    netplay::Hub hub; hub.event = "larps"; hub.role = role; hub.myStream = myStream;
    netplay::HubStream first; first.n = 0; first.table = 1; first.overlayUrl = One; first.streamerDiscord = "11";
    netplay::HubStream second; second.n = 1; second.table = 2; second.overlayUrl = Two; second.streamerDiscord = "22";
    hub.streams = {first, second};
    return hub;
}

void Tables() {
    using platform::obs_link::For;
    // The table is the site's my_stream, as Hub::Mine reads it.
    const auto own = For(Sample("streamer", 1));
    CHECK(own && own->overlay == Two && own->table == 2 && own->event == "larps");
    const auto organizer = For(Sample("organizer", 0));
    CHECK(organizer && organizer->overlay == One && organizer->table == 1);
    CHECK(!For(Sample("player", -1)) && !For(Sample("organizer", -1)));
    auto bare = Sample("streamer", 1); bare.streams[1].overlayUrl.clear();
    CHECK(!For(bare));
    CHECK(!For(Sample("streamer", 3)));
    CHECK(!For(netplay::Hub{}));
}

struct Folder {
    fs::path root;
    Folder() {
        wchar_t temp[MAX_PATH], unique[MAX_PATH];
        CHECK(GetTempPathW(MAX_PATH, temp));
        CHECK(GetTempFileNameW(temp, L"s4o", 0, unique));
        CHECK(DeleteFileW(unique));
        root = unique;
    }
    ~Folder() { std::error_code ignored; fs::remove_all(root, ignored); }
};

std::string Read(const fs::path& path) {
    std::ifstream in(path, std::ios::binary); std::ostringstream text; text << in.rdbuf(); return text.str();
}

// The link part of the file, without `at`.
bool Holds(const fs::path& path, const platform::obs_link::Link& link) {
    const auto json = nlohmann::json::parse(Read(path));
    return json["event"] == link.event && json["overlay"] == link.overlay && json["table"] == link.table;
}

void Files() {
    Folder folder;
    // The panel's folder may not exist yet: the file makes it.
    const auto dir = folder.root / "stream-host";
    const auto path = dir / "obs-link.json";
    const platform::obs_link::Link one{"larps", One, 1}, two{"larps", Two, 2};
    platform::obs_link::File file(dir);
    const auto start = static_cast<std::int64_t>(std::time(nullptr));
    CHECK(file.Keep(one, 0) == Kept::Written && Holds(path, one));
    // `at` says when Ember wrote it.
    const auto at = nlohmann::json::parse(Read(path))["at"].get<std::int64_t>();
    CHECK(at >= start && at <= static_cast<std::int64_t>(std::time(nullptr)));
    CHECK(file.Keep(one, 0) == Kept::Unchanged);
    CHECK(file.Keep(two, 0) == Kept::Written && Holds(path, two));
    CHECK(platform::obs_link::Text(two, 5) == "{\n  \"at\": 5,\n  \"event\": \"larps\",\n  \"overlay\": \"" + Two + "\",\n  \"table\": 2\n}\n");
    // A new run writes the same link once, so `at` says a running Ember named it.
    platform::obs_link::File again(dir);
    CHECK(again.Keep(two, 0) == Kept::Written && again.Keep(two, 0) == Kept::Unchanged && Holds(path, two));
    // No temporary is left beside it.
    int files = 0;
    for (const auto& entry : fs::directory_iterator(dir)) { (void)entry; ++files; }
    CHECK(files == 1);

    // A failed link says why once, waits, and is tried again: once the folder
    // can be made, it is written. Failed retries stay Waiting.
    const auto taken = folder.root / "taken";
    { std::ofstream blocker(taken); blocker << "x"; }
    platform::obs_link::File blocked(taken);
    const auto retry = platform::obs_link::File::RetryMs;
    CHECK(blocked.Keep(one, 1000) == Kept::Failed);
    CHECK(blocked.LastError().rfind("folder: Windows error ", 0) == 0);
    CHECK(blocked.Keep(one, 1000 + retry - 1) == Kept::Waiting);
    CHECK(blocked.Keep(two, 1000) == Kept::Failed);
    CHECK(blocked.Keep(two, 1000 + retry) == Kept::Waiting && !blocked.LastError().empty());
    CHECK(fs::remove(taken));
    CHECK(blocked.Keep(two, 1000 + retry + 1) == Kept::Waiting);
    CHECK(blocked.Keep(two, 1000 + 2 * retry) == Kept::Written && Holds(taken / "obs-link.json", two));
    CHECK(blocked.LastError().empty() && blocked.Keep(two, 1000 + 2 * retry) == Kept::Unchanged);
    CHECK(platform::obs_link::File(fs::path()).Keep(one, 0) == Kept::Unchanged);
}
}

int main() {
    Tables();
    Files();
    return 0;
}
