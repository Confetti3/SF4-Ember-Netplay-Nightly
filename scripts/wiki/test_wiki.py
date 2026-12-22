#!/usr/bin/env python3
"""Checks for the wiki build that need no network: python3 scripts/wiki/test_wiki.py"""
import subprocess
import os
import tempfile
from pathlib import Path

import build
import check
import coverage
import labels
import pictures
import stale
import publish

# A changed paragraph keeps the current text and shows the new one below it, marked.
doc = build.Doc("Intro.\n\nOld step.\nSecond line.\n\nOutro.")
assert doc.add("Intro.\n\nOld step.\nSecond line.\n\nOutro.", "Intro.\n\nNew step.\nSecond line.\n\nOutro.", 7) == 1
# Another pull request on the same paragraph is measured against the docs alone and gets its own note.
assert doc.add("Intro.\n\nOld step.\nSecond line.\n\nOutro.", "Intro.\n\nOther step.\nSecond line.\n\nOutro.", 8) == 1
doc.apply()
marked = build.mark(doc.lines, doc.owners)
assert marked[:5] == ["Intro.", "", "Old step.", "Second line.", ""], marked
assert marked[5:7] == ["> [!NOTE]", f"> **Coming soon ([PR #7](https://github.com/{build.UPSTREAM}/pull/7))**"], marked
assert "> New step." in marked and "> Other step." in marked and marked[-1] == "Outro.", marked
assert marked.index("> New step.") < marked.index("> Other step."), marked

# A stacked pull request that repeats a paragraph shares its note.
doc = build.Doc("Old.")
doc.add("Old.", "New.", 4)
doc.add("Old.", "New.", 5)
doc.apply()
assert build.mark(doc.lines, doc.owners).count("> New.") == 1 and "PR #5" in build.mark(doc.lines, doc.owners)[3]

# A pull request that changes one step of a list shows that step alone, with its number and indented lines.
steps = "Do this:\n\n1. One.\n2. Two.\n\n   ![two](two.png)\n\n3. Three.\n4. Four.\n5. Five."
doc = build.Doc(steps)
doc.add(steps, steps.replace("4. Four.", "4. Four, then wait."), 6)
doc.add(steps, steps.replace("2. Two.", "2. Two, twice."), 7)
doc.apply()
marked = build.mark(doc.lines, doc.owners)
assert [line for line in marked if line.startswith("> ") and line[2:3].isdigit()] == \
    ["> 2. Two, twice.", "> 4. Four, then wait."], marked
assert ">    ![two](two.png)" in marked and marked.count("3. Three.") == 1, marked
assert marked.index("4. Four.") < marked.index("> 4. Four, then wait.") < marked.index("5. Five.") - 1, marked
assert marked[marked.index("5. Five.") - 1] == "", marked

# Text that is already in the docs adds nothing.
assert build.Doc("Same.").add("Before.", "Same.", 3) == 0

# A page only a pull request adds gets one note at the top.
doc = build.Doc("")
doc.add("", "# New\n\nText.", 9)
doc.apply()
assert doc.lines[0] == "# New" and build.mark(doc.lines, doc.owners)[1].startswith("> **Coming soon ([PR #9]")

# Guide links become page links, images move to images/, other files point at GitHub, code stays.
images = set()
out = build.rewrite(["[a](TRAINING_LAB.md#x) ![b](../images/guides/lab/1.webp) [c](../design/X.md)", "```",
                     "[d](CUSTOM_ROOMS.md)", "```"], "docs/guides/USER_NETPLAY.md",
                    build.wiki_target({"docs/guides/TRAINING_LAB.md": "Training Lab"}, images, build.UPSTREAM))
assert out[0] == ("[a](Training-Lab#x) ![b](images/guides/lab/1.webp) "
                  f"[c](https://github.com/{build.UPSTREAM}/blob/nightly/docs/design/X.md)"), out
assert out[2] == "[d](CUSTOM_ROOMS.md)" and images == {"docs/images/guides/lab/1.webp"}

# The check fails on a dead page link or image and warns about steps without a screenshot.
with tempfile.TemporaryDirectory() as folder:
    Path(folder, "Home.md").write_text("[x](Missing) ![y](images/none.png)\n\n## Steps\n\n1. Do it.\n")
    errors, warnings = check.check(Path(folder))
    assert len(errors) == 2 and len(warnings) == 1, (errors, warnings)
# Every page says what it covers, and the outbound links come from the interface's own table.
assert all(page.about for page in build.PAGES), [page.path for page in build.PAGES if not page.about]
assert build.links()["discord"].startswith("https://discord.gg/"), build.links()
# A page with four sections gets a collapsed list of them, with GitHub's ids; a short page gets none.
long = ["## One", "", "## Two [x](y)!", "```", "## Not a heading", "```", "## Three", "## Four"]
assert build.contents(long)[3:7] == ["- [One](#one)", "- [Two x!](#two-x)", "- [Three](#three)", "- [Four](#four)"], \
    build.contents(long)
assert build.contents(long[:3]) == []
# A build from a README that lost a part-heading says which, instead of a traceback.
with tempfile.TemporaryDirectory() as folder:
    (Path(folder) / "docs/guides").mkdir(parents=True)
    (Path(folder) / "README.md").write_text("# Ember\n\n## Get started\n")
    try:
        build.build(Path(folder), build.UPSTREAM, Path(folder) / "out", None, overlay_prs=False)
    except SystemExit as stop:
        assert build.README_PART[0] in str(stop), stop
    else:
        raise AssertionError("a README without its part-headings built")
# Previous and Next follow the sidebar: by section, then PAGES, whatever order PAGES is written in, with
# the frame data index after Training.
with tempfile.TemporaryDirectory() as folder:
    src, frames = Path(folder, "src"), Path(folder, "frames")
    (src / "docs/guides").mkdir(parents=True), frames.mkdir()
    (src / "README.md").write_text("# Ember\n\n" + "\n\n".join(build.README_PART) + "\n")
    for name in ("TRAINING_LAB", "TROUBLESHOOTING"):
        (src / f"docs/guides/{name}.md").write_text(f"# {name}\n\nText.\n")
    (frames / "Frame-Data.md").write_text("# Frame Data\n\nMoves.\n")
    written, build.PAGES = build.PAGES, build.PAGES[::-1]
    try:
        build.build(src, build.UPSTREAM, Path(folder, "out"), None, overlay_prs=False, framedata=frames)
        # The build that publishes has no frame data: the index keeps its place, and the published page is kept.
        build.build(src, build.UPSTREAM, Path(folder, "bare"), None, overlay_prs=False)
    finally:
        build.PAGES = written
    last = lambda page: Path(folder, "out", f"{page}.md").read_text().splitlines()[-1]
    assert last("Install") == "[Home](Home) | [Next: Training Lab](Training-Lab)", last("Install")
    assert last("Training-Lab") == "[Previous: Install](Install) | [Home](Home) | [Next: Frame Data](Frame-Data)"
    assert last("Frame-Data") == "[Previous: Training Lab](Training-Lab) | [Home](Home) | [Next: Troubleshooting](Troubleshooting)"
    sidebar = Path(folder, "out", "_Sidebar.md").read_text()
    assert sidebar.index("Install") < sidebar.index("Training Lab") < sidebar.index("Frame Data") < sidebar.index("Trouble")
    bare = Path(folder, "bare")
    assert Path(bare, "Training-Lab.md").read_text().splitlines()[-1].endswith("[Next: Frame Data](Frame-Data)")
    assert not Path(bare, "Frame-Data.md").exists() and "[Frame Data](Frame-Data)" in Path(bare, "_Sidebar.md").read_text()
    assert check.check(bare)[0] == [], check.check(bare)[0]
# A page or a heading that links point to may not disappear unnoticed; an anchor kept for a moved heading counts.
assert publish.lost({"A": "## One\n## Two", "B": "x"}, {"A": "## One\n## Three"}) == (["B"], ["A#two"])
assert publish.lost({"A": "## Two"}, {"A": '<a name="two"></a>'}) == ([], [])
# A picture is stale once what its kind shows changed after the commit it was captured from. The newest commit
# with a Pictures-from trailer dates every picture from before it, the ones it left unchanged too, so a picture
# rebased past a later change of the interface is still stale; a picture changed after it dates from itself, a
# picture taken by hand is not checked, and a trailer naming a commit that is not here dates nothing.
with tempfile.TemporaryDirectory() as folder:
    first, second = Path(folder, "1"), Path(folder, "2")
    run = lambda root, *a: subprocess.run(["git", "-C", root, *a], check=True, capture_output=True, text=True).stdout.strip()
    def commit(root, name, message):
        (root / name).parent.mkdir(parents=True, exist_ok=True), (root / name).write_text(message)
        run(root, "add", "."), run(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message)
    first.mkdir(), run(first, "init", "-q")
    commit(first, "docs/images/a.webp", "a picture"), commit(first, "docs/images/g.webp", "a game picture")
    commit(first, "src/ui/a.cxx", "ui")
    captured = run(first, "rev-parse", "--short", "HEAD")
    commit(first, "src/ui/a.cxx", "ui again")
    changed = run(first, "rev-parse", "--short", "HEAD")
    commit(first, "docs/images/b.webp", f"pictures\n\nPictures-from: {captured}")
    commit(first, "docs/images/c.webp", "by hand")
    rows = [{"picture": f"{name}.webp", "source": "render home"} for name in "abc"] + [{"picture": "g.webp", "source": "game"}]
    found = stale.stale(rows, first)
    assert [line[:6] for line in found] == ["a.webp", "b.webp"] and f"last {changed}" in found[0], found
    run(folder, "clone", "-q", first, second)
    commit(second, "docs/images/d.webp", "pictures\n\nPictures-from: 0123456789abcdef0123456789abcdef01234567")
    found = stale.stale(rows, second)
    assert len(found) == 3 and all("capture source unknown" in line for line in found), found
# A picture without a manifest row and a row whose picture is gone are reported, not fatal.
assert stale.unlisted([{"picture": "a.webp"}, {"picture": "gone.webp"}], {"a.webp", "new.webp"}) == [
    f"new.webp has no row in {stale.MANIFEST}", f"{stale.MANIFEST} lists gone.webp, which is gone"]
assert {row["source"].split()[0] for row in stale.read(build.ROOT)} <= set(stale.WATCHED)

# Release pictures: an earlier one stays while the build brings the docs picture it stood in for, a new
# release's replaces it by name, and the docs win once their picture changes or no page uses it.
with tempfile.TemporaryDirectory() as folder:
    wiki = Path(folder)
    put = lambda name, data: ((wiki / "images" / name).parent.mkdir(parents=True, exist_ok=True),
                              (wiki / "images" / name).write_bytes(data))
    row = lambda name, docs: f"{name}\t{pictures.blob(docs)}\tv1.8.0-nightly20261220\t{'1' * 40}"
    for name in "abcd":
        put(f"{name}.webp", f"release {name}".encode())
    put("../Home.md", b"docs home")
    (wiki / pictures.RECORD).write_text("\n".join(["picture\tdocs\trelease\tsource", row("a.webp", b"docs a"),
                                         row("b.webp", b"docs b"), row("c.webp", b"docs c"), row("d.webp", b"docs d"),
                                         row("../Home.md", b"docs home"), "short\trow"]) + "\n")
    before = pictures.saved(wiki)
    assert sorted(before) == ["a.webp", "b.webp", "c.webp", "d.webp"], before
    # The build replaces every file: c's docs picture changed since, d is no longer used.
    for item in (wiki / "images").iterdir():
        item.unlink()
    for name, data in (("a.webp", b"docs a"), ("b.webp", b"docs b"), ("c.webp", b"docs c, new"), ("e.webp", b"docs e")):
        put(name, data)
    # A new release: g was captured against a docs picture that changed since, f is used by no page.
    capture = Path(folder, "capture")
    for name, data in (("a.webp", b"newer a"), ("e.webp", b"new e"), ("f.webp", b"f"), ("g.webp", b"new g")):
        (capture / "images" / name).parent.mkdir(parents=True, exist_ok=True)
        (capture / "images" / name).write_bytes(data)
    put("g.webp", b"docs g, changed after the capture's source")
    # An earlier release captured g against today's docs picture: the refused new g must not drop it.
    before["g.webp"] = (pictures.Row("g.webp", pictures.blob(b"docs g, changed after the capture's source"),
                                     "v1.8.0-nightly20261221", "3" * 40), b"release g")
    lines = [f"{name}\t{pictures.blob(docs)}\tv1.8.0-nightly20261222\t{'2' * 40}" for name, docs in
             (("a.webp", b"docs a"), ("e.webp", b"docs e"), ("f.webp", b"docs f"), ("g.webp", b"docs g"))]
    (capture / pictures.RECORD).write_text("picture\tdocs\trelease\tsource\n" + "\n".join(lines) + "\n")
    (capture / "meta.json").write_text('{"state": "refused", "reason": "5 of 9 failed the check"}')
    try:
        pictures.release(capture)
        raise AssertionError("a capture that is not ready was published")
    except SystemExit:
        pass
    (capture / "meta.json").write_text('{"state": "ready"}')
    # A broken capture (a line refused or a file missing) is refused whole.
    record = (capture / pictures.RECORD).read_text()
    for broken in (record + "bad\tline\n", record):
        (capture / pictures.RECORD).write_text(broken)
        moved = broken == record and (capture / "images/f.webp").rename(capture / "f.webp")
        try:
            pictures.release(capture)
            raise AssertionError("a broken capture was published")
        except SystemExit:
            pass
        if moved:
            (capture / "f.webp").rename(capture / "images/f.webp")
    kept, left = pictures.carry(wiki, before, pictures.release(capture))
    assert sorted(kept) == ["a.webp", "b.webp", "e.webp", "g.webp"] and sorted(left) == ["f.webp", "g.webp"], (kept, left)
    assert (wiki / "images/g.webp").read_bytes() == b"release g" and kept["g.webp"][0].release == "v1.8.0-nightly20261221"
    images = lambda name: (wiki / "images" / name).read_bytes()
    assert (images("a.webp"), images("b.webp"), images("c.webp"), images("e.webp")) == \
        (b"newer a", b"release b", b"docs c, new", b"new e")
    rows, refused = pictures.read(wiki)
    assert {r.picture: (r.docs, r.release) for r in rows} == {
        "a.webp": (pictures.blob(b"docs a"), "v1.8.0-nightly20261222"),
        "b.webp": (pictures.blob(b"docs b"), "v1.8.0-nightly20261220"),
        "e.webp": (pictures.blob(b"docs e"), "v1.8.0-nightly20261222"),
        "g.webp": (pictures.blob(b"docs g, changed after the capture's source"), "v1.8.0-nightly20261221")} \
        and not refused, rows
    # A later publish from the docs alone keeps them all; once nothing is kept the record goes.
    def rebuild(docs):
        before = pictures.saved(wiki)
        for name, data in docs.items():
            put(name, data)
        return pictures.carry(wiki, before)
    assert sorted(rebuild({"a.webp": b"docs a", "b.webp": b"docs b", "e.webp": b"docs e",
                           "g.webp": b"docs g, changed after the capture's source"})[0]) == \
        ["a.webp", "b.webp", "e.webp", "g.webp"] and images("b.webp") == b"release b"
    assert rebuild({name: b"docs changed" for name in ("a.webp", "b.webp", "e.webp", "g.webp")}) == ({}, []) \
        and not (wiki / pictures.RECORD).exists()
assert pictures.blob(b"x\n") == "587be6b4c3f93f93c489c0111bba5596147a26cb"  # git hash-object

# Coverage: a part of the interface the source has and no guide names, or no picture shows, is a warning; a
# guide's picture that is not there is the one error. A crop keeps a part inside the 1280x720 render.
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    files = {
        "locales/en.po": 'msgid "home.replays"\nmsgstr "Replays"\n\nmsgid "training.menu.tab.basic"\nmsgstr "Basic Settings"\n\n'
                         'msgid "training.hitboxes"\nmsgstr "Hitboxes"\n\nmsgid "settings.tab.audio"\nmsgstr "Audio"\n\n'
                         'msgid "settings.group.sounds"\nmsgstr ""\n"Sou"\n"nds"\n',
        "src/ui/ApplicationShell.cxx": 'rows={Row("replays",loc::T("home.replays"),loc::T("home.replays_detail"))};',
        "src/ui/ApplicationShell__ShellScreens.cxx": 'title = loc::T("online.title"); return rows;',
        "src/ui/ApplicationShell__Settings.cxx": 'static const SettingsPanel sounds{"sounds", "settings.group.sounds", I::Volume, &Sounds};\n'
                                                 '{"tab-audio", "settings.tab.audio", {&sounds}}};',
        "src/ui/TrainingPanel.cxx": 'return {{"basic",loc::T("training.menu.tab.basic")}};',
        "src/ui/TrainingPageDisplay.cxx": 'auto hitboxes = Field("disp.hitboxes", "display", "training.hitboxes", "d", OffOn, &M::h, "hitboxes");\n'
                                          'hitboxes.opens = "hitboxes";',
        "README.md": "# Ember\n",
        "docs/guides/A.md": "Open **Replays**, then Basic Settings, then Settings > Audio > Sounds.\n\n![Sounds](../images/sounds.webp)\n![Gone](../images/gone.webp)\n"
                            "![Hand](images/hand.webp)\n",
        "docs/guides/images/hand.webp": "",
        "docs/images/sounds.webp": "",
        "docs/images/manifest.tsv": "picture\tsource\nsounds.webp\trender tab-audio-sounds crop=0,600,1280,720\n"
                                    "unused.webp\trender home\n",
        "docs/images/unused.webp": "",
    }
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text, encoding="utf-8")
    warnings, errors = coverage.report(root)
    found = "\n".join(warnings)
    assert 'home/replays "Replays": no picture (scene replays)' in found, found
    assert 'training/display/hitboxes "Hitboxes": in no guide, no picture (scene training-hitboxes)' in found, found
    assert "tab-audio/sounds" not in found and "training/basic" in found and "docs/guides/images/hand.webp (in" in found, found
    assert errors == ["docs/guides/A.md shows docs/images/gone.webp, which is not there"], errors
    # A label split over lines is read whole; a picture the manifest makes and no guide shows is a warning.
    assert labels.labels(root)["settings.group.sounds"] == "Sounds"
    assert "makes unused.webp, which no guide shows" in found and "makes sounds.webp" not in found, found
assert stale.cropped("render x crop=0,600,1280,720") == (0, 600, 1280, 720) and stale.cropped("render x") is None
assert not stale.usable({"picture": "a.webp", "source": "render x crop=0,600,1300,720"})
assert not stale.usable({"picture": "a.webp", "source": "render x crop=1,2"})
# The real source still yields every kind of part, so a renamed file or pattern does not silently check nothing.
kinds = {part.where.split("/")[0] for part in coverage.parts(build.ROOT)}
assert {"home", "online", "training"} <= kinds and any(k.startswith("tab-") for k in kinds), kinds

# The README still has both headings the wiki takes its install part between.
readme = (build.ROOT / "README.md").read_text(encoding="utf-8").splitlines()
assert all(h in readme for h in build.README_PART), [h for h in build.README_PART if h not in readme]

# The guides name every Training tab, Settings tab and panel, and the labels labels.FEATURES lists.
# The CTest GuideLabels runs labels.py with every build, so a code change that adds a row or renames a label fails
# there. Here a docs pull request that drops a label fails; a local run and the wiki's publish only warn, so one
# undocumented row never stops the whole wiki or an unrelated docs check.
problems = labels.missing()
if os.environ.get("GITHUB_EVENT_NAME") == "pull_request":
    assert not problems, "\n".join(problems)
for line in problems:
    print("warning: guide label:", line)
# A one-word label counts in bold or as a step of a menu path, not inside a sentence; a wrapped label counts.
assert labels.named("Sounds", "Settings > Audio > Sounds.") and labels.named("Sounds", "the **Sounds** panel")
assert not labels.named("Sounds", "Sounds play here.") and labels.named("Use this slot", "**Use this\nslot**")
# A new Settings panel, a guide that drops a label and a renamed key each fail.
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    (root / "locales").mkdir()
    (root / "docs/guides").mkdir(parents=True)
    (root / "src/ui").mkdir(parents=True)
    (root / "locales/en.po").write_text('msgid "settings.group.new"\nmsgstr "New panel"\n\nmsgid "training.hitboxes"\nmsgstr "Hitboxes"\n\n'
                                        'msgid "training.new_row"\nmsgstr "New row"\n\nmsgid "training.combo_check"\nmsgstr "Combo check"\n',
                                        encoding="utf-8")
    (root / "src/ui/TrainingPageNew.cxx").write_text('auto row = Switch("new.row", "reply-slot", "training.new_row", "d");\n'
                                                     'rows.push_back(ReaderLink("x.read", "training.combo_check", "d", "reader"));',
                                                     encoding="utf-8")
    assert labels.training_rows(root) == [labels.TrainingRow("training.new_row", "reply-slot", ""),
                                          labels.TrainingRow("training.combo_check", "", "reader")], labels.training_rows(root)
    (root / "docs/guides/TRAINING_LAB.md").write_text("# Training lab\n\nNo boxes here. Hitboxes, unbolded.\n", encoding="utf-8")
    found = labels.missing(root)
    # A new Training row read from its page's source, and a one-word label that is not in bold, fail too.
    assert any("does not name training.new_row" in line for line in found), found
    assert any("settings.group.new" in line for line in found), found
    assert any("does not name training.hitboxes" in line for line in found), found
    assert any("training.data is not in locales/en.po" in line for line in found), found

print("wiki checks passed")
