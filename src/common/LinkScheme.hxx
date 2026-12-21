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

// The web host of Ember's link pages.
inline const char* PageOrigin() { return "https://embernetplay.link/"; }

// The tournament test's own host, where its site, bot and bridge write their
// page links: only in a test build, which names it for every file
// (SF4E_TEST_PAGE_ORIGIN, cmake/sf4e_helper.cmake), so these inline readers
// are the same in all of a build's files. Without it, null: a normal build
// knows no test host.
#ifdef SF4E_TEST_PAGE_ORIGIN
inline const char* TestPageOrigin() { return SF4E_TEST_PAGE_ORIGIN; }
#else
inline const char* TestPageOrigin() { return nullptr; }
#endif

// Where the path starts in `link` on `host` ("example.com/"): after
// https:// or http:// and www., in any case; npos on any other host.
inline std::size_t AfterHost(const std::string& link, const std::string& host) {
	const auto at = [&link](std::size_t from, const std::string& text) {
		if (link.size() < from + text.size()) return false;
		for (std::size_t i = 0; i < text.size(); ++i) {
			char symbol = link[from + i];
			if (symbol >= 'A' && symbol <= 'Z') symbol = static_cast<char>(symbol - 'A' + 'a');
			if (symbol != text[i]) return false;
		}
		return true;
	};
	std::size_t from = at(0, "https://") ? 8 : at(0, "http://") ? 7 : 0;
	if (at(from, "www.")) from += 4;
	return at(from, host) ? from + host.size() : std::string::npos;
}

// A page's own link as a test service writes it for `scheme`
// (<test host>/m?scheme=ember-test#...), on embernetplay.link and without
// that query: the page link the readers know. A '#' a chat app escaped as %23
// on the test host is restored, as pasted_link::Tidied does on
// embernetplay.link. Any other text as it is. The ember: scheme changes
// nothing, and a build without a test host reads none.
inline std::string AsEmberPage(const std::string& link, const char* scheme) {
	const std::string own(scheme);
	if (own == Of(false)) return link;
	std::string page = link;
	const std::string origin(TestPageOrigin() ? TestPageOrigin() : "");
	const std::size_t path = origin.empty() ? std::string::npos : AfterHost(link, origin.substr(origin.find("//") + 2));
	if (path != std::string::npos) {
		page = PageOrigin() + link.substr(path);
		const std::size_t escaped = page.find("%23");
		if (page.find('#') == std::string::npos && escaped != std::string::npos) page.replace(escaped, 3, "#");
	}
	const std::string query = "?scheme=" + own;
	const std::size_t hash = page.find('#');
	if (hash == std::string::npos || hash < query.size() || page.compare(hash - query.size(), query.size(), query) != 0) return page;
	return page.substr(0, hash - query.size()) + page.substr(hash);
}

// A page link Ember hands out (https://embernetplay.link/r#...) as `scheme`'s
// build shares it: a test build's on its own host, naming its scheme for the
// page to open (<test host>/r?scheme=ember-test#...). Any other text, and
// every link of a build without a test host, as it is.
inline std::string AsSchemePage(const std::string& link, const char* scheme) {
	const std::string own(scheme), origin(PageOrigin());
	if (own == Of(false) || !TestPageOrigin() || link.compare(0, origin.size(), origin) != 0) return link;
	const std::size_t hash = link.find('#');
	if (hash == std::string::npos) return link;
	return TestPageOrigin() + link.substr(origin.size(), hash - origin.size()) + "?scheme=" + own + link.substr(hash);
}

} }
