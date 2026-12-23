// The desk's Stream tab: the page carries it and parses, the overlay links
// follow the options picked, and the stream changes go to PUT /stream as the
// shared contract says.
import assert from "node:assert/strict";
import { test } from "node:test";

import { deskPage } from "../src/desk.ts";
import { STREAM_LOGIC } from "../src/desk-stream.ts";
import { LANGUAGE_NAMES, streamLink as typedLink } from "../src/overlay-links.ts";
import { OVERLAY_KINDS, overlayOptions, type OverlayKind } from "../src/overlay-page.ts";
import { OVERLAY_LOCALES } from "../src/overlay-text.ts";

type Act = (method: string, path: string, body?: object) => Promise<any>;

/** The desk's pure stream helpers, run outside a page with a fake `act`. */
function logic(act: Act = async () => ({})) {
  const T = (id: string) => "/tournaments/" + encodeURIComponent(id);
  const RANK: Record<string, number> = { open: 0, pending: 1, decided: 2 };
  const bySet = (a: any, b: any) => RANK[a.status]! - RANK[b.status]! || a.round - b.round || a.position - b.position;
  return new Function("act", "T", "bySet", `${STREAM_LOGIC}
return { STREAM_LANGS, streamLink, streamKinds, streamCandidates, streamOf, streamMove, streamCasters, streamWatch, streamSave, streamOnAir, streamerTables, streamerFreeTable, streamerBody, streamerPick, streamerSave, streamTableOf };`)(act, T, bySet);
}

const ORIGIN = "https://brackets.example";

test("the desk page carries the Stream tab and its script parses", () => {
  const html = deskPage({ name: "Organizer", organizer: true, admin: false, discord: "300000000000000001" });
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script!);
  for (const name of ["function streamPanel(t, name)", "function streamGuide(t)", "function streamHandlers(t, again)", '["stream", "Stream"]', "Custom Browser Docks", "data-stream-on", ".stream-link"]) assert.ok(html.includes(name), name);
});

test("overlay links leave defaults out and carry each option picked", () => {
  const { streamLink } = logic();
  assert.equal(streamLink(ORIGIN, "cup 1", "scoreboard", {}), `${ORIGIN}/overlay/cup%201/scoreboard`);
  assert.equal(streamLink(ORIGIN, "cup", "bracket", { theme: "clean", lang: "pt-BR", scale: "1.5", motion: true, chroma: true }), `${ORIGIN}/overlay/cup/bracket?theme=clean&lang=pt-BR&scale=1.5&motion=reduce&chroma=1`);
  assert.equal(streamLink(ORIGIN, "cup", "queue", { set: "s7" }), `${ORIGIN}/overlay/cup/queue?set=s7`);
  assert.equal(streamLink(ORIGIN, "cup", "queue", { set: "stream" }), `${ORIGIN}/overlay/cup/queue`);
  // Values outside the lists are dropped rather than passed on.
  assert.equal(streamLink(ORIGIN, "cup", "ticker", { theme: "neon", lang: "xx", scale: "9" }), `${ORIGIN}/overlay/cup/ticker`);
  // Scene switching and clips only on the scoreboard, so they fire once.
  assert.equal(streamLink(ORIGIN, "cup", "scoreboard", { scenes: true, clip: true }), `${ORIGIN}/overlay/cup/scoreboard?scenes=1&live_scene=Game&break_scene=Intermission&end_scene=Podium&clip=1`);
  assert.equal(streamLink(ORIGIN, "cup", "queue", { scenes: true, clip: true }), `${ORIGIN}/overlay/cup/queue`);
  // A safe area for a TV or capture that crops the edges.
  assert.equal(streamLink(ORIGIN, "cup", "scoreboard", { safe: true }), `${ORIGIN}/overlay/cup/scoreboard?safe=1`);
  assert.equal(streamLink(ORIGIN, "cup", "dock", { safe: true }), `${ORIGIN}/overlay/cup/dock`);
  // The dock takes the language only.
  assert.equal(streamLink(ORIGIN, "cup", "dock", { theme: "clean", lang: "ja", scale: "2", chroma: true, scenes: true }), `${ORIGIN}/overlay/cup/dock?lang=ja`);
});

test("the guide offers standings only for Swiss and round robin", () => {
  const { streamKinds } = logic();
  const kinds = (format: string) => streamKinds({ format }).map(([kind]: [string]) => kind);
  assert.deepEqual(kinds("double"), ["scoreboard", "queue", "bracket", "podium", "ticker"]);
  assert.deepEqual(kinds("swiss"), ["scoreboard", "queue", "bracket", "standings", "podium", "ticker"]);
});

test("stream candidates are the sets not done, live first", () => {
  const { streamCandidates } = logic();
  const sets = [
    { id: "a", status: "decided", round: 1, position: 0 },
    { id: "b", status: "pending", round: 2, position: 0 },
    { id: "c", status: "open", round: 1, position: 1 },
    { id: "d", status: "open", round: 1, position: 2, underway: true },
  ];
  assert.deepEqual(streamCandidates({ sets }).map((s: any) => s.id), ["d", "c", "b"]);
});

test("the queue moves, casters are checked, and saves go to PUT /stream", async () => {
  const calls: [string, string, any][] = [];
  const { streamOf, streamMove, streamCasters, streamSave, streamOnAir } = logic(async (method, path, body) => {
    calls.push([method, path, body]);
    return { set: (body as any).set ?? "s1", queue: (body as any).queue ?? [], casters: (body as any).casters ?? [] };
  });
  assert.deepEqual(streamOf({}), { set: null, queue: [], casters: [] });
  assert.deepEqual(streamMove(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
  assert.deepEqual(streamMove(["a", "b"], 0, -1), ["a", "b"]);
  assert.deepEqual(streamCasters([" Ann ", "", "Bo", "  "]), ["Ann", "Bo"]);
  assert.throws(() => streamCasters(["a", "b", "c", "d", "e"]), /At most 4/);
  assert.throws(() => streamCasters(["x".repeat(41)]), /40 characters/);

  const t: any = { id: "cup", stream: { set: "s1", queue: ["s2", "s3"], casters: ["Ann"] } };
  await streamOnAir(t, "s2");
  assert.deepEqual(calls.at(-1), ["PUT", "/tournaments/cup/stream", { set: "s2", queue: ["s3"] }]);
  assert.deepEqual(t.stream, { set: "s2", queue: ["s3"], casters: [] });
  await streamSave(t, { casters: ["Ann", "Bo"] });
  assert.deepEqual(calls.at(-1), ["PUT", "/tournaments/cup/stream", { casters: ["Ann", "Bo"] }]);
  await assert.rejects(streamSave(t, { queue: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"] }), /At most 12/);
  assert.equal(calls.length, 2);
});

test("the watch link is checked before it is saved and kept on the tournament shown", async () => {
  const { streamOf, streamWatch, streamSave } = logic(async (_method, _path, body) => ({ set: null, queue: [], casters: [], url: (body as any).url }));
  assert.equal(streamWatch("  "), null);
  assert.equal(streamWatch(" https://twitch.tv/ember "), "https://twitch.tv/ember");
  assert.throws(() => streamWatch("twitch.tv/ember"), /https page/);
  assert.throws(() => streamWatch("https://" + "x".repeat(200)), /200 characters/);
  const t: any = { id: "cup" };
  await streamSave(t, { url: "https://twitch.tv/ember" });
  assert.equal(streamOf(t).url, "https://twitch.tv/ember");
});

test("the Stream tab draws the stream set, the queue, the casters and a link per overlay", () => {
  const T = (id: string) => "/tournaments/" + encodeURIComponent(id);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const bySet = (a: any, b: any) => a.round - b.round || a.position - b.position;
  // The Stream tab's script as the page carries it, up to the desk's own code.
  const script = deskPage({ name: "O", organizer: true, discord: "1" }).match(/const STREAM_KINDS[\s\S]*?(?=\nconst EDITABLE)/)![0];
  const panel = new Function("esc", "T", "bySet", "act", "location", "localStorage", "ME", `${script}\nreturn streamPanel;`)(esc, T, bySet, async () => ({}), { origin: ORIGIN, host: "brackets.example" }, { getItem: () => null, setItem() {} }, { discord: "1" });
  const entrants = [{ ember_id: "e1", name: "Ann" }, { ember_id: "e2", name: "Bo" }, { ember_id: "e3", name: "Cy" }];
  const t = {
    id: "cup", format: "double", entrants,
    sets: [
      { id: "s1", round: 1, position: 0, status: "open", underway: true, round_label: "Winners round 1", entries: ["e1", "e2"] },
      { id: "s2", round: 1, position: 1, status: "open", round_label: "Winners round 1", entries: ["e3", null] },
    ],
    stream: { set: "s1", queue: ["s2"], casters: ["Dee <3"] },
  };
  const views = (html: string) => Object.fromEntries(html.split('<div class="stream-view" data-stream-view="').slice(1).map((view) => [view.slice(0, view.indexOf('"')), view]));
  const name = (e: string | null) => (e ? esc(entrants.find((x) => x.ember_id === e)?.name ?? e) : "TBD");
  const html: string = panel(t, name);
  assert.match(html, /tag live">On stream<\/span><span class="grow">Winners round 1: Ann vs Bo/);
  assert.match(html, /data-stream-on="s2"/);
  assert.match(html, /data-stream-drop="0"/);
  assert.ok(html.includes('value="Dee &#60;3"'));
  for (const kind of ["scoreboard", "queue", "bracket", "podium", "ticker", "dock"]) assert.ok(html.includes(`value="${ORIGIN}/overlay/cup/${kind}"`), kind);
  assert.ok(!html.includes("/overlay/cup/standings"));

  // Three views, one shown; the first has one thing to do next: the queue's first set.
  assert.match(html, /role="group" aria-label="Stream"[^>]*>(<button type="button" data-stream-show="\w+" aria-pressed="(true|false)">(On stream|Streamers|OBS setup)<\/button>){3}/);
  assert.deepEqual([...html.matchAll(/data-stream-view="(\w+)"( hidden)?>/g)].map(([, key, hidden]) => [key, !!hidden]), [["air", false], ["streamers", true], ["obs", true]]);
  const { air } = views(html);
  assert.equal(air!.match(/class="primary"/g)?.length, 1);
  assert.match(air!, /<h2>Next<\/h2>.*?<button class="primary" data-stream-on="s2">Put on stream<\/button>/);
  assert.match(air!, /<h2>Other sets<\/h2>.*?<button data-stream-on="s2">Put on stream<\/button>/, "a queued set is not queued twice");
  // With the queue empty the set being played is next; the others are queued from their row, six at first.
  const more = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, round: 2, position: i, status: "pending", round_label: "Round 2", entries: [null, null] }));
  const { air: idle } = views(panel({ ...t, sets: [...t.sets, ...more], stream: { set: null, queue: [], casters: [] } }, name));
  assert.match(idle!, /<h2>Next<\/h2>.*?data-stream-on="s1"/);
  assert.match(idle!, /<button data-stream-queue="s2">Queue<\/button><details class="more"><summary class="button ghost" aria-label="More for Winners round 1: Cy vs TBD">/);
  assert.equal(idle!.match(/<li class="row" hidden>/g)?.length, 4);
  assert.match(idle!, /id="stream-all">Show all sets</);
  assert.match(idle!, /data-stream-fold="casters" open>/, "nothing is set yet");
});

test("the desk's links are read back by the overlay pages as picked, in every overlay language", () => {
  const { STREAM_LANGS, streamLink } = logic();
  // The page's copy is the site's own typed builder.
  assert.ok(STREAM_LOGIC.includes(String(typedLink)));
  assert.deepEqual(STREAM_LANGS.map(([code]: [string]) => code).sort(), [...OVERLAY_LOCALES].sort());
  for (const code of OVERLAY_LOCALES) assert.ok(LANGUAGE_NAMES[code], code);
  const picked = { set: "r1-1-g1", theme: "clean", scale: "0.75", motion: true, chroma: true, scenes: true, clip: true };
  for (const lang of OVERLAY_LOCALES) {
    for (const kind of OVERLAY_KINDS) {
      const url = new URL(streamLink(ORIGIN, "cup", kind, { ...picked, lang }));
      const options = overlayOptions(url.pathname.split("/").at(-1) as OverlayKind, url.searchParams);
      assert.deepEqual([options.kind, options.set, options.lang], [kind, "r1-1-g1", lang]);
      if (kind === "dock") continue;
      assert.deepEqual([options.theme, options.scale, options.still, options.chroma], ["clean", 0.75, true, true]);
      // The scoreboard alone switches scenes, to the scenes the guide names.
      const scoreboard = kind === "scoreboard";
      assert.deepEqual([options.scenes, options.live_scene, options.break_scene, options.clip], scoreboard ? [true, "Game", "Intermission", true] : [false, null, null, false]);
    }
  }
});

test("add a streamer by Discord ID: the body is checked here, the table is the first free one, and a table's streamer is removed with null", async () => {
  const calls: [string, string, any][] = [];
  const { streamerTables, streamerFreeTable, streamerBody, streamerSave } = logic(async (method, path, body) => {
    calls.push([method, path, body]);
    return {};
  });
  const id = "300000000000000008";
  assert.deepEqual(streamerBody(` ${id} `, "  ", "stream_only"), { streamer: { discord: id, kind: "stream_only", by_id: true } }, "no name: the site shows the ID");
  assert.deepEqual(streamerBody(id, " Station ", "plays"), { streamer: { discord: id, kind: "plays", by_id: true, name: "Station" } });
  assert.throws(() => streamerBody("Helper#1234", "", "stream_only"), /17 to 20 digits/);
  assert.throws(() => streamerBody("12345", "", "stream_only"), /17 to 20 digits/);
  assert.throws(() => streamerBody(id, "x".repeat(41), "stream_only"), /at most 40/);
  assert.throws(() => streamerBody(id, "", "caster"), /streams only, or plays/);
  const t: any = { id: "cup", stream: { set: null, queue: [], casters: [] }, streams: [{ streamer: { discord: id, name: "Helper", kind: "stream_only" } }] };
  assert.deepEqual(streamerTables(t).map((each: any) => [each.table, each.streamer?.name ?? null]), [[1, null], [2, "Helper"], [3, null], [4, null]]);
  assert.equal(streamerFreeTable(t), 2, "table 3 first: table 1 is the organizers' own");
  t.streams.push({ streamer: { discord: "300000000000000009", name: "Two", kind: "plays" } }, { streamer: { discord: "300000000000000010", name: "Three", kind: "plays" } });
  assert.equal(streamerFreeTable(t), 0, "table 1 when the others are taken");
  t.stream.streamer = { discord: "300000000000000011", name: "One", kind: "plays" };
  assert.equal(streamerFreeTable(t), null);
  await streamerSave(t, 2, streamerBody(id, "", "stream_only"));
  await streamerSave(t, 1, { streamer: null });
  assert.deepEqual(calls, [
    ["PUT", "/tournaments/cup/streams/2", { streamer: { discord: id, kind: "stream_only", by_id: true } }],
    ["PUT", "/tournaments/cup/streams/1", { streamer: null }],
  ]);
});

test("the Stream tab lists the streamers and offers the add form for the free tables only", () => {
  const T = (id: string) => "/tournaments/" + encodeURIComponent(id);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const script = deskPage({ name: "O", organizer: true, discord: "1" }).match(/const STREAM_KINDS[\s\S]*?(?=\nconst EDITABLE)/)![0];
  const panel = new Function("esc", "T", "bySet", "act", "location", "localStorage", "ME", `${script}\nreturn streamersPanel;`)(esc, T, () => 0, async () => ({}), { origin: ORIGIN }, { getItem: () => null, setItem() {} }, { discord: "1" });
  const entrants = [{ discord: "300000000000000008", name: "Hel<p>er" }, { discord: "300000000000000002", name: "Ann" }];
  const t = { id: "cup", entrants, stream: { set: null, queue: [], casters: [] }, streams: [{ streamer: { discord: "300000000000000008", name: "Hel<p>er", kind: "stream_only" } }] };
  const html: string = panel(t);
  assert.match(html, /Table 2: <b>Hel&#60;p&#62;er<\/b>/);
  assert.match(html, /data-streamer-remove="1"/);
  assert.match(html, /<form id="streamer-add"/);
  assert.match(html, /<option value="stream_only">Streams only<\/option><option value="plays">Plays and streams<\/option>/);
  assert.match(html, /<option value="0">Table 1<\/option><option value="2" selected>Table 3<\/option><option value="3">Table 4<\/option>/);
  assert.ok(!html.includes('<option value="1"'), "table 2 has its streamer");
  assert.match(html, /<select name="pick"><option value="">Choose…<\/option><option value="300000000000000002">Ann<\/option><\/select>/, "who is a streamer already is not offered");
  const full = panel({ id: "cup", entrants, stream: { streamer: { discord: "300000000000000001", name: "A", kind: "plays" } }, streams: [1, 2, 3].map((n) => ({ streamer: { discord: `30000000000000000${n + 1}`, name: "B", kind: "plays" } })) });
  assert.ok(!full.includes("streamer-add"));
  assert.match(full, /All four tables have a streamer/);
});

test("the links' stream table is the streamer's own, else 1, and a pick from the site's list goes without by_id, so the site checks it", () => {
  const { streamTableOf, streamerPick } = logic();
  const t = {
    organizers: ["300000000000000001", "300000000000000002"],
    entrants: [{ discord: "300000000000000004", name: "Ann" }, { discord: "300000000000000005", name: "Bo" }],
    stream: { set: null, queue: [], casters: [] },
    streams: [null, { streamer: { discord: "300000000000000005", name: "Bo", kind: "plays" } }],
  };
  assert.equal(streamTableOf(t, "300000000000000005"), 3);
  assert.equal(streamTableOf(t, "300000000000000001"), 1);
  assert.equal(streamTableOf(t, null), 1);
  assert.deepEqual(streamerPick("300000000000000004", "plays"), { streamer: { discord: "300000000000000004", kind: "plays" } });
  assert.throws(() => streamerPick("300000000000000004", "caster"), /streams only, or plays/);
});

test("the Set up OBS card has Add to OBS, the download, the table pick and pairing; the Discord ID entry is only a fallback", async () => {
  const T = (id: string) => "/tournaments/" + encodeURIComponent(id);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const script = deskPage({ name: "O", organizer: true, discord: "1" }).match(/const STREAM_KINDS[\s\S]*?(?=\nconst EDITABLE)/)![0];
  const draw = new Function("esc", "T", "bySet", "act", "location", "localStorage", "ME", `${script}\nreturn (mine, t) => { streamMine = mine; streamPeople[t.id] = [{ discord: "300000000000000004", name: "Ann", why: "entrant" }, { discord: "1", name: "1", why: "co-organizer" }]; return streamGuide(t) + streamersPanel(t); };`)(
    esc, T, () => 0, async () => ({}), { origin: ORIGIN, host: "brackets.example" }, { getItem: () => null, setItem() {} }, { discord: "1" });
  const t = { id: "cup", title: "Cup", format: "double", entrants: [{ discord: "300000000000000004", name: "Ann" }], organizers: ["1"], stream: { set: null, queue: [], casters: [] }, streams: [{ streamer: { discord: "300000000000000008", name: "Hel", kind: "stream_only" } }] };
  const key = "k".repeat(24);
  const html: string = draw({ key, pinned: null, showing: null, devices: [{ id: "dev123456789", stream: 2, at: "2026-12-22T12:00:00.000Z" }] }, t);
  assert.match(html, /<button class="primary" id="obs-go">Add to OBS<\/button>/);
  assert.match(html, /id="obs-password" type="password"/);
  // One thing to do, first; what most never need is folded away.
  const guide = html.slice(0, html.indexOf('id="stream-streamers"'));
  assert.equal(guide.match(/class="primary"/g)?.length, 1);
  const order = ['id="obs-go"', "Event on your overlays", 'id="obs-pairing"', 'data-stream-fold="hand">', "data-stream-copy=", "data-stream-rotate"].map((part) => guide.indexOf(part));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)), String(order));
  assert.equal(guide.match(/id="stream-link-dock"/g)?.length, 1);
  assert.match(html, new RegExp(`href="/overlays/${key}/obs-collection.json" download>Download for OBS`));
  assert.match(html, /<select data-stream-table><option value="1" selected>Table 1 \(yours\)<\/option><option value="2">Table 2 \(Hel\)<\/option><\/select>/);
  assert.match(html, /<label>Code <input name="code"[^>]*><\/label><label>Stream table <select name="stream">/);
  assert.match(html, /brackets\.example\/overlay\/dock/);
  assert.match(html, /Table 2 <span class="note">paired .*data-obs-unpair="dev123456789"/);
  assert.match(html, /<option value="300000000000000004">Ann \(entrant\)<\/option><option value="1">Discord account …1 \(co-organizer\)<\/option>/);
  assert.match(html, /<summary class="button ghost">Someone else<\/summary>/);
  assert.ok(!html.includes("Add a streamer by Discord ID"));
  // Add to OBS asks the site for the sources, with the options and table picked.
  const asked: string[] = [];
  const sources = new Function("esc", "T", "bySet", "act", "api", "location", "localStorage", "ME", `${script}\nreturn (mine, t) => { streamMine = mine; streamTablePicked[t.id] = 2; return obsDeskSources(t); };`)(
    esc, T, () => 0, async () => ({}), async (method: string, path: string) => { asked.push(`${method} ${path}`); return { sources: ["from the site"] }; }, { origin: ORIGIN }, { getItem: () => null, setItem() {} }, { discord: "1" });
  assert.deepEqual(await sources({ key }, t), ["from the site"]);
  assert.deepEqual(await sources(null, t), ["from the site"]);
  assert.deepEqual(asked, [`GET /overlays/${key}/obs-sources?stream=2`, "GET /tournaments/cup/obs-sources?stream=2"]);
  assert.ok(!script.includes("function obsSources"), "the page has no source builder of its own");
  // Without the organizer's own links (a streamer), no pairing, and this event's file.
  const theirs: string = draw(null, t);
  assert.ok(!theirs.includes("obs-pair"));
  assert.match(theirs, /href="\/tournaments\/cup\/obs-collection.json" download>/);
});

test("the streamer pick: read once, then only its options change; after Add streamer it is read again", async () => {
  const T = (id: string) => "/tournaments/" + encodeURIComponent(id);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  const script = deskPage({ name: "O", organizer: true, discord: "1" }).match(/const STREAM_KINDS[\s\S]*?(?=\nconst EDITABLE)/)![0];
  const asked: string[] = [];
  const saved: unknown[] = [];
  let answers = [[{ discord: "300000000000000004", name: "Ann", why: "entrant" }], []];
  const api = async (method: string, path: string) => {
    asked.push(`${method} ${path}`);
    return path.endsWith("/hub/people") ? { people: answers.shift() } : new Promise(() => {});
  };
  const form: any = { pick: { innerHTML: "", value: "", disabled: true }, discord: { value: "" }, name: { value: "" }, kind: { value: "stream_only" }, table: { value: "1" }, querySelector: () => ({ contains: () => false }), addEventListener() {} };
  form.elements = form;
  const page = { getElementById: (id: string) => (id === "streamer-add" ? form : id === "error" ? { textContent: "" } : null), querySelector: () => null, querySelectorAll: () => [] };
  const run = new Function("esc", "T", "bySet", "act", "api", "location", "localStorage", "ME", "document", "$", `${script}\nreturn (t, again) => streamHandlers(t, again);`)(
    esc, T, () => 0, async (method: string, path: string, body: unknown) => { saved.push([method, path, body]); return {}; }, api, { origin: ORIGIN }, { getItem: () => null, setItem() {} }, { discord: "1" }, page, page.getElementById);
  const t = { id: "cup", entrants: [], organizers: ["1"], stream: { set: null, queue: [], casters: [] }, streams: [] };
  let redraws = 0;
  run(t, () => redraws++);
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(form.pick.innerHTML, /<option value="300000000000000004">Ann \(entrant\)<\/option>/);
  assert.equal(form.pick.disabled, false);
  assert.equal(redraws, 0);
  assert.deepEqual(asked.filter((each) => each.endsWith("/me/overlay")).length, 1, "the answer binds nothing again");
  // Ann is added: the redraw reads the pick again, without her.
  form.pick.value = "300000000000000004";
  form.onsubmit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(redraws, 1);
  assert.deepEqual(saved, [["PUT", "/tournaments/cup/streams/1", { streamer: { discord: "300000000000000004", kind: "stream_only" } }]], "a pick goes without by_id");
  run(t, () => redraws++);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked.filter((each) => each.endsWith("/hub/people")).length, 2);
  assert.doesNotMatch(form.pick.innerHTML, /Ann/);
});
