#!/usr/bin/env python3
"""Check that the player guides name the features the menus show.

A guide names a feature by its exact English label from locales/en.po. FEATURES maps each guide to
the labels it must contain; a label that is renamed or a guide that drops it fails the check, so the
guide is updated with the change. Every Training tab, Settings tab and Settings panel must also be
named in some guide, so a new tab or panel fails until a guide describes it, and every row of the
Training menu read from src/ui/TrainingPage*.cxx must be named in the Training lab guide. A label of
one word must be in bold or a step of a menu path, so it is not found by chance inside another word.

Run: python3 scripts/wiki/labels.py. The CTest GuideLabels runs it with every build, so a change to src/ui or en.po
fails beside the change. test_wiki.py runs it too: it fails a docs pull request and only warns in a local run and the
wiki publish, and the wiki build prints it in its summary. coverage.py, beside it, reports the parts of
the interface read from the source that no guide or picture shows. Both read en.po, the Training rows and whether a
guide names a label through this file.
"""
import re
import sys
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[2]

# Every label under these prefixes must appear in at least one guide.
STRUCTURE = ("training.menu.tab.", "settings.tab.", "settings.group.")

# Guide, then the en.po keys whose labels it must contain.
FEATURES = {
    "docs/guides/TRAINING_LAB.md": [
        "training.combo_check", "training.menu.basic.shortcuts", "training.menu.disp.meter", "training.menu.disp.live",
        "training.position.save", "training.position.reset", "training.menu.basic.corner_dummy", "training.menu.basic.corner_you",
        "training.data.oil_full", "training.data.ultra_music", "training.menu.dummy.controls",
        "training.reply.blocks", "training.menu.rec.start", "training.menu.rec.countdown", "training.menu.rev.with",
        "training.menu.rev.slots", "training.meter.frames_shown", "training.meter.position", "training.meter.history",
        "training.meter.after_pause", "training.meter.scroll", "training.meter.hud_recovery", "training.meter.classic",
        "training.meter.hud_inputs", "training.meter.hud_size", "training.meter.classic_p2", "training.frame_data",
        "training.input_history", "training.clear_history",
        "training.hitboxes", "training.hitboxes.hurt", "training.hitboxes.throw", "training.hitboxes.skeleton",
        "training.data", "training.data.fighters", "training.data.opacity", "training.data.move", "training.data.position",
        "training.data.state", "training.data.gauges", "training.data.juggle", "training.data.charge",
        "training.combo_check.record", "training.combo_check.fighters", "training.combo_check.all", "training.combo_check.stance",
        "training.combo_check.speed", "training.combo_check.start", "training.combo_check.stop",
        "training.remote", "training.remote.qr", "training.remote.address", "training.remote.pin", "training.remote.newpin",
        "training.remote.hud",
    ],
    "docs/guides/USER_NETPLAY.md": [
        "music.source", "music.source.game", "music.source.system", "music.settings", "music.library", "music.mix",
        "settings.match_hud_layout", "settings.name_offset", "settings.match_hud_size", "settings.match_hud_position",
        "settings.edge_spacing", "settings.match_frame_meter", "settings.class_emblems", "settings.watched_picture",
        "player.borderless", "player.actual_size", "player.background_play", "settings.menu_artwork", "settings.tv_mode",
        "player.vulkan", "vulkan.hud", "vulkan.tear_free", "vulkan.frames_queued", "settings.panel_key",
    ],
    "docs/guides/INPUT_LAG.md": [
        "settings.auto_delay_style", "settings.auto_delay_style.balanced", "settings.auto_delay_style.responsive",
        "settings.auto_delay_style.smooth", "room.opponent_delay", "room.delay_policy", "room.delay_policy.shared",
        "room.delay_policy.own", "player.faster_display",
    ],
    "docs/guides/CONTROLLER_MENUS.md": [
        "player.controllers", "controllers.choice_setup", "pad_setup.title", "pad_setup.back_step", "button_layout.title",
        "button_layout.test", "button_layout.edit_button", "button_layout.menu_confirm", "button_layout.menu_back",
        "button_layout.training_reset", "button_layout.training_save", "button_layout.training_controls",
        "button_layout.layout", "button_layout.ready_made", "button_layout.preset.triggers", "button_layout.preset.focus_throw",
        "button_layout.save_profile", "button_layout.remove",
    ],
    "docs/guides/CUSTOM_ROOMS.md": [
        "settings.chat_filter", "settings.chat_results", "settings.fight_chat", "settings.fight_chat_key",
        "settings.room_column", "settings.room_preset",
    ],
    "docs/guides/PUBLIC_ROOMS.md": [
        "screen.public_rooms", "public.setup", "public.quick", "public.create_room", "public.paste_link", "public.filters",
        "public.filter_area", "public.filter_type", "public.filter_seats", "public.filter_wired", "public.ranked_needs_discord",
        "screen.rankings", "rankings.board_title", "rankings.placing", "rankings.points", "rankings.stop", "rankings.take_part",
        "friends.code", "friends.appear_offline", "friends.turn_off",
    ],
}

# The Training menu's rows, read from its pages' source: a row built as Kind("id", "page", "label key", ...),
# Flag("id", "label key", ...) or ReaderLink("id", "label key", "detail key", "screen"). Open and ReaderLink name the
# screen they open after the detail key; a Field opens one through `name.opens = "screen"`.
_ROW = re.compile(r'(?:\bauto (\w+) = )?\b\w+\("[\w.-]+", (?:"([\w-]+)", )?"(\w+\.[\w.]+)"(?:, "[\w.]+", "([\w-]+)")?')
TRAINING_GUIDE = "docs/guides/TRAINING_LAB.md"

_ENTRY = re.compile(r'^msgid "([^"]+)"\nmsgstr ((?:"(?:[^"\\]|\\.)*"\n?)+)', re.M)
_PIECE = re.compile(r'"((?:[^"\\]|\\.)*)"')


class TrainingRow(NamedTuple):
    """One row of the Training menu: its label key, its page ("" for Flag and ReaderLink) and the screen it opens."""
    key: str
    page: str
    opens: str


def labels(root=ROOT):
    """The English labels of locales/en.po by key. A long msgstr is split over lines: msgstr "" then one piece a line."""
    text = (root / "locales/en.po").read_text(encoding="utf-8")
    return {m.group(1): "".join(_PIECE.findall(m.group(2))).replace('\\"', '"') for m in _ENTRY.finditer(text)}


def training_rows(root=ROOT):
    """The rows of the Training menu, from src/ui/TrainingPage*.cxx."""
    rows = []
    for page in sorted((root / "src/ui").glob("TrainingPage*.cxx")):
        text = page.read_text(encoding="utf-8")
        for m in _ROW.finditer(text):
            name, tab, key, opens = m.groups()
            if name and not opens and (target := re.search(rf'\b{name}\.opens = "([\w-]+)"', text)):
                opens = target.group(1)
            rows.append(TrainingRow(key, tab or "", opens or ""))
    return rows


def named(label, text):
    """Whether text names a label. A label of one word (Music, Start) must be in bold or a step of a menu path
    (Settings > Audio > Sounds), so it is not found inside another word or sentence. Lines are wrapped anywhere, so
    spaces and line breaks count as one space."""
    label, text = " ".join(label.split()), " ".join(text.split())
    if len(label.split()) > 1:
        return label in text
    word = re.escape(label)
    return f"**{label}**" in text or re.search(rf"> {word}\b|\b{word} >", text) is not None


def missing(root=ROOT):
    """One line for each label a guide should name and does not, or a mapped key en.po no longer has."""
    found = labels(root)
    # Lines are wrapped anywhere in a guide, so spaces and line breaks count as one space.
    found = {key: " ".join(label.split()) for key, label in found.items()}
    guides = {path.relative_to(root).as_posix(): " ".join(path.read_text(encoding="utf-8").split()) for path in (root / "docs/guides").glob("*.md")}
    everything = "\n".join(guides.values())
    problems = []
    for key, label in sorted(found.items()):
        if key.startswith(STRUCTURE) and not named(label, everything):
            problems.append(f"no guide names {key} ({label!r})")
    rows = {guide: keys[:] for guide, keys in FEATURES.items()}
    rows.setdefault(TRAINING_GUIDE, [])
    rows[TRAINING_GUIDE] += [key for key in dict.fromkeys(row.key for row in training_rows(root))
                             if key in found and key not in rows[TRAINING_GUIDE]]
    for guide, keys in rows.items():
        if guide not in guides:
            problems.append(f"{guide} is missing")
            continue
        for key in keys:
            if key not in found:
                problems.append(f"{guide}: {key} is not in locales/en.po; update the guide and this map")
            elif not named(found[key], guides[guide]):
                problems.append(f"{guide}: does not name {key} ({found[key]!r})")
    return problems


if __name__ == "__main__":
    lines = missing()
    for line in lines:
        print(line)
    print("guide labels passed" if not lines else f"{len(lines)} guide label problems")
    sys.exit(1 if lines else 0)
