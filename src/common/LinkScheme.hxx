#pragma once

// The scheme of the links a browser hands Ember (JoinLink.hxx,
// TournamentLink.hxx, ReplayLink.hxx): ember:. A tournament test build (CMake
// SF4E_TOURNAMENT_TEST) registers and answers its own, ember-test:, which the
// test's site and bot write, so it never takes ember: from an Ember installed
// beside it. The readers know only ember:, so a link in the build's own
// scheme is read as the ember: link it stands for (AsEmberLink).
//
// Pure component: no Windows, game or helper dependencies, unit tested.

#include <cstddef>
#include <string>

// This build's scheme. The define is on the files that read it (CMakeLists.txt),
// as for SF4E_DATA_FOLDER.
#ifdef SF4E_TOURNAMENT_TEST
#define SF4E_LINK_SCHEME (::sf4e::link_scheme::Of(true))
#else
#define SF4E_LINK_SCHEME (::sf4e::link_scheme::Of(false))
#endif

namespace sf4e {
namespace link_scheme {

inline const char* Of(bool tournamentTest) { return tournamentTest ? "ember-test" : "ember"; }

// The per-user registry key Windows looks `scheme` up under.
inline std::wstring ClassKey(const char* scheme) {
	std::wstring key = L"Software\\Classes\\";
	for (const char* symbol = scheme; *symbol; ++symbol) key.push_back(static_cast<wchar_t>(*symbol));
	return key;
}

// The name of a named Windows object a build shares between its processes
// (the launcher's lock, a link mailbox, the game window record) for
// `scheme`'s build: `name` itself for ember:, the names older versions open,
// else `name` and ".<scheme>", so a test build and an Ember installed beside
// it never hand each other a link.
inline std::wstring ObjectName(const wchar_t* name, const char* scheme) {
	std::wstring out(name);
	if (std::string(scheme) == Of(false)) return out;
	out.push_back(L'.');
	for (const char* symbol = scheme; *symbol; ++symbol) out.push_back(static_cast<wchar_t>(*symbol));
	return out;
}

// `link` with `scheme` before its colon, in any case, written as an ember:
// link; any other text as it is, an ember: link included.
inline std::string AsEmberLink(const std::string& link, const char* scheme) {
	const std::string own(scheme);
	if (link.size() <= own.size() || link[own.size()] != ':') return link;
	for (std::size_t i = 0; i < own.size(); ++i) {
		char symbol = link[i];
		if (symbol >= 'A' && symbol <= 'Z') symbol = static_cast<char>(symbol - 'A' + 'a');
		if (symbol != own[i]) return link;
	}
	return "ember" + link.substr(own.size());
}

// A page's own link as a test service writes it for `scheme`
// (https://embernetplay.link/m?scheme=ember-test#...), without that query:
// the page link the readers know. Any other text as it is. A normal service
// writes no query, so a normal build changes nothing.
inline std::string AsEmberPage(const std::string& link, const char* scheme) {
	const std::string own(scheme);
	if (own == Of(false)) return link;
	const std::string query = "?scheme=" + own;
	const std::size_t hash = link.find('#');
	if (hash == std::string::npos || hash < query.size() || link.compare(hash - query.size(), query.size(), query) != 0) return link;
	return link.substr(0, hash - query.size()) + link.substr(hash);
}

} }
