#!/usr/bin/env python3
"""Say which parts of the interface the guides leave out: python3 scripts/wiki/coverage.py

The parts are read from the source, so a new screen shows up here the day it is added: the rows of Home and Online
play, every Settings tab and the panels on its rail, and every Training tab and the pages under it. Each is checked
for its English label (locales/en.po) in a guide, and for a picture of it: a manifest row whose render scene is the
part's own (UiRenderTest names a scene after its screen, "tab-interface-match-hud", "training-hitboxes").

It also lists the guides with no picture, the pictures guides use that no manifest row makes (nothing refreshes
them), the pictures the manifest makes that no guide shows, and the pictures older than the interface they show
(stale.py).

It reports and does not block, so a missing guide section never stops the wiki. One thing fails it: a guide that
shows a picture which is not there (exit 1). With --src the guides come from another checkout (build.py
--nightly-repo), the parts from this one.
"""
import argparse
import os
import re
import sys
from pathlib import Path
from typing import NamedTuple

import build
import stale

ROOT = build.ROOT
UI = Path("src/ui")
IMAGE_LINK = re.compile(r"!\[[^\]]*\]\(<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\)|<img [^>]*src=\"([^\"]+)\"")
# Scenes a part's picture may have when its screen name is not the scene's own beginning.
SCENES = {
    "online/tournaments": ("tourn", "tm-", "hub-", "tournament"),
    "online/network": ("online",),
    "home/offline": (),
    "home/news": ("news",),
}


class Part(NamedTuple):
    """One part of the interface: where it sits, its English label and the scenes a picture of it would be."""
    where: str
    label: str
    scenes: tuple


def catalog(src):
    """locales/en.po as {key: English text}."""
    text = (src / "locales/en.po").read_text(encoding="utf-8")
    # A long msgstr is split over lines: msgstr "" then one quoted piece per line.
    entries = re.findall(r'^msgid "([^"]+)"\nmsgstr ((?:"(?:[^"\\]|\\.)*"\n?)+)', text, re.M)
    return {k: "".join(re.findall(r'"((?:[^"\\]|\\.)*)"', v)).replace('\\"', '"') for k, v in entries}


def parts(src):
    """Home and Online play rows, Settings tabs and panels, Training tabs and pages, from the source."""
    en, ui = catalog(src), src / UI
    found = []

    def add(where, key, scenes):
        if key in en:
            found.append(Part(where, en[key], SCENES.get(where, scenes)))

    shell = (ui / "ApplicationShell.cxx").read_text(encoding="utf-8")
    for screen, key in re.findall(r'Row\("([\w-]+)",loc::T\("(home\.\w+)"\)', shell):
        add(f"home/{screen}", key, (screen,))
    # Online play's own rows: from its title to the end of its list (Join room's rows come before it).
    online = (ui / "ApplicationShell__ShellScreens.cxx").read_text(encoding="utf-8")
    online = online[online.find('loc::T("online.title")'):]
    online = online[:online.find("return rows;")]
    for screen, key in re.findall(r'(?:open|Row)\("([\w-]+)", loc::T\("([\w.]+)"\)', online):
        add(f"online/{screen}", key, (screen,))
    settings = (ui / "ApplicationShell__Settings.cxx").read_text(encoding="utf-8")
    panels = dict(re.findall(r'\w+\{"([\w-]+)", "([\w.]+)", I::', settings))
    for tab, key, members in re.findall(r'\{"(tab-[\w-]+)", "([\w.]+)", \{([^}]*)\}\}', settings):
        # A tab is shown by its first panel's picture.
        add(tab, key, ())
        ids = [panel for name in re.findall(r"&(\w+)", members)
               for panel in re.findall(rf'\b{name}\{{"([\w-]+)"', settings)]
        for i, panel in enumerate(ids):
            # The tab opens on its first panel, so the tab's own picture shows that one.
            add(f"{tab}/{panel}", panels[panel], (f"{tab}-{panel}",) + ((tab,) if i == 0 else ()))
    tabs = (ui / "TrainingPanel.cxx").read_text(encoding="utf-8")
    for tab, key in re.findall(r'\{"(\w+)",loc::T\("(training\.[\w.]+)"\)\}', tabs):
        add(f"training/{tab}", key, (f"training-{tab}",))
    for page in sorted(ui.glob("TrainingPage*.cxx")):
        text = page.read_text(encoding="utf-8")
        opened = re.findall(r'Open\("[\w.-]+", "(\w+)", "([\w.]+)", "[\w.]+", "([\w-]+)"', text)
        opened += re.findall(r'ReaderLink\("[\w.-]+", ()"([\w.]+)", "[\w.]+", "([\w-]+)"', text)
        for name, tab, key in re.findall(r'auto (\w+) = Field\("[\w.-]+", "(\w+)", "([\w.]+)"', text):
            if target := re.search(rf"\b{name}\.opens = \"([\w-]+)\"", text):
                opened.append((tab, key, target.group(1)))
        for tab, key, screen in opened:
            add(f"training/{tab or 'display'}/{screen}", key, (f"training-{screen}",))
    return found


def guides(src):
    """The guides' text, by path: README.md and docs/guides/*.md."""
    paths = [src / "README.md"] + sorted((src / "docs/guides").glob("*.md"))
    return {p.relative_to(src).as_posix(): p.read_text(encoding="utf-8") for p in paths if p.is_file()}


def pictures(src, texts):
    """The pictures each guide shows, as paths from the checkout's root."""
    shown = {}
    for path, text in texts.items():
        folder = Path(path).parent
        for link in IMAGE_LINK.finditer(text):
            target = link.group(1) or link.group(2)
            if "://" in target or target.startswith("data:"):
                continue
            shown.setdefault(path, []).append(os.path.normpath(folder / target.split("#")[0]).replace("\\", "/"))
    return shown


def plain(text):
    return re.sub(r"\s+", " ", text.replace("&", "and")).lower()


def report(code=ROOT, docs=None):
    """The warnings, and the errors (missing pictures), as two lists of lines."""
    docs = docs or code
    texts = guides(docs)
    corpus = plain("\n".join(texts.values()))
    rows = stale.read(code) if (code / stale.MANIFEST).is_file() else []
    scenes = {row["source"].split()[1] for row in rows if row["source"].startswith("render ")}
    listed = {row["picture"] for row in rows}
    warnings, errors = [], []
    for part in parts(code):
        missing = []
        if plain(part.label) not in corpus:
            missing.append("in no guide")
        if part.scenes and not any(s == want or s.startswith(want + "-") for s in scenes for want in part.scenes):
            missing.append(f"no picture (scene {part.scenes[0]})")
        if missing:
            warnings.append(f"{part.where} \"{part.label}\": {', '.join(missing)}")
    shown = pictures(docs, texts)
    for path in texts:
        if path != "README.md" and not shown.get(path):
            warnings.append(f"{path} shows no picture")
    for path, found in sorted(shown.items()):
        for picture in dict.fromkeys(found):
            if not (docs / picture).is_file():
                errors.append(f"{path} shows {picture}, which is not there")
            elif picture.startswith("docs/") and picture.removeprefix("docs/images/") not in listed:
                warnings.append(f"{picture} (in {path}) has no row in {stale.MANIFEST}: no capture refreshes it")
    # A picture the manifest makes that no guide, README or site page shows is refreshed for nobody.
    used = {picture.removeprefix("docs/images/") for found in shown.values() for picture in found}
    site = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in (code / "scripts/site").glob("*.py"))
    for picture in sorted(listed - used):
        if f"images/{picture}" not in site:
            warnings.append(f"{stale.MANIFEST} makes {picture}, which no guide shows")
    try:
        warnings += [f"stale picture {line}" for line in stale.stale(rows, code)]
    except Exception as error:  # A checkout without history (a shallow clone) dates nothing.
        warnings.append(f"stale pictures not checked: {error}")
    return warnings, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--src", type=Path, help="take the guides from this checkout (default: this one)")
    args = parser.parse_args()
    warnings, errors = report(ROOT, args.src)
    for line in warnings:
        print("warning:", line)
    for line in errors:
        print("error:", line)
    print(f"coverage: {len(warnings)} warnings, {len(errors)} missing pictures")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
