// The desk's league dashboard (`#league/{id}`, `#league/{id}/{season}`):
// the season's progress and numbers, its table with the finals line, what
// is coming, its series and rules, and closing it. Script only, run inside
// the desk page with its `api`, `esc`, `$`, `ask` and `ME`; `DASH_COMMON`
// holds what the three new screens share.

/** Styles and helpers the league, series and team screens share. */
export const DASH_COMMON = `
const DASH_CSS = '<style id="dash-css">'
  + '.dash { display: flex; flex-direction: column; gap: 20px; }'
  + '.dash .head { display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap; } .dash .head > div { flex: 1 1 320px; } .dash .head h1 { margin: 6px 0 0; font-size: 32px; }'
  + '.dash .kicker { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; } .dash .kicker span.note { font-size: 13px; color: var(--faint); }'
  + '.dash .panel { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }'
  + '.dash .panel.hot { border-color: var(--button-border); } .dash .panel h2 { margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px; flex: 1; }'
  + '.dash .bar { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 10px; } .dash .small { color: var(--faint); font-size: 12.5px; }'
  + '.dash .cols { display: flex; gap: 20px; flex-wrap: wrap; align-items: flex-start; } .dash .wide { flex: 999 1 560px; min-width: 0; } .dash .side { flex: 1 1 320px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }'
  + '.dash .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 14px; }'
  + '.dash .tile { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px 18px; display: flex; flex-direction: column; gap: 4px; } .dash .tile b { font-size: 26px; } .dash .tile span { color: var(--muted); font-size: 13px; }'
  + '.dash .track { height: 8px; background: var(--line); border-radius: 4px; } .dash .track i { display: block; height: 8px; background: var(--ember); border-radius: 4px; }'
  + '.dash table td.dim, .dash .dim { color: var(--muted); } .dash tr.cut { border-top: 2px dashed var(--button-border); }'
  + '.dash ul.plain { margin: 0; padding-left: 18px; list-style: disc; color: var(--muted); font-size: 14px; display: flex; flex-direction: column; gap: 4px; } .dash ul.plain li { background: none; border: 0; padding: 0; }'
  + '.dash .line { display: flex; gap: 10px; align-items: center; font-size: 14px; } .dash .line > .grow { flex: 1; min-width: 0; }'
  + '.dash .weeks { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }'
  + '.dash .wk { background: var(--deep); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; font-size: 14px; } .dash .wk.off { border-style: dashed; } .dash .wk .links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }'
  + '.dash .chart { display: flex; align-items: flex-end; gap: 6px; height: 70px; } .dash .chart i { flex: 1; background: var(--button-hover); border-radius: 3px; min-height: 3px; } .dash .chart i.last { background: var(--ember); }'
  + '.dash .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--faint); } .dash .dot.on { background: var(--success); }'
  + '.dash .mslot { display: flex; flex-direction: row; gap: 10px; align-items: center; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); }'
  + '.dash .av { width: 36px; height: 36px; border-radius: 8px; background: var(--button-hover); display: grid; place-items: center; font-weight: 600; flex: none; }'
  + '.dash .chip { min-height: 36px; padding: 6px 12px; border-radius: 999px; } .dash .chip[aria-pressed=true] { background: var(--ember-glow); border-color: var(--ember); color: var(--ivory); }'
  + '.dash .tag.good { color: var(--success); border-color: #3d5a3a; } .dash .tag.wait { color: var(--pending); border-color: #6e5a35; } .dash .tag.bad { color: var(--error); border-color: #7a3a33; } .dash .tag.ember { color: var(--ember-light); border-color: var(--button-border); }'
  + '.dash .results[hidden] { display: none; } .dash .results { background: var(--deep); border: 1px solid var(--border); border-radius: 8px; padding: 6px; display: flex; flex-direction: column; } .dash .results button { justify-content: flex-start; gap: 10px; background: none; border: 0; text-align: left; min-height: 40px; } .dash .results button:hover, .dash .results button:focus-visible { background: var(--ember-glow); }'
  + '.dash .logo { width: 64px; height: 64px; border-radius: 12px; background: var(--button-hover); display: grid; place-items: center; font-weight: 700; font-size: 18px; flex: none; }'
  + '@media (pointer: coarse), (max-width: 640px) { .dash .chip { min-height: 44px; } }'
  + '@media (max-width: 700px) { .dash .head h1 { font-size: 26px; } .dash .panel { padding: 14px; } .dash .narrow-off { display: none; } .dash .table > table:has(th:nth-child(6)) { min-width: 0; } }'
  + '</style>';
/** The dashboards' styles, once per page. */
const dashStyles = () => { if (!$("dash-css")) document.head.insertAdjacentHTML("beforeend", DASH_CSS); };
/** "Fri 12 Dec" and "20:00", in the organizer's own zone. */
const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "no date";
const clockTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"));
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
/** A dialog of fields; resolves to the form's values, or null when cancelled. */
function formDialog(title, text, fields, ok) {
  return new Promise((resolve) => {
    let d = $("dash-dialog");
    if (!d) { document.body.insertAdjacentHTML("beforeend", '<dialog id="dash-dialog"></dialog>'); d = $("dash-dialog"); }
    d.innerHTML = '<form method="dialog" style="display: flex; flex-direction: column; gap: 12px; min-width: min(520px, 86vw)"><h2 style="margin: 0; font-size: 18px">' + esc(title) + '</h2>' + (text ? '<p class="note">' + esc(text) + '</p>' : "") + fields
      + '<p class="actions" style="justify-content: flex-end"><button value="cancel" formnovalidate class="ghost">Cancel</button><button value="ok" class="primary">' + esc(ok || "Save") + '</button></p></form>';
    d.onclose = () => resolve(d.returnValue === "ok" ? d.querySelector("form") : null);
    d.returnValue = "";
    d.showModal();
  });
}
const STATE_TAG = { live: "live", sign_ups: "sign_ups", check_in: "check_in", planned: "planned", draft: "draft", cancelled: "cancelled", finished: "", archived: "" };
/** The new screens' hashes: a promise when the hash is one of theirs, else null. */
function dashRoute() {
  const hash = decodeURIComponent(location.hash.slice(1)).split("?")[0];
  let m;
  if ((m = /^league\\/([^/]+)(?:\\/([^/]+))?$/.exec(hash))) return leagueDash(m[1], m[2] ?? null);
  if ((m = /^series\\/([^/]+)$/.exec(hash))) return seriesDash(m[1]);
  if ((m = /^team\\/([^/]+)$/.exec(hash))) return teamPage(m[1]);
  return null;
}
`;

export const LEAGUE_DASH = `
async function leagueDash(id, seasonId) {
  // The desk routes #league/<id> and #league/<id>/<season> here as one path.
  if (seasonId === undefined && id.includes("/")) [id, seasonId] = id.split("/");
  dashStyles();
  const d = await api("GET", "/leagues/" + encodeURIComponent(id) + "/dashboard" + (seasonId ? "?season=" + encodeURIComponent(seasonId) : ""));
  const L = "/leagues/" + encodeURIComponent(id);
  const s = d.season;
  const others = d.league.organizers.filter((o) => o !== ME.discord).length;
  const runBy = d.league.organizers.includes(ME.discord) ? (others ? "You and " + plural(others, "other organizer") + " run it" : "You run it") : plural(d.league.organizers.length, "organizer") + " run it";
  const seasonPick = d.seasons.length ? '<label style="flex-direction: column; align-items: stretch; gap: 4px; font-size: 12px; color: var(--faint)">Season<select id="season-pick">' + d.seasons.map((x) => '<option value="' + esc(x.id) + '"' + (s && x.id === s.id ? " selected" : "") + '>' + esc(x.title) + (x.state === "running" ? " (now)" : x.state === "upcoming" ? " (planned)" : x.state === "closed" ? " (closed)" : "") + '</option>').join("") + '<option value="+">New season…</option></select></label>' : "";
  let html = '<div class="dash"><a class="button ghost back" href="#">← Desk</a>'
    + '<div class="head"><div><div class="kicker"><span class="tag good">League</span><span class="note">' + esc(runBy) + '</span></div><h1>' + esc(d.league.title) + '</h1></div>' + seasonPick
    + (s ? '<a class="button" href="/l/' + encodeURIComponent(id) + '/' + encodeURIComponent(s.id) + '">Season page</a>' : "")
    + '<a class="button primary" href="#create/tournament?league=' + encodeURIComponent(id) + (d.new_events ? "&season=" + encodeURIComponent(d.new_events) : "") + '">Add an event</a></div>';
  if (!s) {
    $("desk").innerHTML = html + '<section class="panel hot"><h2>No season yet</h2><p class="note">A season holds the points: events in its dates count for its table.</p><p><button class="primary" id="new-season">Add a season</button></p></section></div>';
    $("new-season").onclick = () => newSeason(id);
    return;
  }
  const p = d.progress;
  if (p) html += '<div class="panel" style="gap: 8px"><div class="bar" style="justify-content: space-between; font-size: 13px; color: var(--muted)"><span>' + esc(day(s.starts_at)) + '</span><strong style="color: var(--ivory)">' + (s.state === "upcoming" ? "Starts " + esc(day(s.starts_at)) : s.state === "running" ? "Week " + p.week + " of " + p.weeks + " · " + plural(p.days_left, "day") + " left" : s.state === "closed" ? "Closed" : "Ended, waiting to be closed") + '</strong><span>' + esc(day(s.ends_at)) + (s.finals ? ", then finals" : "") + '</span></div><div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(p.done * 100) + '"><i style="width: ' + Math.round(p.done * 100) + '%"></i></div></div>';
  const next = d.next;
  html += '<div class="tiles"><div class="tile"><b>' + d.tiles.events_counted + '</b><span>events counted</span></div><div class="tile"><b>' + d.tiles.players + '</b><span>players with points</span></div><div class="tile"><b>' + d.tiles.per_event + '</b><span>players per event</span></div>'
    + '<div class="tile"><b>' + (next && next.starts_at ? esc(new Date(next.starts_at).toLocaleDateString(undefined, { weekday: "short" }) + " " + clockTime(next.starts_at)) : "None") + '</b><span>' + (next ? "next: " + esc(next.title) : "nothing planned") + '</span></div></div>';
  // The table: the top 5, then the first one out of the finals under a dashed line.
  const q = d.finals?.qualify ?? null;
  const rows = d.standings;
  const shown = rows.slice(0, 5);
  const out = q !== null && q >= 5 && rows[q] ? rows[q] : null;
  const row = (r, i, cut) => '<tr' + (cut ? ' class="cut"' : "") + '><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td><td>' + r.points + '</td><td class="narrow-off">' + r.events + '</td><td class="narrow-off">' + r.won + '</td><td class="dim">' + (cut ? "first one out of the finals" : r.last.map(ordinal).join(" · ")) + '</td></tr>';
  const rule = [s.best_of ? "best " + s.best_of + " results count" : "every result counts", q ? "top " + q + " go to the finals" : ""].filter(Boolean).join(" · ");
  const table = rows.length ? '<div class="table"><table><thead><tr><th>#</th><th>Player</th><th>Points</th><th class="narrow-off">Events</th><th class="narrow-off">Won</th><th>Last 3</th></tr></thead><tbody>' + shown.map((r, i) => row(r, i, false)).join("") + (out ? row(out, q, true) : "") + '</tbody></table></div>' : '<p class="note">No points yet. Finished events in the season\\'s dates count here.</p>';
  const standingsCard = '<section class="panel wide"><div class="bar"><h2>Standings</h2><span class="small">' + esc(rule) + '</span></div>' + table
    + '<div class="bar"><a class="button ghost" href="/l/' + encodeURIComponent(id) + '/' + encodeURIComponent(s.id) + '">Full table</a>' + (s.state !== "closed" ? '<button id="adjust">Adjust points</button>' : "") + '</div></section>';
  const RUN_LABEL = { live: "Run", check_in: "Run" };
  const coming = '<section class="panel"><h2>Coming up</h2>' + (d.coming.length ? d.coming.map((t) => '<div class="line">' + tag(t.state) + '<span class="grow">' + esc(t.title) + (t.starts_at ? ' · ' + esc(day(t.starts_at)) : "") + '</span><a class="button" href="#' + encodeURIComponent(t.id) + '">' + (RUN_LABEL[t.state] ?? "Open") + '</a></div>').join("") : '<p class="note">Nothing planned in this league.</p>') + '</section>';
  const EVERY = { weekly: "weekly", biweekly: "every two weeks", monthly: "monthly" };
  const series = '<section class="panel"><h2>Series in this league</h2>' + d.series.map((x) => '<div class="line"><span class="grow">' + esc(x.title) + ' <span class="small">' + EVERY[x.every] + (x.tier ? ", " + esc(x.tier) + " tier" : "") + (x.paused ? ", paused" : "") + '</span></span><span class="dim">' + plural(x.events, "event") + '</span><a class="button" href="#series/' + encodeURIComponent(x.id) + '" aria-label="Open ' + esc(x.title) + '">Open</a></div>').join("")
    + '<a class="button" href="#create/series?league=' + encodeURIComponent(id) + '">New series in this league</a></section>';
  const pts = (table) => Object.entries(table).sort(([a], [b]) => (a === "*" ? 1e9 : Number(a)) - (b === "*" ? 1e9 : Number(b))).slice(0, 4).map(([, v]) => v).join(", ") + "…";
  const rules = '<section class="panel"><div class="bar"><h2>Season rules</h2>' + (s.state !== "closed" ? '<button id="edit-rules">Edit</button>' : "") + '</div><ul class="plain">'
    + '<li>' + [["Points", s.points], ...Object.entries(s.tiers ?? {})].map(([name, table]) => esc(name === "Points" ? "Every event" : name[0].toUpperCase() + name.slice(1)) + ": " + pts(table)).join(" · ") + '</li>'
    + '<li>' + (s.best_of ? "Best " + s.best_of + " results count" : "Every result counts") + '</li>'
    + '<li>' + (s.min_entrants ? "Events under " + s.min_entrants + " players give no points" : "Events of any size give points") + '</li>'
    + '<li>' + (d.finals ? "Finals: top " + d.finals.qualify + ", " + esc(d.finals.title ?? d.finals.tournament) + (d.finals.starts_at ? ", " + esc(day(d.finals.starts_at)) : "") : "No finals") + '</li></ul></section>';
  html += '<div class="cols">' + standingsCard + '<div class="side">' + coming + series + rules + '</div></div>';
  html += s.state === "closed" ? '<section class="panel"><span class="note">Closed ' + esc(day(s.closed_at)) + '. The table is frozen and its awards are given.</span></section>'
    : '<section class="panel hot" style="flex-direction: row; align-items: center; flex-wrap: wrap"><span class="note" style="flex: 1 1 320px">When the last event is done: close the season. The table freezes, awards go out' + (d.finals ? " and the top " + d.finals.qualify + " enter the finals" : "") + '.</span><button id="close-season"' + (d.closable ? "" : " disabled") + '>Close season' + (d.closable ? "" : " (after " + esc(day(s.ends_at)) + ")") + '</button></section>';
  $("desk").innerHTML = html + '</div>';
  const again = () => leagueDash(id, s.id);
  const S = L + "/seasons/" + encodeURIComponent(s.id);
  $("season-pick").onchange = (e) => { if (e.target.value === "+") newSeason(id); else location.hash = "league/" + encodeURIComponent(id) + "/" + encodeURIComponent(e.target.value); };
  if ($("close-season")) $("close-season").onclick = async () => {
    if (!confirm("Close " + s.title + "? Its table is frozen, its awards are given" + (d.finals ? " and its top players enter the finals" : "") + ". This cannot be undone.")) return;
    await api("POST", S + "/close"); again();
  };
  if ($("adjust")) $("adjust").onclick = async () => {
    const f = await formDialog("Adjust points", "Shown on the season's page with the reason.", '<label style="flex-direction: column; align-items: stretch">Player <select name="who">' + rows.map((r) => '<option value="' + esc(r.discord) + '">' + esc(r.name) + '</option>').join("") + '</select></label><label style="flex-direction: column; align-items: stretch">Points (negative takes away) <input name="points" type="number" min="-10000" max="10000" value="0" required></label><label style="flex-direction: column; align-items: stretch">Reason <input name="reason" maxlength="200" required></label>', "Adjust");
    if (!f) return;
    const r = rows.find((x) => x.discord === f.who.value);
    await api("POST", S + "/adjustments", { discord: r.discord, name: r.name, points: Number(f.points.value), reason: f.reason.value }); again();
  };
  if ($("edit-rules")) $("edit-rules").onclick = async () => {
    const table = (t) => Object.entries(t).map(([k, v]) => k + ":" + v).join(", ");
    const f = await formDialog("Season rules", "Changes count from now on for every event of the season.", '<label style="flex-direction: column; align-items: stretch">Title <input name="title" maxlength="100" required value="' + esc(s.title) + '"></label>'
      + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Starts <input name="starts_at" type="date" value="' + esc((s.starts_at ?? "").slice(0, 10)) + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Ends <input name="ends_at" type="date" value="' + esc((s.ends_at ?? "").slice(0, 10)) + '"></label></div>'
      + '<label style="flex-direction: column; align-items: stretch">Points by place <input name="points" required value="' + esc(table(s.points)) + '"><span class="small">place:points, … and *:points for everyone else</span></label>'
      + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Best results that count <input name="best_of" type="number" min="1" max="100" placeholder="all" value="' + (s.best_of ?? "") + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Smallest event that gives points <input name="min_entrants" type="number" min="2" max="1024" placeholder="any size" value="' + (s.min_entrants ?? "") + '"></label></div>'
      + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 2">Finals event ' + finalsPick(d) + '</label><label style="flex-direction: column; align-items: stretch; flex: 1">Top who qualify <input name="qualify" type="number" min="2" max="256" value="' + (s.finals?.qualify ?? 8) + '"></label></div>');
    if (!f) return;
    const points = Object.fromEntries(f.points.value.split(",").map((x) => x.split(":").map((y) => y.trim())).filter(([k, v]) => k && v).map(([k, v]) => [k, Number(v)]));
    await api("PATCH", S, { title: f.title.value, starts_at: f.starts_at.value ? f.starts_at.value + "T00:00:00Z" : null, ends_at: f.ends_at.value ? f.ends_at.value + "T00:00:00Z" : null, points, best_of: f.best_of.value ? Number(f.best_of.value) : null, min_entrants: f.min_entrants.value ? Number(f.min_entrants.value) : null, finals: f.finals.value ? { tournament: f.finals.value, qualify: Number(f.qualify.value) } : null });
    again();
  };
}
/** The season's finals, picked by title; the one set now stays in the list when it is not among the asker's events still to start. */
function finalsPick(d) {
  const now = d.season.finals?.tournament ?? "";
  const events = d.finals_choices.map((t) => [t.id, t.title]);
  if (now && !events.some(([id]) => id === now)) events.push([now, d.finals?.title ?? now]);
  return '<select name="finals"><option value="">None</option>' + events.map(([id, title]) => '<option value="' + esc(id) + '"' + (id === now ? " selected" : "") + '>' + esc(title) + '</option>').join("") + '</select>';
}
async function newSeason(league) {
  const f = await formDialog("New season", "Events that finish between its dates count for its table.", '<label style="flex-direction: column; align-items: stretch">Title <input name="title" maxlength="100" required placeholder="Spring 2027"></label>'
    + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Starts <input name="starts_at" type="date" required></label><label style="flex-direction: column; align-items: stretch; flex: 1">Ends <input name="ends_at" type="date" required></label></div>', "Add season");
  if (!f) { location.hash = "league/" + encodeURIComponent(league); return; }
  const id = (league + "-" + f.title.value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  await api("POST", "/leagues/" + encodeURIComponent(league) + "/seasons", { id, title: f.title.value, starts_at: f.starts_at.value + "T00:00:00Z", ends_at: f.ends_at.value + "T00:00:00Z" });
  location.hash = "league/" + encodeURIComponent(league) + "/" + encodeURIComponent(id);
}
`;
