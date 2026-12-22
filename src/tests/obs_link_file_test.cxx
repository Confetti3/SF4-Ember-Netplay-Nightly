// The Stream Host's OBS link file: which table's overlay link the asker
// streams, and a file written only when that link changes.
#include "../platform/ObsLinkFile.hxx"
#include "test_support.hxx"
#include <nlohmann/json.hpp>
#include <filesystem>
#include <fstream>
#include <sstream>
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
    const auto own = For(Sample("streamer", 1), "");
    CHECK(own && own->overlay == Two && own->table == 2 && own->event == "larps");
    // The streamer named by Discord account, when the hub gives no own table.
    const auto named = For(Sample("player", -1), "22");
    CHECK(named && named->table == 2);
    const auto organizer = For(Sample("organizer", -1), "");
    CHECK(organizer && organizer->overlay == One && organizer->table == 1);
    CHECK(!For(Sample("player", -1), "33") && !For(Sample("viewer", -1), ""));
    auto bare = Sample("streamer", 1); bare.streams[1].overlayUrl.clear();
    CHECK(!For(bare, ""));
    auto missing = Sample("streamer", 3);
    CHECK(!For(missing, ""));
    CHECK(!For(netplay::Hub{}, ""));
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

void Files() {
    Folder folder;
    // The panel's folder may not exist yet: the file makes it.
    const auto path = folder.root / "stream-host" / "obs-link.json";
    const platform::obs_link::Link one{"larps", One, 1}, two{"larps", Two, 2};
    platform::obs_link::File file(path);
    CHECK(file.Keep(one) == Kept::Written);
    const auto json = nlohmann::json::parse(Read(path));
    CHECK(json["overlay"] == One && json["table"] == 1 && json["event"] == "larps");
    CHECK(file.Keep(one) == Kept::Unchanged);
    CHECK(file.Keep(two) == Kept::Written && Read(path) == platform::obs_link::Text(two));
    // A new run finds the same link there and writes nothing.
    const auto before = fs::last_write_time(path);
    platform::obs_link::File again(path);
    CHECK(again.Keep(two) == Kept::Unchanged && fs::last_write_time(path) == before);
    CHECK(again.Keep(one) == Kept::Written);
    // No temporary is left beside it.
    int files = 0;
    for (const auto& entry : fs::directory_iterator(path.parent_path())) { (void)entry; ++files; }
    CHECK(files == 1);

    // A folder that cannot be made fails once, then waits for another link.
    { std::ofstream blocker(folder.root / "taken"); blocker << "x"; }
    platform::obs_link::File blocked(folder.root / "taken" / "obs-link.json");
    CHECK(blocked.Keep(one) == Kept::Failed && blocked.Keep(one) == Kept::Unchanged && blocked.Keep(two) == Kept::Failed);
    CHECK(platform::obs_link::File(fs::path()).Keep(one) == Kept::Unchanged);
}
}

int main() {
    Tables();
    Files();
    return 0;
}
