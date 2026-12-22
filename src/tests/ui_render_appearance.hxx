#pragma once
// The picture waits of ui_render_test.cxx's appearance and menu shots: the color previews, the costume grid's and
// color gallery's cards, and a screen whose pictures load after its first frames (the profile's portrait, the stage previews).
#include "../common/FighterCatalog.hxx"
#include "../ui/AppearanceGrid.hxx"
#include "../ui/SelectionArt.hxx"

#include <chrono>
#include <stdexcept>
#include <string>
#include <thread>

// Every card of the costume grid (`costumes`: each costume in its gallery colour) or the color gallery (`colors`:
// each color of the worn costume) has its picture, at either size. Asking also queues what is missing.
inline bool AppearanceCardsLoaded(sf4e::ui::SelectionArt& art, const sf4e::selection::Pick& pick,
                                  const sf4e::selection::Availability& availability, bool costumes, bool colors) {
    using namespace sf4e;
    bool loaded = true;
    const auto ready = [&](int costume, int color) {
        for (bool large : {false, true}) {
            const auto img = art.Character(pick.fighter, costume, color, large);
            loaded = loaded && (img.missing || img.texture != 0);
        }
    };
    if (costumes)
        for (int costume : selection::AllowedCostumes(pick.fighter, availability))
            ready(costume, ui::GalleryColor(selection::AllowedColors(pick.fighter, costume, availability), pick.color));
    if (colors)
        for (int color : selection::AllowedColors(pick.fighter, pick.costume, availability)) ready(pick.costume, color);
    return loaded;
}

// Waits, at most ten seconds, until the worn costume's color previews and the costume grid's or color gallery's
// cards have their pictures. A missing preview is an error.
inline void WaitForAppearance(sf4e::ui::SelectionArt& art, const sf4e::selection::Pick& pick,
                              const sf4e::selection::Availability& availability, bool costumes, bool colors,
                              const std::string& shot) {
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    bool loaded = false;
    do {
        art.Pump();
        loaded = true;
        for (int color : sf4e::selection::AllowedColors(pick.fighter, pick.costume, availability)) {
            const auto img = art.Appearance(pick.fighter, pick.costume, color);
            if (img.missing) throw std::runtime_error("Appearance preview asset is missing: " + shot + " " + std::to_string(color));
            loaded = loaded && img.texture != 0;
        }
        loaded = AppearanceCardsLoaded(art, pick, availability, costumes, colors) && loaded;
        if (!loaded) std::this_thread::sleep_for(std::chrono::milliseconds(5));
    } while (!loaded && std::chrono::steady_clock::now() < deadline);
    if (!loaded) throw std::runtime_error("Appearance preview loading timed out: " + shot);
}

// Draws frames until no picture asked for is still loading, for at most ten seconds, so `shot` shows them all.
template <class Draw>
void DrawUntilArtLoaded(sf4e::ui::SelectionArt* art, const Draw& draw, const std::string& shot) {
    if (!art) return;
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    do {
        draw();
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    } while (art->Loading() && std::chrono::steady_clock::now() < deadline);
    if (art->Loading()) throw std::runtime_error("Pictures still loading after ten seconds: " + shot);
}
