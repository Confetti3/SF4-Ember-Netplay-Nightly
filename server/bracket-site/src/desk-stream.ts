// The desk's Stream tab: which set is on stream, a short queue after it and the
// casters' names, saved with PUT /tournaments/{id}/stream, and a setup guide
// with the overlay links for OBS, each copied with one click. Script only; it
// runs inside the desk page, with its `act`, `esc`, `$`, `T`, `bySet` and
// `current`; the one-click OBS parts are in desk-obs.ts. STREAM_LOGIC holds the parts that touch no page, so tests run them.
import { pageCopy, STREAM_DEFAULTS, STREAM_KINDS, STREAM_LANGS, STREAM_SCALES, STREAM_SCENES, STREAM_THEMES, streamKinds, streamLink } from "./overlay-links.ts";

// The link builders are the typed ones the site uses (overlay-links.ts), copied in as source text.
export const STREAM_LOGIC = `${pageCopy({ STREAM_KINDS, STREAM_LANGS, STREAM_THEMES, STREAM_SCALES })}
const STREAM_QUEUE_MAX = 12;
const STREAM_CASTERS_MAX = 4;
${pageCopy({ STREAM_DEFAULTS, STREAM_SCENES })}
${streamLink}
${streamKinds}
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
/** The body that makes someone from the pick (GET hub/people) streamer; the site checks and names them. */
function streamerPick(discord, kind) {
  if (!STREAMER_KINDS.some(([value]) => value === kind)) throw new Error("A streamer streams only, or plays and streams.");
  return { streamer: { discord: String(discord), kind } };
}
/** The body that adds a streamer by Discord ID, whether or not they are an entrant or have been in the hub: the "instead" fields only. */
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
/** The view of the Stream tab shown, whether every other set is listed, and the folds opened or closed by hand; kept while the desk is open. */
let streamView = "air", streamAll = false, streamFolds = {};
const STREAM_VIEWS = [["air", "On stream"], ["streamers", "Streamers"], ["obs", "OBS setup"]];
/** The other sets listed before Show all sets. */
const STREAM_FIRST = 6;
const streamMore = (who, buttons) => buttons ? '<details class="more"><summary class="button ghost" aria-label="More for ' + esc(who) + '">More</summary><div class="actions">' + buttons + '</div></details>' : "";
const pickChoices = (options) => '<option value="">' + (options ? "Choose…" : "Nobody to pick here") + '</option>' + options;
/** Someone from a list, which fills the form's own fields, or anyone by Discord user ID under Someone else; \`extra\`: the fields beside the ID. */
const pickSomeone = (options, label, extra = "") => '<label class="stack" style="flex: 1 1 220px; min-width: 0">' + label + ' <select name="pick"' + (options ? "" : " disabled") + '>' + pickChoices(options) + '</select></label>'
  + '<details class="more"' + (options ? "" : " open") + '><summary class="button ghost">Someone else</summary><div class="actions"><label class="stack" style="flex: 1 1 220px">Discord user ID <input name="discord" pattern="[0-9]{17,20}" inputmode="numeric" autocomplete="off" placeholder="In Discord: right-click them, Copy User ID"></label>' + extra + '</div></details>';
function bindPick(form) {
  const { pick, discord, name } = form.elements, own = form.querySelector(".more"), named = !!name?.required;
  // Only what is being used is required: a field folded away could not say what is missing.
  const need = () => { const typed = pick.disabled || (!pick.value && !!discord.value); pick.required = !typed; discord.required = typed; if (name) name.required = named && typed; };
  pick.onchange = () => { discord.value = pick.value; if (name) name.value = pick.value ? pick.selectedOptions[0].text.slice(0, name.maxLength) : ""; need(); };
  discord.oninput = () => { pick.value = ""; need(); };
  form.addEventListener("invalid", (e) => { if (own.contains(e.target)) own.open = true; }, true);
  need();
  return need;
}
/** The Stream tab of tournament t, one view of it shown; name(entry) draws a player. */
function streamPanel(t, name) {
  const s = streamOf(t);
  const byId = new Map(t.sets.map((x) => [x.id, x]));
  const label = (x) => esc(x.round_label) + ": " + name(x.entries[0]) + " vs " + name(x.entries[1]);
  const plain = (x) => x.round_label + ": " + (x.entries.map((e) => (e ? ((t.entrants.find((p) => p.ember_id === e) ?? (t.teams || []).find((x) => x.id === e))?.name ?? e) : "TBD")).join(" vs "));
  const sets = streamCandidates(t);
  // A replay sent from the game's hub is shown by its set; the desk keeps it but does not add replays.
  const replayLabel = (q) => { const r = streamReplay(q); const x = r && byId.get(r.set); return "Replay: " + (x ? label(x) : esc(r ? r.set : q)) + (r && r.game ? " (G" + r.game + ")" : ""); };
  const now = s.set && !streamReplay(s.set) ? byId.get(s.set) : null;
  const onAir = '<section class="panel"><h2>Now</h2>'
    + (s.set && streamReplay(s.set) ? '<p class="row"><span class="tag live">On stream</span><span class="grow">' + replayLabel(s.set) + '</span><button data-stream-clear>Take off stream</button></p>'
      : now ? '<p class="row"><span class="tag live">On stream</span><span class="grow">' + label(now) + (now.status === "decided" ? ' <span class="note">(done)</span>' : "") + '</span><button data-stream-clear>Take off stream</button></p>'
      : '<p class="note">No set picked: the overlays follow the first live set.</p>') + '</section>';
  const others = sets.filter((x) => x.id !== s.set);
  const up = s.queue.map((q) => byId.get(q)).find(Boolean) ?? others.find((x) => x.underway);
  const next = up ? '<section class="panel"><h2>Next</h2><p class="row"><span class="grow">' + label(up) + '</span><button class="primary" data-stream-on="' + esc(up.id) + '">Put on stream</button></p></section>' : "";
  const queue = '<section class="panel"><h2>Stream queue</h2><p class="note">Shown on the Up next overlay after the stream set, at most ' + STREAM_QUEUE_MAX + '. A set leaves the queue when you put it on stream.</p>'
    + (s.queue.length ? '<ol>' + s.queue.map((q, i) => { const drop = '<button class="danger" data-stream-drop="' + i + '">Remove</button>';
      if (streamReplay(q)) return '<li class="row"><span class="grow">' + (i + 1) + '. ' + replayLabel(q) + '</span>' + drop + '</li>';
      const x = byId.get(q), who = x ? plain(x) : q; return '<li class="row"><span class="grow">' + (i + 1) + '. ' + (x ? label(x) : esc(q)) + '</span><button data-stream-on="' + esc(q) + '">Put on stream</button>'
      + streamMore(who, (i > 0 ? '<button data-stream-up="' + i + '" aria-label="Move ' + esc(who) + ' up">Move up</button>' : "") + (i < s.queue.length - 1 ? '<button data-stream-down="' + i + '" aria-label="Move ' + esc(who) + ' down">Move down</button>' : "") + drop) + '</li>'; }).join("") + '</ol>'
      : '<p class="note">Empty. Press Queue on a set below.</p>') + '</section>';
  const on = (x) => '<button data-stream-on="' + esc(x.id) + '">Put on stream</button>';
  const list = '<section class="panel"><h2>Other sets</h2>'
    + (others.length ? '<ul>' + others.map((x, i) => '<li class="row"' + (i < STREAM_FIRST || streamAll ? "" : " hidden") + '><span class="grow">' + label(x) + ' ' + (x.underway ? '<span class="tag live">Playing</span>' : '<span class="note">' + (x.status === "open" ? "Ready to play" : "Waiting for players") + '</span>') + '</span>'
      + (s.queue.includes(x.id) || s.queue.length >= STREAM_QUEUE_MAX ? on(x) : '<button data-stream-queue="' + esc(x.id) + '">Queue</button>' + streamMore(plain(x), on(x))) + '</li>').join("") + '</ul>'
      + (others.length > STREAM_FIRST && !streamAll ? '<p class="actions"><button id="stream-all">Show all sets</button></p>' : "")
      : '<p class="note">' + (sets.length ? "No other set is left to play." : "No sets to play yet. They show here once the bracket starts.") + '</p>') + '</section>';
  const casterInputs = [0, 1, 2, 3].map((i) => '<input name="caster" maxlength="40" aria-label="Caster ' + (i + 1) + '" value="' + esc(s.casters[i] ?? "") + '">').join("");
  const watch = '<label>Watch link <input name="watch" type="url" maxlength="200" placeholder="https://twitch.tv/yourchannel" value="' + esc(s.url ?? "") + '"></label><p class="note">When a set goes on stream, Discord calls its players and posts this link with the casters.</p>';
  const casters = '<details class="panel" data-stream-fold="casters"' + (streamFolds.casters ?? !(s.casters.length || s.url) ? " open" : "") + '><summary><b>Casters and watch link</b> <span class="note">' + (s.casters.length ? esc(s.casters.join(", ")) : "no casters") + (s.url ? "" : ", no watch link") + '</span></summary>'
    + '<form id="stream-casters"><p class="note">Up to ' + STREAM_CASTERS_MAX + ' names as they want them on screen, shown on the overlays.</p><div class="row">' + casterInputs + '</div>' + watch + '<p class="actions"><button>Save</button></p></form></details>';
  const views = { air: onAir + next + queue + list + casters + streamDirectorPanel(t, s), streamers: streamersPanel(t), obs: streamGuide(t) };
  return '<div class="seg" role="group" aria-label="Stream" style="align-self: flex-start">' + STREAM_VIEWS.map(([key, title]) => '<button type="button" data-stream-show="' + key + '" aria-pressed="' + (key === streamView) + '">' + title + '</button>').join("") + '</div>'
    + STREAM_VIEWS.map(([key]) => '<div class="stream-view" data-stream-view="' + key + '"' + (key === streamView ? "" : " hidden") + '>' + views[key] + '</div>').join("");
}
/** Whom the site offers for the streamer pick per event (GET hub/people), once read. */
const streamPeople = {};
/** The pick's options: whom the site offers (an organizer it knows only by ID is named by it); until its answer, the entrants who stream no table. */
function streamPickOptions(t) {
  const streaming = streamerTables(t).map((each) => each.streamer?.discord);
  const people = streamPeople[t.id]?.length ? streamPeople[t.id] : (t.entrants || []).filter((e) => !streaming.includes(e.discord));
  const shown = (p) => (p.name && p.name !== p.discord ? p.name : "Discord account …" + p.discord.slice(-4)) + (p.why ? " (" + p.why + ")" : "");
  return people.map((p) => '<option value="' + esc(p.discord) + '">' + esc(shown(p)) + '</option>').join("");
}
/** Who runs each table, and a pick of the people the event knows to add one: no sign-up and no visit to the hub needed. */
function streamersPanel(t) {
  const tables = streamerTables(t);
  const free = streamerFreeTable(t);
  const kindName = (kind) => (STREAMER_KINDS.find(([value]) => value === kind) || ["", kind])[1];
  const rows = tables.filter((each) => each.streamer).map((each) => '<li class="row"><span class="grow">Table ' + each.table + ': <b>' + esc(each.streamer.name) + '</b> <span class="note">' + esc(kindName(each.streamer.kind)) + '</span></span>'
    + '<button class="danger" data-streamer-remove="' + each.n + '">Remove</button></li>').join("");
  return '<section class="panel" id="stream-streamers"><h2>Streamers</h2><p class="note">A streamer runs a table from the game: its queue, Go now, the watch link and the overlay. They need not be an entrant and need not have opened the room. Only the people here and your own entrants may open the tournament room in the game.</p>'
    + (rows ? '<ul>' + rows + '</ul>' : '<p class="note">No streamers yet: table 1 is yours.</p>')
    + (free === null ? '<p class="note">All four tables have a streamer. Remove one to add another.</p>'
      : '<form id="streamer-add"><h3>Add a streamer</h3>'
        + '<div class="row">' + pickSomeone(streamPickOptions(t), "Pick someone", '<label class="stack" style="flex: 1 1 200px">Name to show <input name="name" maxlength="40" placeholder="Optional; the ID is shown without one"></label>') + '</div>'
        + '<p class="note">Your entrants, the people in the tournament room in the game now, and your co-organizers. Someone not listed: ask them to open the tournament room once, then <button type="button" class="ghost" data-streamer-people>look again</button>, or give their Discord ID under Someone else.</p>'
        + '<div class="row"><label>Kind <select name="kind">' + STREAMER_KINDS.map(([value, label]) => '<option value="' + value + '">' + esc(label) + '</option>').join("") + '</select></label>'
        + '<label>Table <select name="table">' + tables.filter((each) => !each.streamer).map((each) => '<option value="' + each.n + '"' + (each.n === free ? " selected" : "") + '>Table ' + each.table + '</option>').join("") + '</select></label></div>'
        + '<p class="note">Plays and streams is for an entrant who plays at the table. A stream-only helper or a second account for a station PC takes Streams only.</p>'
        + '<p class="actions"><button class="primary">Add streamer</button></p></form>')
    + '</section>';
}
/** The overlays through a set: Auto or Manual, a pin until the set on stream ends, and plates kept off. */
function streamDirectorPanel(t, s) {
  const d = streamDirector(s);
  const kinds = STREAM_KINDS.filter(([kind]) => kind !== "dock");
  const mode = (value, label, note) => '<label><input type="radio" name="director-mode" value="' + value + '"' + (d.mode === value ? " checked" : "") + '> <b>' + label + '</b> <span class="note">' + note + '</span></label>';
  const pinned = d.pin ? kinds.find(([kind]) => kind === d.pin) : null;
  return '<details class="panel" id="stream-director" data-stream-fold="director"' + (streamFolds.director ? " open" : "") + '><summary><b>Overlays through a set</b> <span class="note">' + (d.mode === "auto" ? "Auto" : "Manual") + (pinned ? ", " + esc(pinned[1]) + " pinned" : "") + '</span></summary>'
    + '<fieldset class="choice">' + mode("auto", "Auto", "each overlay shows itself when it fits: player cards and the bracket before a set, the scoreboard alone in a game, the games so far between games, the result when it ends, the podium at the end") + mode("manual", "Manual", "every overlay always shows; you switch them in OBS") + '</fieldset>'
    + '<p class="row"><label>Pin <select id="director-pin"><option value="">Nothing pinned</option>' + kinds.map(([kind, title]) => '<option value="' + kind + '"' + (d.pin === kind ? " selected" : "") + '>' + esc(title) + ' only</option>').join("") + '</select></label>'
    + '<span class="note">' + (pinned ? "Showing " + esc(pinned[1]) + " alone until the set on stream ends." : "A pin shows one overlay alone until the set on stream ends.") + '</span></p>'
    + '<div class="row"><span class="note">Keep off in Auto:</span>' + kinds.map(([kind, title]) => '<label><input type="checkbox" data-director-hide="' + kind + '"' + (d.hidden.includes(kind) ? " checked" : "") + '> ' + esc(title) + '</label>').join("") + '</div>'
    + '<p class="note">Add every overlay of OBS setup to your scene once and leave them on in OBS; Auto fades each in and out. With Switch scenes on, the Scoreboard also switches OBS to Game in a game, Intermission between sets and Podium at the end.</p></details>';
}
/** OBS setup: Add to OBS first, the event shown, pairing another PC, and the links to paste folded away. */
function streamGuide(t) {
  const o = streamOptions;
  const select = (key, label, options) => '<label>' + label + ' <select data-stream-opt="' + key + '">' + options.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(o[key]) === v ? " selected" : "") + '>' + esc(l) + '</option>').join("") + '</select></label>';
  const check = (key, label) => '<label><input type="checkbox" data-stream-opt="' + key + '"' + (o[key] ? " checked" : "") + '> ' + label + '</label>';
  // The organizer's own links follow their event; this event's links stay for one-off use.
  const target = streamMine ? { follow: streamMine.key } : t.id;
  const table = streamTable(t);
  const row = (kind, title, note, id = target, prefix = "") => '<li class="row"><span class="grow"><b>' + esc(title) + '</b> <span class="note">' + esc(note) + '</span><br><input readonly class="stream-link" id="stream-link-' + prefix + kind + '" value="' + esc(streamLink(location.origin, id, kind, { ...o, stream: table })) + '" aria-label="' + esc(title) + ' link"></span><button data-stream-copy="' + prefix + kind + '">Copy</button></li>';
  const fold = (key, title, note, body) => ' data-stream-fold="' + key + '"' + (streamFolds[key] ? " open" : "") + '><summary><b>' + title + '</b> <span class="note">' + note + '</span></summary><div class="fold">' + body + '</div></details>';
  const options = '<details' + fold("look", "Look and options", "language, size, scene switching",
    '<div class="row">' + select("theme", "Look", STREAM_THEMES) + select("lang", "Language", STREAM_LANGS) + select("scale", "Size", STREAM_SCALES.map((v) => [v, Math.round(Number(v) * 100) + "%"])) + '</div>'
    + check("scenes", "Switch scenes: Game in a game, Intermission between sets, Podium at the end") + check("clip", "Save the replay buffer on an upset")
    + (o.clip ? '<p class="note">Turn on the replay buffer in OBS: Settings, Output, Replay Buffer.</p>' : "")
    + check("motion", "Reduce motion") + check("chroma", "Green background (for a chroma key instead of transparency)") + check("safe", "Keep the scoreboard 2.5% in from the edges (for a TV or capture that crops them)")
    + '<p class="note">After a change, press Add to OBS again.</p>');
  const follows = '<section class="panel"><h2>Event on your overlays</h2>' + (streamMine
    ? '<p class="row"><span class="grow">' + (streamMine.showing ? 'Showing <b>' + esc(streamMine.showing.title) + '</b>' : "Showing nothing: you have no live event") + '</span>'
      + (streamMine.pinned === t.id ? '<button data-stream-pin="">Follow my live event</button>' : '<button data-stream-pin="' + esc(t.id) + '">Show this event</button>') + '</p>'
      + '<p class="note">OBS is set up once. Your overlays show the event you pick here, else your live event, so a new event needs no change in OBS.</p>'
    : '<p class="note">Loading your own overlay links…</p>') + '</section>';
  const big = t.format === "swiss" || t.format === "round_robin" ? "Standings" : "Bracket";
  const byHand = '<details class="panel"' + fold("hand", "Set up by hand", "links to copy, the caster dock",
    '<ol class="steps"><li>Copy a link below and paste it as the URL of an OBS Browser Source: Sources, +, Browser, width 1920, height 1080, background transparent. Every link is public and shows only what the public bracket page shows.</li>'
    + '<li>Scene "Game": a Game Capture of SSFIV.exe on the stream PC, which watches the stream set in Ember as a spectator. Above it the Scoreboard and the Ticker.</li>'
    + '<li>Scene "Intermission": the ' + big + ' with Up next on top.</li>'
    + '<li>Scene "Podium": the Podium, for the end.</li></ol>'
    + (o.scenes || o.clip ? '<p class="note">On the Scoreboard source, set Page permissions to ' + (o.scenes ? '"Advanced access to OBS"' : '"Basic access to OBS"') + '. Only the Scoreboard link switches scenes and saves the replay buffer, so they happen once.</p>' : "")
    // Your own links serve every event, so every kind; this event's only the kinds its format has.
    + '<ul>' + (streamMine ? STREAM_KINDS : streamKinds(t)).filter(([kind]) => kind !== "dock").map(([kind, title, note]) => row(kind, title, note)).join("") + '</ul>'
    + (streamMine ? '<details><summary>Links for this event only</summary><p class="note">They always show ' + esc(t.title) + ', whatever you pick above.</p><ul>' + streamKinds(t).map(([kind, title, note]) => row(kind, title, note, t.id, "event-")).join("") + '</ul></details>' : "")
    + '<h3>Caster dock</h3><p class="note">The stream queue and the next set beside OBS. A page cannot add a dock, so paste this one: Docks, Custom Browser Docks, give it a name, paste the link, Apply.</p>'
    + '<ul>' + row("dock", "Dock", "For OBS's Custom Browser Docks.") + '</ul>'
    + (streamMine ? '<h3>A link got out?</h3><p class="row"><span class="grow note">New links stop the old ones. Then press Add to OBS again, or paste the new ones.</span><button class="danger" data-stream-rotate>New links</button></p>' : ""));
  return '<div class="stream-view" id="stream-guide">' + obsDeskAdd(t, obsTableSelect(t, table, "data-stream-table"), options) + follows + obsDeskPair(t) + byHand + '</div>';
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
  for (const b of document.querySelectorAll("[data-stream-show]")) b.onclick = () => {
    streamView = b.dataset.streamShow;
    for (const each of document.querySelectorAll("[data-stream-show]")) each.setAttribute("aria-pressed", each === b);
    for (const view of document.querySelectorAll("[data-stream-view]")) view.hidden = view.dataset.streamView !== streamView;
  };
  for (const fold of document.querySelectorAll("[data-stream-fold]")) fold.querySelector("summary").onclick = () => { streamFolds[fold.dataset.streamFold] = !fold.open; };
  if ($("stream-all")) $("stream-all").onclick = () => {
    streamAll = true;
    const list = $("stream-all").closest("section"), first = list.querySelector("li[hidden] button");
    for (const row of list.querySelectorAll("li[hidden]")) row.hidden = false;
    $("stream-all").parentElement.remove();
    first.focus();
  };
  const director = (change) => { const d = streamDirector(s); save({ overlay: { mode: d.mode, pin: d.pin, hidden: d.hidden, ...change } }); };
  for (const r of document.querySelectorAll("input[name=director-mode]")) r.onchange = () => director({ mode: r.value });
  if ($("director-pin")) $("director-pin").onchange = () => director({ pin: $("director-pin").value || null });
  for (const c of document.querySelectorAll("[data-director-hide]")) c.onchange = () => {
    const kind = c.dataset.directorHide;
    const hidden = streamDirector(s).hidden.filter((each) => each !== kind);
    director({ hidden: c.checked ? [...hidden, kind] : hidden });
  };
  const adding = $("streamer-add");
  const need = adding ? bindPick(adding) : null;
  if (adding) adding.onsubmit = (e) => {
    e.preventDefault();
    let body;
    try {
      // A pick goes without by_id, so the site checks it is someone it offers.
      if (adding.pick.value) body = streamerPick(adding.pick.value, adding.kind.value);
      else if (adding.discord.value.trim()) body = streamerBody(adding.discord.value, adding.name.value, adding.kind.value);
      else throw new Error("Pick someone, or give their Discord ID under Someone else.");
    } catch (err) { $("error").textContent = err.message; return; }
    // The one just added leaves the pick: read it again with the redraw.
    streamerSave(t, Number(adding.table.value), body).then(() => { delete streamPeople[t.id]; again(); }, () => {});
  };
  // Only the pick's options change, so nothing typed is lost and nothing else is bound again.
  const people = () => api("GET", T(t.id) + "/hub/people").then((answer) => {
    streamPeople[t.id] = answer.people;
    const form = $("streamer-add");
    if (!form) return;
    const was = form.pick.value, options = streamPickOptions(t);
    form.pick.innerHTML = pickChoices(options);
    form.pick.disabled = !options;
    form.pick.value = was;
    if (need) need();
  }, () => {});
  if (adding && !streamPeople[t.id]) { streamPeople[t.id] = []; people(); }
  const looking = document.querySelector("[data-streamer-people]");
  if (looking) looking.onclick = people;
  for (const b of document.querySelectorAll("[data-streamer-remove]")) b.onclick = () => {
    const taken = streamerTables(t)[Number(b.dataset.streamerRemove)].streamer;
    if (confirm("Take " + (taken ? taken.name : "the streamer") + " off table " + (Number(b.dataset.streamerRemove) + 1) + "?" + (b.dataset.streamerRemove === "0" ? "" : " The table goes, and its queue moves to table 1."))) streamerSave(t, Number(b.dataset.streamerRemove), { streamer: null }).then(() => { delete streamPeople[t.id]; again(); }, () => {});
  };
  const form = $("stream-casters");
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    let casters, url;
    try { casters = streamCasters([...form.querySelectorAll("input[name=caster]")].map((i) => i.value)); url = streamWatch(form.querySelector("input[name=watch]").value); } catch (err) { $("error").textContent = err.message; return; }
    delete streamFolds.casters;
    save({ casters, url });
  };
  for (const el of document.querySelectorAll("[data-stream-opt]")) el.onchange = () => {
    streamOptions = { ...streamOptions, [el.dataset.streamOpt]: el.type === "checkbox" ? el.checked : el.value };
    streamRemember();
    redrawGuide();
  };
  // A password typed and not used yet stays through the redraw.
  const redrawGuide = () => {
    const guide = $("stream-guide");
    if (!guide) return;
    const typed = $("obs-password").value, remember = $("obs-remember").checked;
    guide.outerHTML = streamGuide(t);
    $("obs-password").value = typed;
    $("obs-remember").checked = remember;
    streamHandlers(t, again);
  };
  const mineAgain = (answer) => { streamMine = answer; redrawGuide(); };
  obsDeskHandlers(t, mineAgain, redrawGuide);
  if (!streamMine) api("GET", "/me/overlay").then(mineAgain, () => {});
  for (const b of document.querySelectorAll("[data-stream-pin]")) b.onclick = () => act("PUT", "/me/overlay", { pinned: b.dataset.streamPin || null }).then(mineAgain, () => {});
  const rotate = document.querySelector("[data-stream-rotate]");
  if (rotate) rotate.onclick = async () => {
    if (!confirm("Make new overlay links? The ones in OBS now stop working until you press Add to OBS again or paste the new ones.")) return;
    act("POST", "/me/overlay/rotate", {}).then(mineAgain, () => {});
  };
  for (const b of document.querySelectorAll("[data-stream-copy]")) b.onclick = () => {
    const input = $("stream-link-" + b.dataset.streamCopy);
    const copied = () => { said("Copied the " + b.dataset.streamCopy.replace("event-", "") + " link."); b.textContent = "Copied"; };
    if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(copied, () => { input.select(); document.execCommand("copy"); copied(); });
    else { input.select(); document.execCommand("copy"); copied(); }
  };
}`;

export const STREAM_STYLE = `
.stream-link { width: 100%; margin-top: 4px; font-family: ui-monospace, monospace; font-size: 13px; }
.stream-view { display: flex; flex-direction: column; gap: 14px; }
.stream-view .fold, #obs-add { display: flex; flex-direction: column; gap: 12px; } .fold { padding-top: 10px; }
/* Nothing under a closed fold, and no gap for results not there yet. */
details.panel:not([open]) { gap: 0; } #obs-results:empty { margin-top: -12px; }
.steps { padding-left: 1.4em; list-style: decimal; } .stream-view .steps li { padding: 4px 0; border: 0; }
`;
