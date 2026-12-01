#pragma once

// The name of Ember's folder under %APPDATA% and %LOCALAPPDATA%: settings,
// logs and replays. A tournament test build (CMake SF4E_TOURNAMENT_TEST) has
// its own, so it never reads or changes an Ember installed beside it.
#ifdef SF4E_TOURNAMENT_TEST
#define SF4E_DATA_FOLDER L"sf4e-tournament-test"
#else
#define SF4E_DATA_FOLDER L"sf4e"
#endif
