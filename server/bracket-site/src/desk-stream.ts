// The desk's Stream tab: which set is on stream, a short queue after it and the
// casters' names, saved with PUT /tournaments/{id}/stream, and a setup guide
// with the overlay links for OBS, each copied with one click. Script only; it
// runs inside the desk page, with its `act`, `esc`, `$`, `T`, `bySet` and
// `current`; the one-click OBS parts are in desk-obs.ts. STREAM_LOGIC holds the parts that touch no page, so tests run them.
import { OVERLAY_LOCALES } from "./overlay-text.ts";

/** Each overlay language in its own words, for the desk's Language list. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English", cs: "Čeština", de: "Deutsch", "es-ES": "Español (España)", "es-419": "Español (Latinoamérica)", fr: "Français", it: "Italiano",
  nl: "Nederlands", pl: "Polski", "pt-BR": "Português (Brasil)", ru: "Русский", ja: "日本語", ko: "한국어", "zh-Hans": "简体中文",
};
/** The languages the overlay labels have, English first, in the desk's list form. */
const LANGS = [...OVERLAY_LOCALES].sort((a, b) => Number(b === "en") - Number(a === "en")).map((code) => [code, LANGUAGE_NAMES[code] ?? code]);

export const STREAM_LOGIC = `
const STREAM_KINDS = [
  ["scoreboard", "Scoreboard", "Names, set score, round and the characters of the last game."],
  ["queue", "Up next", "The stream queue and the sets about to start."],
  ["bracket", "Bracket", "The elimination bracket, sized for 1080p."],
  ["standings", "Standings", "Swiss and round robin table."],
  ["podium", "Podium", "The top three once it is over."],
  ["ticker", "Ticker", "A lower third with the feed: results, upsets, streaks."],
];
const STREAM_LANGS = ${JSON.stringify(LANGS)};
const STREAM_THEMES = [["ember", "Ember"], ["clean", "Clean"]];
const STREAM_SCALES = ["0.5", "0.75", "1", "1.25", "1.5", "2"];
const STREAM_QUEUE_MAX = 12;
const STREAM_CASTERS_MAX = 4;
/** The link options a streamer picks; defaults are left out of the links so they stay short. */
const STREAM_DEFAULTS = { theme: "ember", lang: "en", scale: "1", motion: false, chroma: false, scenes: false, clip: false, safe: false };
/** The OBS scenes the guide asks for: the overlay switches to the first when the set goes live, to the second when it ends. */
const STREAM_SCENES = { live: "Game", break: "Intermission", end: "Podium" };
/**
 * One overlay page's link: for tournament id, or with id { follow: key } the
 * organizer's own link, which follows their pinned or live event. Scene
 * switching and clips ride on the scoreboard only, so they fire once however
 * many sources there are; the dock takes only the language.
 */
function streamLink(origin, id, kind, options) {
  const o = { ...STREAM_DEFAULTS, ...options };
  const q = [];
  const add = (key, value) => q.push(key + "=" + encodeURIComponent(value));
  if (o.set && o.set !== "stream") add("set", o.set);
  // Stream table 2 to 4; table 1 is the default.
  if (o.stream && [2, 3, 4].includes(Number(o.stream))) add("stream", String(o.stream));
  if (kind !== "dock") {
    if (o.theme !== STREAM_DEFAULTS.theme && STREAM_THEMES.some(([v]) => v === o.theme)) add("theme", o.theme);
  }
  if (o.lang !== STREAM_DEFAULTS.lang && STREAM_LANGS.some(([v]) => v === o.lang)) add("lang", o.lang);
  if (kind !== "dock") {
    if (String(o.scale) !== STREAM_DEFAULTS.scale && STREAM_SCALES.includes(String(o.scale))) add("scale", String(o.scale));
    if (o.motion) add("motion", "reduce");
    if (o.chroma) add("chroma", "1");
    if (o.safe) add("safe", "1");
  }
  if (kind === "scoreboard") {
    if (o.scenes) { add("scenes", "1"); add("live_scene", STREAM_SCENES.live); add("break_scene", STREAM_SCENES.break); add("end_scene", STREAM_SCENES.end); }
    if (o.clip) add("clip", "1");
  }
  const page = id && typeof id === "object" ? "/overlay/o/" + encodeURIComponent(id.follow) : "/overlay/" + encodeURIComponent(id);
  return origin + page + "/" + kind + (q.length ? "?" + q.join("&") : "");
}
/** The kinds worth adding for this format: standings only for Swiss and round robin, the bracket for elimination and a cut. */
function streamKinds(t) {
  const table = t.format === "swiss" || t.format === "round_robin";
  return STREAM_KINDS.filter(([kind]) => kind !== "standings" || table);
}
/** Sets that can go on stream: not decided yet, live ones first, then in bracket order. */
function streamCandidates(t) {
  return t.sets.filter((s) => s.status !== "decided").sort((a, b) => (b.underway ? 1 : 0) - (a.underway ? 1 : 0) || bySet(a, b));
}
/** The tournament's stream object, or an empty one before any was saved. */
const streamOf = (t) => ({ set: t.stream?.set ?? null, queue: t.stream?.queue ?? [], casters: t.stream?.casters ?? [], ...(t.stream?.url ? { url: t.stream.url } : {}), ...(t.stream?.overlay ? { overlay: t.stream.overlay } : {}) });
/** How the overlays behave through a set: Auto unless the organizers chose Manual, nothing pinned or hidden. */
const streamDirector = (s) => ({ mode: s.overlay?.mode ?? "auto", pin: s.overlay?.pin ?? null, pin_set: s.overlay?.pin_set ?? null, hidden: s.overlay?.hidden ?? [] });
/** A replay item ("replay:<set>" or "replay:<set>:<game>"), or null for a live set's ID. */
function streamReplay(token) {
  const m = /^replay:([A-Za-z0-9_-]{1,64})(?::([1-9]))?$/.exec(String(token));
  return m ? { set: m[1], game: m[2] ? Number(m[2]) : null } : null;
}
/** The queue with entry i moved by d (-1 up, 1 down); unchanged at the ends. */
function streamMove(queue, i, d) {
  const j = i + d;
  if (i < 0 || j < 0 || i >= queue.length || j >= queue.length) return queue.slice();
  const next = queue.slice(); [next[i], next[j]] = [next[j], next[i]];
  return next;
}
/** Caster names as the site takes them: trimmed, empty ones dropped, at most 4 of 1 to 40 characters. */
function streamCasters(names) {
  const kept = names.map((n) => String(n ?? "").trim()).filter(Boolean);
  if (kept.length > STREAM_CASTERS_MAX) throw new Error("At most " + STREAM_CASTERS_MAX + " casters.");
  const long = kept.find((n) => n.length > 40);
  if (long) throw new Error("A caster name has at most 40 characters: " + long.slice(0, 40) + "...");
  return kept;
}
/** The watch link as the site takes it: empty is none, else an https page up to 200 characters. */
function streamWatch(value) {
  const url = String(value ?? "").trim();
  if (!url) return null;
  if (url.length > 200 || !/^https:\\/\\/[^\\s<>]+$/.test(url)) throw new Error("The watch link is an https page, such as https://twitch.tv/yourchannel, up to 200 characters.");
  return url;
}
/** Saves a change to the stream (any of set, queue, casters, url) and keeps the answer on the tournament shown. */
async function streamSave(t, change) {
  if (change.queue && change.queue.length > STREAM_QUEUE_MAX) throw new Error("At most " + STREAM_QUEUE_MAX + " sets in the queue.");
  const saved = await act("PUT", T(t.id) + "/stream", change);
  t.stream = { set: saved.set ?? null, queue: saved.queue ?? [], casters: saved.casters ?? [], ...(saved.url ? { url: saved.url } : {}), ...(saved.overlay ? { overlay: saved.overlay } : {}) };
  return t.stream;
}
/** The kinds of streamer, as the game and the site name them. */
const STREAMER_KINDS = [["stream_only", "Streams only"], ["plays", "Plays and streams"]];
/** The four tables with their streamers (null for none); table 1 is the organizers' own and may have none. */
function streamerTables(t) {
  return [0, 1, 2, 3].map((n) => { const s = n === 0 ? t.stream : (t.streams || [])[n - 1]; return { n, table: n + 1, streamer: s && s.streamer ? s.streamer : null }; });
}
/** The table a new streamer goes to first: the first of tables 2 to 4 without one, then table 1; null when all four have one. */
function streamerFreeTable(t) {
  const free = streamerTables(t).filter((each) => !each.streamer).map((each) => each.n);
  return free.find((n) => n > 0) ?? free[0] ?? null;
}
/** The stream table (1 to 4) a desk user's links are for: the table they stream, else table 1. */
function streamTableOf(t, me) {
  const mine = me ? streamerTables(t).find((each) => each.n > 0 && each.streamer && each.streamer.discord === me) : null;
  return mine ? mine.table : 1;
}
/**
 * People known to the event who may be made streamer, each once: its
 * entrants, those in the tournament room now (present, from GET hub/people),
 * then its co-organizers. Those already on a table are left out.
 */
function streamPeople(t, present) {
  const taken = new Set(streamerTables(t).map((each) => each.streamer && each.streamer.discord).filter(Boolean));
  const people = new Map();
  const add = (discord, name, why) => { if (discord && !taken.has(discord) && !people.has(discord)) people.set(discord, { discord, name: name || null, why }); };
  for (const e of t.entrants || []) add(e.discord, e.name, "entrant");
  for (const p of present || []) add(p.discord, p.name, p.role === "organizer" ? "organizer" : "in the room");
  for (const o of t.organizers || []) add(o, null, "co-organizer");
  return [...people.values()];
}
/** The body that adds a streamer by Discord ID, whether or not they are an entrant or have been in the hub. */
function streamerBody(discord, name, kind) {
  const id = String(discord ?? "").trim();
  if (!/^\\d{17,20}$/.test(id)) throw new Error("A Discord user ID is 17 to 20 digits. In Discord: Settings, Advanced, Developer Mode on; then right-click the account and Copy User ID.");
  const shown = String(name ?? "").trim();
  if (shown.length > 40) throw new Error("The name has at most 40 characters.");
  if (!STREAMER_KINDS.some(([value]) => value === kind)) throw new Error("A streamer streams only, or plays and streams.");
  return { streamer: { discord: id, kind, by_id: true, ...(shown ? { name: shown } : {}) } };
}
/** Makes the account streamer of table n (0 to 3), or with discord null takes the streamer off it. */
function streamerSave(t, n, body) {
  return act("PUT", T(t.id) + "/streams/" + n, body);
}
/** Puts a set on stream; it leaves the queue when it was in it. */
function streamOnAir(t, setId) {
  const s = streamOf(t);
  return streamSave(t, { set: setId, queue: s.queue.filter((q) => q !== setId) });
}`;

export const STREAM_DESK = `${STREAM_LOGIC}
/** The signed-in organizer's overlay key and what their overlays show (GET /me/overlay), once loaded. */
let streamMine = null;
/** The link options picked, remembered in this browser only. */
let streamOptions = (() => { try { return { ...STREAM_DEFAULTS, ...JSON.parse(localStorage.getItem("desk.stream") || "{}") }; } catch { return { ...STREAM_DEFAULTS }; } })();
function streamRemember() { try { localStorage.setItem("desk.stream", JSON.stringify(streamOptions)); } catch {} }
/** The Stream tab of tournament t; name(entry) draws a player. */
function streamPanel(t, name) {
  const s = streamOf(t);
  const byId = new Map(t.sets.map((x) => [x.id, x]));
  const label = (x) => esc(x.round_label) + ": " + name(x.entries[0]) + " vs " + name(x.entries[1]);
  const plain = (x) => x.round_label + ": " + (x.entries.map((e) => (e ? (t.entrants.find((p) => p.ember_id === e)?.name ?? e) : "TBD")).join(" vs "));
  const sets = streamCandidates(t);
  // A replay sent from the game's hub is shown by its set; the desk keeps it but does not add replays.
  const replayLabel = (q) => { const r = streamReplay(q); const x = r && byId.get(r.set); return "Replay: " + (x ? label(x) : esc(r ? r.set : q)) + (r && r.game ? " (G" + r.game + ")" : ""); };
  const now = s.set && !streamReplay(s.set) ? byId.get(s.set) : null;
  const onAir = '<section><h3>On stream</h3>'
    + (s.set && streamReplay(s.set) ? '<p class="row"><span class="tag live">On stream</span><span class="grow">' + replayLabel(s.set) + '</span><button data-stream-clear>Take off stream</button></p>'
      : now ? '<p class="row"><span class="tag live">On stream</span><span class="grow">' + label(now) + (now.status === "decided" ? ' <span class="note">(done)</span>' : "") + '</span><button data-stream-clear>Take off stream</button></p>'
      : '<p class="note">No set picked: the overlays follow the first live set.</p>')
    + (sets.length ? '<ul>' + sets.filter((x) => x.id !== s.set).slice(0, 12).map((x) => '<li class="row"><span class="grow">' + label(x) + ' ' + (x.underway ? '<span class="tag live">Playing</span>' : '<span class="note">waiting</span>') + '</span>'
      + '<button class="primary" data-stream-on="' + esc(x.id) + '">On stream</button>' + (s.queue.includes(x.id) || s.queue.length >= STREAM_QUEUE_MAX ? "" : '<button data-stream-queue="' + esc(x.id) + '">Queue</button>') + '</li>').join("") + '</ul>'
      : '<p class="note">No sets to play yet. They show here once the bracket starts.</p>') + '</section>';
  const queue = '<section><h3>Stream queue</h3><p class="note">Shown on the Up next overlay after the stream set, at most ' + STREAM_QUEUE_MAX + '. A set leaves the queue when you put it on stream.</p>'
    + (s.queue.length ? '<ol>' + s.queue.map((q, i) => { if (streamReplay(q)) return '<li class="row"><span class="grow">' + replayLabel(q) + '</span><button class="danger" data-stream-drop="' + i + '">Remove</button></li>';
      const x = byId.get(q); return '<li class="row"><span class="grow">' + (x ? label(x) : esc(q)) + '</span>'
      + (i > 0 ? '<button data-stream-up="' + i + '" aria-label="Move ' + esc(x ? plain(x) : q) + ' up">↑</button>' : "") + (i < s.queue.length - 1 ? '<button data-stream-down="' + i + '" aria-label="Move ' + esc(x ? plain(x) : q) + ' down">↓</button>' : "")
      + '<button class="primary" data-stream-on="' + esc(q) + '">On stream</button><button class="danger" data-stream-drop="' + i + '">Remove</button></li>'; }).join("") + '</ol>'
      : '<p class="note">Empty. Press Queue on a set above.</p>') + '</section>';
  const casterInputs = [0, 1, 2, 3].map((i) => '<input name="caster" maxlength="40" aria-label="Caster ' + (i + 1) + '" value="' + esc(s.casters[i] ?? "") + '">').join("");
  const watch = '<label>Watch link <input name="watch" type="url" maxlength="200" placeholder="https://twitch.tv/yourchannel" value="' + esc(s.url ?? "") + '"></label><p class="note">When a set goes on stream, Discord calls its players and posts this link with the casters.</p>';
  const casters = '<form id="stream-casters"><h3>Casters</h3><p class="note">Up to ' + STREAM_CASTERS_MAX + ' names as they want them on screen, shown on the overlays.</p><div class="row">' + casterInputs + '</div>' + watch + '<p class="actions"><button class="primary">Save casters and link</button></p></form>';
  return onAir + streamDirectorPanel(t, s) + queue + casters + streamersPanel(t) + streamGuide(t);
}
/** People in the tournament room per event, once read for the streamer pick. */
const streamPresent = {};
/** Who runs each table, and a pick of the people the event knows to add one: no sign-up and no visit to the hub needed. */
function streamersPanel(t) {
  const tables = streamerTables(t);
  const free = streamerFreeTable(t);
  const kindName = (kind) => (STREAMER_KINDS.find(([value]) => value === kind) || ["", kind])[1];
  const rows = tables.filter((each) => each.streamer).map((each) => '<li class="row"><span class="grow">Table ' + each.table + ': <b>' + esc(each.streamer.name) + '</b> <span class="note">' + esc(kindName(each.streamer.kind)) + '</span></span>'
    + '<button class="danger" data-streamer-remove="' + each.n + '">Remove</button></li>').join("");
  const people = streamPeople(t, streamPresent[t.id]);
  const shown = (p) => (p.name || "Discord account …" + p.discord.slice(-4)) + " (" + p.why + ")";
  return '<section id="stream-streamers"><h3>Streamers</h3><p class="note">A streamer runs a table from the game: its queue, Go now, the watch link and the overlay. They need not be an entrant and need not have opened the room. Only the people here and your own entrants may open the tournament room in the game.</p>'
    + (rows ? '<ul>' + rows + '</ul>' : '<p class="note">No streamers yet: table 1 is yours.</p>')
    + (free === null ? '<p class="note">All four tables have a streamer. Remove one to add another.</p>'
      : '<form id="streamer-add" class="stack"><h3>Add a streamer</h3>'
        + '<label>Person <select name="who"><option value="">Pick someone</option>' + people.map((p) => '<option value="' + esc(p.discord) + '" data-name="' + esc(p.name || "") + '">' + esc(shown(p)) + '</option>').join("") + '</select></label>'
        + '<p class="note">Your entrants, the people in the tournament room in the game now, and your co-organizers. Someone not listed: ask them to open the tournament room once, then <button type="button" class="ghost" data-streamer-people>look again</button>.</p>'
        + '<div class="row"><label>Kind <select name="kind">' + STREAMER_KINDS.map(([value, label]) => '<option value="' + value + '">' + esc(label) + '</option>').join("") + '</select></label>'
        + '<label>Table <select name="table">' + tables.filter((each) => !each.streamer).map((each) => '<option value="' + each.n + '"' + (each.n === free ? " selected" : "") + '>Table ' + each.table + '</option>').join("") + '</select></label></div>'
        + '<p class="note">Plays and streams is for an entrant who plays at the table. A stream-only helper or a second account for a station PC takes Streams only.</p>'
        + '<details><summary>Add by Discord user ID instead</summary><p class="note">For an account the event does not know yet, such as a station PC\\'s second account.</p>'
        + '<label>Discord user ID <input name="discord" inputmode="numeric" autocomplete="off" size="22" placeholder="123456789012345678"></label>'
        + '<label>Name to show <input name="name" maxlength="40" placeholder="Optional; the ID is shown without one"></label></details>'
        + '<p class="actions"><button class="primary">Add streamer</button></p></form>')
    + '</section>';
}
/** The overlays through a set: Auto or Manual, a pin until the set on stream ends, and plates kept off. */
function streamDirectorPanel(t, s) {
  const d = streamDirector(s);
  const kinds = STREAM_KINDS.filter(([kind]) => kind !== "dock");
  const mode = (value, label, note) => '<label><input type="radio" name="director-mode" value="' + value + '"' + (d.mode === value ? " checked" : "") + '> <b>' + label + '</b> <span class="note">' + note + '</span></label>';
  const pinned = d.pin ? kinds.find(([kind]) => kind === d.pin) : null;
  return '<section id="stream-director"><h3>Overlays through a set</h3>'
    + '<fieldset class="choice">' + mode("auto", "Auto", "each overlay shows itself when it fits: player cards and the bracket before a set, the scoreboard alone in a game, the games so far between games, the result when it ends, the podium at the end") + mode("manual", "Manual", "every overlay always shows; you switch them in OBS") + '</fieldset>'
    + '<p class="row"><label>Pin <select id="director-pin"><option value="">Nothing pinned</option>' + kinds.map(([kind, title]) => '<option value="' + kind + '"' + (d.pin === kind ? " selected" : "") + '>' + esc(title) + ' only</option>').join("") + '</select></label>'
    + '<span class="note">' + (pinned ? "Showing " + esc(pinned[1]) + " alone until the set on stream ends." : "A pin shows one overlay alone until the set on stream ends.") + '</span></p>'
    + '<div class="row"><span class="note">Keep off in Auto:</span>' + kinds.map(([kind, title]) => '<label><input type="checkbox" data-director-hide="' + kind + '"' + (d.hidden.includes(kind) ? " checked" : "") + '> ' + esc(title) + '</label>').join("") + '</div>'
    + '<p class="note">Add every overlay below to your scene once and leave them on in OBS; Auto fades each in and out. With Switch scenes on, the Scoreboard also switches OBS to Game in a game, Intermission between sets and Podium at the end.</p></section>';
}
/** The setup guide: options that rebuild the links, the links with Copy buttons, the layout and the dock. */
function streamGuide(t) {
  const o = streamOptions;
  const select = (key, label, options) => '<label>' + label + ' <select data-stream-opt="' + key + '">' + options.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(o[key]) === v ? " selected" : "") + '>' + esc(l) + '</option>').join("") + '</select></label>';
  const check = (key, label) => '<label><input type="checkbox" data-stream-opt="' + key + '"' + (o[key] ? " checked" : "") + '> ' + label + '</label>';
  // The organizer's own links follow their event; this event's links stay for one-off use.
  const target = streamMine ? { follow: streamMine.key } : t.id;
  const table = streamTable(t);
  const row = (kind, title, note, id = target, prefix = "") => '<li class="row"><span class="grow"><b>' + esc(title) + '</b> <span class="note">' + esc(note) + '</span><br><input readonly class="stream-link" id="stream-link-' + prefix + kind + '" value="' + esc(streamLink(location.origin, id, kind, { ...o, stream: table })) + '" aria-label="' + esc(title) + ' link"></span><button data-stream-copy="' + prefix + kind + '">Copy</button></li>';
  const pinnedHere = streamMine && streamMine.pinned === t.id;
  const follows = streamMine ? '<div class="panel" style="background: var(--deep)"><p><b>Set these once in OBS.</b> These links are yours and not tied to one event: they show the event you pin here, else your live event, else nothing. Switching events needs no change in OBS.</p>'
    + '<p class="row"><span class="grow note">Your overlays now show: ' + (streamMine.showing ? '<b>' + esc(streamMine.showing.title) + '</b>' : "nothing (no live event)") + '</span>'
    + (pinnedHere ? '<button data-stream-pin="">Follow my live event</button>' : '<button class="primary" data-stream-pin="' + esc(t.id) + '">Show this event</button>')
    + '<button class="danger" data-stream-rotate>New links</button></p><p class="note">New links stop the old ones, for when a link got out. Then paste the new ones in OBS.</p></div>' : '<p class="note">Loading your own overlay links…</p>';
  const big = t.format === "swiss" || t.format === "round_robin" ? "Standings" : "Bracket";
  return '<section id="stream-guide"><h3>Set up OBS</h3>'
    + '<p class="note">Every link is public and shows only what the public bracket page shows. Add to OBS below puts them into OBS for you; by hand, paste one as the URL of an OBS Browser Source: Sources, +, Browser, width 1920, height 1080, background transparent.</p>'
    + '<div class="row">' + obsTableSelect(t, "data-stream-table", table) + select("theme", "Look", STREAM_THEMES) + select("lang", "Language", STREAM_LANGS) + select("scale", "Size", STREAM_SCALES.map((v) => [v, Math.round(Number(v) * 100) + "%"])) + '</div>'
    + '<div class="row">' + check("motion", "Reduce motion") + check("chroma", "Green background (for a chroma key instead of transparency)") + check("safe", "Keep the scoreboard 2.5% in from the edges (for a TV or capture that crops them)") + '</div>'
    + '<div class="row">' + check("scenes", "Switch scenes: Game in a game, Intermission between sets, Podium at the end") + check("clip", "Save the replay buffer on an upset") + '</div>'
    + (o.scenes || o.clip ? '<p class="note">On the Scoreboard source, set Page permissions to ' + (o.scenes ? '"Advanced access to OBS" and name your scenes \' + STREAM_SCENES.live + \', \' + STREAM_SCENES.break + \' and \' + STREAM_SCENES.end : '"Basic access to OBS"') + (o.clip ? ', and turn on the replay buffer (Settings, Output, Replay Buffer)' : "") + '. Only the Scoreboard link carries these, so they happen once.</p>' : "")
    + follows
    + obsDeskAdd(t)
    // Your own links serve every event, so every kind; this event's only the kinds its format has.
    + '<ul>' + (streamMine ? STREAM_KINDS : streamKinds(t)).map(([kind, title, note]) => row(kind, title, note)).join("") + '</ul>'
    + (streamMine ? '<details><summary>Links for this event only</summary><p class="note">They always show ' + esc(t.title) + ', whatever you pin.</p><ul>' + streamKinds(t).map(([kind, title, note]) => row(kind, title, note, t.id, "event-")).join("") + '</ul></details>' : "")
    + '<h3>Recommended layout</h3><ol class="note">'
    + '<li>Scene "Game": a Game Capture of SSFIV.exe on the stream PC, which watches the stream set in Ember as a spectator. Above it the Scoreboard and the Ticker.</li>'
    + '<li>Scene "Intermission": the ' + big + ' with Up next on top.</li>'
    + '<li>Three Browser Sources in all (Scoreboard, Up next, ' + big + '), each 1920x1080; add the Podium for the end.</li></ol>'
    + '<h3>Caster dock</h3><p class="note">The stream queue and the next set beside OBS. In OBS: Docks, Custom Browser Docks, give it a name, paste this link, Apply.</p>'
    + '<p class="note">OBS has no way to add a dock from a page, so this one stays a link to paste.</p>'
    + '<ul>' + row("dock", "Dock", "For OBS's Custom Browser Docks.") + '</ul><p id="stream-copied" role="status" class="note"></p>' + obsDeskPair(t) + '</section>';
}
/** Binds the Stream tab's buttons; again() redraws the tournament. */
function streamHandlers(t, again) {
  const s = streamOf(t);
  const save = (change) => streamSave(t, change).then(again, () => {});
  for (const b of document.querySelectorAll("[data-stream-on]")) b.onclick = () => streamOnAir(t, b.dataset.streamOn).then(again, () => {});
  if (document.querySelector("[data-stream-clear]")) document.querySelector("[data-stream-clear]").onclick = () => save({ set: null });
  for (const b of document.querySelectorAll("[data-stream-queue]")) b.onclick = () => save({ queue: [...s.queue, b.dataset.streamQueue] });
  for (const b of document.querySelectorAll("[data-stream-up]")) b.onclick = () => save({ queue: streamMove(s.queue, Number(b.dataset.streamUp), -1) });
  for (const b of document.querySelectorAll("[data-stream-down]")) b.onclick = () => save({ queue: streamMove(s.queue, Number(b.dataset.streamDown), 1) });
  for (const b of document.querySelectorAll("[data-stream-drop]")) b.onclick = () => save({ queue: s.queue.filter((_, i) => i !== Number(b.dataset.streamDrop)) });
  const director = (change) => { const d = streamDirector(s); save({ overlay: { mode: d.mode, pin: d.pin, hidden: d.hidden, ...change } }); };
  for (const r of document.querySelectorAll("input[name=director-mode]")) r.onchange = () => director({ mode: r.value });
  if ($("director-pin")) $("director-pin").onchange = () => director({ pin: $("director-pin").value || null });
  for (const c of document.querySelectorAll("[data-director-hide]")) c.onchange = () => {
    const kind = c.dataset.directorHide;
    const hidden = streamDirector(s).hidden.filter((each) => each !== kind);
    director({ hidden: c.checked ? [...hidden, kind] : hidden });
  };
  const adding = $("streamer-add");
  if (adding) adding.onsubmit = (e) => {
    e.preventDefault();
    const picked = adding.who.selectedOptions[0];
    let body;
    try {
      if (adding.discord.value.trim()) body = streamerBody(adding.discord.value, adding.name.value, adding.kind.value);
      else if (picked && picked.value) body = streamerBody(picked.value, picked.dataset.name, adding.kind.value);
      else throw new Error("Pick someone, or add them by Discord user ID.");
    } catch (err) { $("error").textContent = err.message; return; }
    streamerSave(t, Number(adding.table.value), body).then(again, () => {});
  };
  const people = () => api("GET", T(t.id) + "/hub/people").then((answer) => { streamPresent[t.id] = answer.present; const panel = $("stream-streamers"); if (panel) { panel.outerHTML = streamersPanel(t); streamHandlers(t, again); } }, () => {});
  if (adding && !streamPresent[t.id]) { streamPresent[t.id] = []; people(); }
  const looking = document.querySelector("[data-streamer-people]");
  if (looking) looking.onclick = people;
  for (const b of document.querySelectorAll("[data-streamer-remove]")) b.onclick = () => {
    const taken = streamerTables(t)[Number(b.dataset.streamerRemove)].streamer;
    if (confirm("Take " + (taken ? taken.name : "the streamer") + " off table " + (Number(b.dataset.streamerRemove) + 1) + "?" + (b.dataset.streamerRemove === "0" ? "" : " The table goes, and its queue moves to table 1."))) streamerSave(t, Number(b.dataset.streamerRemove), { streamer: null }).then(again, () => {});
  };
  const form = $("stream-casters");
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    let casters, url;
    try { casters = streamCasters([...form.querySelectorAll("input[name=caster]")].map((i) => i.value)); url = streamWatch(form.querySelector("input[name=watch]").value); } catch (err) { $("error").textContent = err.message; return; }
    save({ casters, url });
  };
  for (const el of document.querySelectorAll("[data-stream-opt]")) el.onchange = () => {
    streamOptions = { ...streamOptions, [el.dataset.streamOpt]: el.type === "checkbox" ? el.checked : el.value };
    streamRemember();
    const guide = $("stream-guide");
    guide.outerHTML = streamGuide(t);
    streamHandlers(t, again);
  };
  const redrawGuide = () => { const guide = $("stream-guide"); if (guide) { guide.outerHTML = streamGuide(t); streamHandlers(t, again); } };
  const mineAgain = (answer) => { streamMine = answer; redrawGuide(); };
  obsDeskHandlers(t, mineAgain, redrawGuide);
  if (!streamMine) api("GET", "/me/overlay").then(mineAgain, () => {});
  for (const b of document.querySelectorAll("[data-stream-pin]")) b.onclick = () => act("PUT", "/me/overlay", { pinned: b.dataset.streamPin || null }).then(mineAgain, () => {});
  const rotate = document.querySelector("[data-stream-rotate]");
  if (rotate) rotate.onclick = async () => {
    if (!confirm("Make new overlay links? The ones in OBS now stop working until you paste the new ones.")) return;
    act("POST", "/me/overlay/rotate", {}).then(mineAgain, () => {});
  };
  for (const b of document.querySelectorAll("[data-stream-copy]")) b.onclick = () => {
    const input = $("stream-link-" + b.dataset.streamCopy);
    const said = () => { $("stream-copied").textContent = "Copied the " + b.dataset.streamCopy + " link."; b.textContent = "Copied"; };
    if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(said, () => { input.select(); document.execCommand("copy"); said(); });
    else { input.select(); document.execCommand("copy"); said(); }
  };
}`;

export const STREAM_STYLE = `
.stream-link { width: 100%; margin-top: 4px; font-family: ui-monospace, monospace; font-size: 13px; }
`;
