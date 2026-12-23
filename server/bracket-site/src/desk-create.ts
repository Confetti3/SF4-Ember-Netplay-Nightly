// The desk's Create page (`/desk#create`, `#create/series`, `#create/league`):
// a tournament, a series or a league with its first season on one page, in
// five short groups, with the Discord announcement shown as it is typed.
// Names make the IDs; times are the organizer's own and sent as UTC. Script
// only; it runs inside the desk page, with its `api`, `esc`, `$`, `ZONE`,
// `two`, `owns` and `ME`.
export const CREATE_DESK = `
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const FORMAT_NAMES = { single: "Single elimination", double: "Double elimination", swiss: "Swiss", round_robin: "Round robin" };
const KINDS = [["tournament", "One tournament"], ["series", "Weekly or monthly series"], ["league", "League and season"]];
/** What the form holds; kept across redraws, so switching kind or format loses nothing typed. */
let draft = null;
function fresh(kind, league) {
  const start = new Date(Date.now() + 7 * 86400000); start.setHours(20, 0, 0, 0);
  const iso = (d) => d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
  const quarter = new Date(); const end = new Date(quarter.getTime() + 90 * 86400000);
  return { kind, title: "", league: league ?? "", season: "", format: "double", games_to_win: 2, rounds: "", pools: 1, cut: "8", cut_format: "double",
    when: localInput(start.toISOString()), every: "weekly", weekday: start.getDay(), day: Math.min(start.getDate(), 28), time: "20:00", first: iso(start), weeks_ahead: 4,
    size: 1, mode: "crew", cap: "", check_in: true, description: "", webhook: "", sign_ups_hours: 144, check_in_minutes: 30, tier: "", id: "",
    season_title: "", season_starts: iso(quarter), season_ends: iso(end), best_of: "" };
}
/** A name as a link: lower case letters, digits and dashes. */
const slug = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 56) || "event";
/** The organizer's day and time as the site's UTC weekday or day of month and HH:MM. */
function toUtc(d) { return { weekday: d.getUTCDay(), day: d.getUTCDate(), time: two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) }; }
function nextLocal(weekday, time) {
  const [h, m] = time.split(":").map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  while (d.getDay() !== Number(weekday) || d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
  return d;
}
function seriesWhen() {
  const [h, m] = draft.time.split(":").map(Number);
  if (draft.every === "monthly") { const d = new Date(); d.setMonth(d.getMonth() + 1, Number(draft.day)); d.setHours(h, m, 0, 0); return d; }
  if (draft.every === "biweekly") { const d = new Date(draft.first + "T00:00"); d.setHours(h, m, 0, 0); return d; }
  return nextLocal(draft.weekday, draft.time);
}
const radios = (name, options, value, label) => '<fieldset class="choice"><legend class="sr">' + label + '</legend>' + options.map(([v, text]) => '<label><input type="radio" name="' + name + '" value="' + esc(v) + '"' + (String(v) === String(value) ? " checked" : "") + '> ' + text + '</label>').join("") + '</fieldset>';
const cfield = (label, input, grow) => '<label class="stack" style="flex: ' + (grow ?? "1 1 160px") + '">' + label + ' ' + input + '</label>';
const step = (i, title) => '<h2><span class="step">' + i + '</span>' + title + '</h2>';
async function create(kind, query) {
  const league = new URLSearchParams(query || "").get("league");
  if (!draft || (kind && kind !== draft.kind)) draft = { ...fresh(kind || "tournament", league), ...(draft ? { title: draft.title, format: draft.format, games_to_win: draft.games_to_win, size: draft.size, cap: draft.cap, check_in: draft.check_in, description: draft.description } : {}), kind: kind || "tournament" };
  // A link from a league decides both: without a season, none of the league's can take an event, and another league's must not stay.
  if (league) { draft.league = league; draft.season = new URLSearchParams(query).get("season") ?? ""; }
  const { leagues } = await api("GET", "/leagues");
  const mine = leagues.filter(owns);
  draw(mine);
}
function draw(leagues) {
  const d = draft, group = d.format === "swiss" || d.format === "round_robin", teams = d.kind !== "league" && Number(d.size) > 1;
  const seasons = leagues.flatMap((l) => l.seasons.filter((s) => !s.closed_at).map((s) => [s.id, esc(l.title) + " · " + esc(s.title)]));
  const name = d.kind === "league"
    ? step(1, "Name") + '<div class="row wrap">' + cfield("League name", '<input name="title" required maxlength="100" placeholder="Ember League" value="' + esc(d.title) + '">', "3 1 260px") + cfield("First season", '<input name="season_title" required maxlength="100" placeholder="Winter 2026" value="' + esc(d.season_title) + '">', "2 1 200px") + '</div>'
    : step(1, "Name") + '<div class="row wrap">' + cfield("Title", '<input name="title" required maxlength="' + (d.kind === "series" ? 90 : 100) + '" placeholder="' + (d.kind === "series" ? "Friday Fights" : "Ember Winter Cup") + '" value="' + esc(d.title) + '">', "3 1 260px")
      + (d.kind === "series"
        ? cfield("League", '<select name="league"><option value="">None</option>' + leagues.map((l) => '<option value="' + esc(l.id) + '"' + (l.id === d.league ? " selected" : "") + '>' + esc(l.title) + '</option>').join("") + '</select>', "1 1 200px")
        : cfield("Counts for", '<select name="season"><option value="">No league</option>' + seasons.map(([id, label]) => '<option value="' + esc(id) + '"' + (id === d.season ? " selected" : "") + '>' + label + '</option>').join("") + '</select>', "1 1 220px")) + '</div>'
      + '<p class="faint small">' + (d.kind === "series" ? "Each event is named " + esc(d.title || "Friday Fights") + " #1, #2 and so on." : "") + '</p>';
  const format = d.kind === "league"
    ? step(2, "Points") + '<p class="note">Weekly events give 100, 70, 50, 30, 15, then 5 for taking part. Events under 4 players give no points. You change the table and add a bigger one for majors on the league page.</p>'
      + cfield("Count each player's best (results)", '<input name="best_of" type="number" min="1" max="100" placeholder="all" value="' + esc(d.best_of) + '">')
    : step(2, "Format") + radios("format", Object.entries(FORMAT_NAMES).filter(([v]) => !teams || v === "single" || v === "double"), d.format, "Format")
      + cfield("Every set first to", '<input name="games_to_win" type="number" min="1" max="10" value="' + d.games_to_win + '">', "0 0 160px")
      + (group ? '<div class="row wrap">' + (d.format === "swiss" ? cfield("Rounds", '<input name="rounds" type="number" min="1" max="20" placeholder="auto" value="' + esc(d.rounds) + '">') : cfield("Pools", '<input name="pools" type="number" min="1" max="16" value="' + d.pools + '">'))
        + cfield("Then the top", '<select name="cut">' + [["", "no bracket"], ["4", "4"], ["8", "8"], ["16", "16"], ["32", "32"]].map(([v, t]) => '<option value="' + v + '"' + (v === String(d.cut) ? " selected" : "") + '>' + t + '</option>').join("") + '</select>')
        + (d.cut ? cfield("in", '<select name="cut_format"><option value="double"' + (d.cut_format === "double" ? " selected" : "") + '>double elimination</option><option value="single"' + (d.cut_format === "single" ? " selected" : "") + '>single elimination</option></select>') : "") + '</div>' : "");
  const when = d.kind === "league"
    ? step(3, "When") + '<div class="row wrap">' + cfield("Season starts", '<input name="season_starts" type="date" value="' + esc(d.season_starts) + '">') + cfield("Ends", '<input name="season_ends" type="date" value="' + esc(d.season_ends) + '">') + '</div><p class="faint small">Events that finish between these dates count.</p>'
    : d.kind === "series"
      ? step(3, "When") + radios("every", [["weekly", "Every week"], ["biweekly", "Every 2 weeks"], ["monthly", "Monthly"]], d.every, "Repeat")
        + '<div class="row wrap">' + (d.every === "monthly" ? cfield("Day of the month", '<input name="day" type="number" min="1" max="28" value="' + d.day + '">') : d.every === "biweekly" ? cfield("First event", '<input name="first" type="date" value="' + esc(d.first) + '">') : cfield("Day", '<select name="weekday">' + DAY_NAMES.map((day, i) => '<option value="' + i + '"' + (i === Number(d.weekday) ? " selected" : "") + '>' + day + '</option>').join("") + '</select>'))
        + cfield("Time", '<input name="time" type="time" required value="' + esc(d.time) + '">') + cfield("Weeks ahead", '<input name="weeks_ahead" type="number" min="1" max="12" value="' + d.weeks_ahead + '">') + '</div>'
        + '<p class="faint small">Your time, ' + esc(ZONE) + '. Players see it in theirs. Sign-ups open ' + Math.round(d.sign_ups_hours / 24) + ' days before' + (d.check_in ? ', check-in ' + d.check_in_minutes + ' minutes before' : "") + '.</p>'
      : step(3, "When") + cfield("Starts", '<input name="when" type="datetime-local" value="' + esc(d.when) + '">', "1 1 100%") + '<p class="faint small">Your time, ' + esc(ZONE) + '. Players see it in theirs.</p>';
  const players = d.kind === "league" ? "" : '<section class="part">' + step(4, "Players")
    + radios("size", [[1, "1v1"], [2, "2v2"], [3, "3v3"], [5, "5v5"]].concat([1, 2, 3, 5].includes(Number(d.size)) ? [] : [[d.size, d.size + "v" + d.size]]), d.size, "Players a side")
    + (teams ? radios("mode", [["crew", "Crew battle (winner stays on)"], ["points", "Points (each player once)"]], d.mode, "Team format") + '<p class="faint small">Players sign up alone; captains form teams from them and set the order.</p>' : "")
    + '<div class="row wrap">' + cfield("Most players", '<input name="cap" type="number" min="2" max="1024" placeholder="any" value="' + esc(d.cap) + '">', "1 1 140px")
    + '<label style="flex: 1 1 200px"><input name="check_in" type="checkbox"' + (d.check_in ? " checked" : "") + '> Check-in before the start</label></div></section>';
  const rules = d.kind === "league" ? "" : '<section class="part">' + step(5, "Rules and Discord")
    + cfield("Rules", '<textarea name="description" rows="3" maxlength="4000" placeholder="Stages, timer, lag and disconnect rules">' + esc(d.description) + '</textarea>', "1 1 100%")
    + cfield("Discord channel webhook", '<input name="webhook" type="url" placeholder="optional: https://discord.com/api/webhooks/..." value="' + esc(d.webhook) + '">', "1 1 100%")
    + '<p class="faint small">Announcements always go to the Ember server. A webhook also posts them in your own channel: Server Settings, Integrations, Webhooks.</p></section>';
  const more = d.kind === "league" ? "" : '<details class="part wide"><summary>More: ' + (d.kind === "series" ? "sign-up and check-in times, " : "") + 'points tier, link name</summary><div class="row wrap" style="margin-top: 12px">'
    + (d.kind === "series" ? cfield("Sign-ups open (hours before)", '<input name="sign_ups_hours" type="number" min="1" max="720" value="' + d.sign_ups_hours + '">') + cfield("Check-in opens (minutes before)", '<input name="check_in_minutes" type="number" min="5" max="720" value="' + d.check_in_minutes + '">') : "")
    + cfield("Points tier", '<input name="tier" pattern="[A-Za-z0-9_-]{0,64}" placeholder="weekly" value="' + esc(d.tier) + '">') + cfield("Link name", '<input name="id" pattern="[a-z0-9-]{0,64}" placeholder="' + esc(slug(d.title || "event")) + '" value="' + esc(d.id) + '">') + '</div></details>';
  const label = { tournament: "Create and announce", series: "Create series", league: "Create league" }[d.kind];
  $("desk").innerHTML = '<a class="button ghost back" href="#">← Desk</a><div class="titlebar"><h1>Create</h1>' + radios("kind", KINDS, d.kind, "What to create") + '</div>'
    + '<form id="create" class="create" novalidate><div class="parts">'
    + '<section class="part wide">' + name + '</section><section class="part">' + format + '</section><section class="part">' + when + '</section>' + players + rules + more
    + '</div><aside class="side"><section class="part"><span class="eyebrow">' + (d.kind === "league" ? "Season" : "Discord announcement") + '</span><div id="preview" class="preview"></div></section>'
    + '<section class="part"><span class="eyebrow">Summary</span><ul id="summary" class="summary"></ul><button class="primary" id="go">' + label + '</button>'
    + (d.kind === "tournament" ? '<button type="button" id="draft">Save as draft</button>' : "") + '</section></aside></form>';
  const form = $("create");
  const read = () => { for (const el of form.elements) if (el.name && el.name !== "kind") draft[el.name] = el.type === "checkbox" ? el.checked : el.type === "radio" ? (el.checked ? el.value : draft[el.name]) : el.value; };
  form.oninput = () => { read(); preview(); };
  form.onchange = (e) => { read(); if (["format", "size", "every", "cut"].includes(e.target.name)) { if (Number(draft.size) > 1 && draft.format !== "single" && draft.format !== "double") draft.format = "double"; draw(leagues); } };
  for (const el of document.querySelectorAll("input[name=kind]")) el.onchange = () => { location.hash = el.value === "tournament" ? "create" : "create/" + el.value; };
  form.onsubmit = (e) => { e.preventDefault(); read(); submit(true).catch(() => {}); };
  if ($("draft")) $("draft").onclick = () => { read(); submit(false).catch(() => {}); };
  preview();
}
/** The announcement Discord would show, and what will be made. */
function preview() {
  const d = draft, teams = Number(d.size) > 1;
  const at = d.kind === "series" ? seriesWhen() : d.kind === "tournament" && d.when ? new Date(d.when) : null;
  const when = at ? at.toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
  const title = (d.title || (d.kind === "series" ? "Friday Fights" : "Your event")) + (d.kind === "series" ? " #1" : "");
  const format = FORMAT_NAMES[d.format] + (d.format === "swiss" || d.format === "round_robin" ? (d.cut ? ", top " + d.cut + " " + (d.cut_format === "double" ? "double" : "single") + " elimination" : "") : "");
  $("preview").innerHTML = d.kind === "league"
    ? '<b>' + esc(d.title || "Your league") + '</b> · ' + esc(d.season_title || "Season 1") + '<br><span class="note">' + esc(d.season_starts) + ' to ' + esc(d.season_ends) + (d.best_of ? ", best " + esc(d.best_of) + " results count" : ", every result counts") + '</span>'
    : '<b class="bot">Ember</b><br>' + esc(title) + ': Announced. ' + esc(format) + ', first to ' + esc(d.games_to_win) + '.' + (when ? ' Starts <span class="stamp">' + esc(when) + '</span>.' : "") + ' <span>' + location.host + '/t/' + esc(d.id || slug(title)) + '</span>';
  const every = d.every === "monthly" ? "Monthly on day " + d.day : (d.every === "biweekly" ? "Every 2 weeks, " : "Every ") + (d.every === "biweekly" ? "from " + d.first : DAY_NAMES[d.weekday]);
  const lines = d.kind === "league" ? ["A league page with the season table", "Add events or a series to it after"]
    : [d.kind === "series" ? every + " at " + d.time + ", " + d.weeks_ahead + " weeks made ahead" : when ? "Starts " + when : "No start time yet",
      (teams ? d.size + "v" + d.size + " teams, " + (d.mode === "crew" ? "crew battle" : "points") : "1v1") + (d.cap ? ", up to " + d.cap + " players" : "") + (d.check_in ? ", check-in on" : ""),
      d.kind === "series" ? (d.league ? "Counts for its league's season" : "Not in a league") : d.season ? "Counts for a league season" : "Not in a league",
      d.webhook ? "Also posts in your Discord channel" : "Posts in the Ember Discord"];
  $("summary").innerHTML = lines.map((line) => '<li>' + esc(line) + '</li>').join("");
}
/** POSTs under a free ID: the name's, then -2, -3 and so on when taken. */
async function made(path, body, base) {
  for (let i = 1; i <= 9; i++) {
    const id = i === 1 ? base : base + "-" + i;
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, id }) });
    const v = await r.json().catch(() => ({}));
    if (r.ok) return v;
    if (r.status !== 409 || draft.id) { $("error").textContent = v.error || "Failed (" + r.status + ")"; throw new Error(v.error); }
  }
  $("error").textContent = "That name is taken; choose a link name under More."; throw new Error("taken");
}
async function submit(announce) {
  const d = draft;
  if (!d.title.trim()) { $("error").textContent = "Give it a name."; return; }
  const base = d.id || slug(d.title);
  const teams = Number(d.size) > 1;
  const rule = d.format === "swiss" || d.format === "round_robin" ? { rounds: d.rounds ? Number(d.rounds) : null, pools: Number(d.pools) || 1, cut: d.cut ? Number(d.cut) : null, cut_format: d.cut_format } : undefined;
  const common = { games_to_win: Number(d.games_to_win), format: d.format, cap: d.cap ? Number(d.cap) : null, check_in: !!d.check_in, ...(rule ? { group_rule: rule } : {}), ...(teams ? { team: { size: Number(d.size), mode: d.mode } } : {}), ...(d.tier ? { tier: d.tier } : {}) };
  if (d.kind === "league") {
    const league = await made("/leagues", { title: d.title.trim() }, base);
    await api("POST", "/leagues/" + encodeURIComponent(league.id) + "/seasons", { id: league.id + "-" + slug(d.season_title || "season-1"), title: (d.season_title || "Season 1").trim(), starts_at: new Date(d.season_starts + "T00:00").toISOString(), ends_at: new Date(d.season_ends + "T23:59").toISOString(), ...(d.best_of ? { best_of: Number(d.best_of) } : {}) });
    draft = null; location.hash = "league/" + league.id; return;
  }
  if (d.kind === "series") {
    const at = toUtc(seriesWhen());
    const series = await made("/series", { title: d.title.trim(), league: d.league || null, every: d.every, ...(d.every === "monthly" ? { day: at.day } : { weekday: at.weekday }), time: at.time,
      ...(d.every === "biweekly" ? { first: seriesWhen().toISOString() } : {}), weeks_ahead: Number(d.weeks_ahead), sign_ups_hours: Number(d.sign_ups_hours), check_in_minutes: Number(d.check_in_minutes),
      template: { ...common, ...(d.description.trim() ? { description: d.description.trim() } : {}), ...(d.webhook ? { discord_webhook: d.webhook.trim() } : {}) } }, base);
    draft = null; location.hash = "series/" + series.id; return;
  }
  const t = await made("/tournaments", { title: d.title.trim(), ...common, starts_at: d.when ? new Date(d.when).toISOString() : null, season: d.season || null, ...(d.description.trim() ? { description: d.description.trim() } : {}), ...(d.webhook ? { discord_webhook: d.webhook.trim() } : {}) }, base);
  if (announce) await api("PUT", "/tournaments/" + encodeURIComponent(t.id) + "/state", { action: "plan" });
  draft = null; location.hash = t.id;
}
`;

export const CREATE_STYLE = `
.create { background: none; border: 0; padding: 0; display: flex; flex-direction: row; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
.create .parts { flex: 999 1 560px; min-width: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
.create .wide { grid-column: 1 / -1; }
.create .part { display: flex; flex-direction: column; gap: 12px; margin: 0; }
.create .part h2 { margin: 0; font-size: 15px; letter-spacing: 0; text-transform: none; color: var(--ivory); display: flex; align-items: center; gap: 8px; }
.create .step { width: 22px; height: 22px; border-radius: 50%; background: var(--button); color: var(--ember-light); font-size: 12px; display: inline-grid; place-items: center; }
.create .side { flex: 1 1 300px; display: flex; flex-direction: column; gap: 16px; position: sticky; top: 16px; }
.create .side button { align-self: stretch; }
.create label.stack { flex-direction: column; align-items: stretch; gap: 6px; color: var(--muted); font-size: 13px; }
.create .row.wrap { flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.create details summary { cursor: pointer; font-weight: 600; }
.preview { background: var(--deep); border-radius: 8px; padding: 12px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
.preview .bot { color: var(--ember-light); }
.preview .stamp { background: var(--line); border-radius: 4px; padding: 0 4px; }
.summary { margin: 0; padding-left: 18px; color: var(--muted); font-size: 14px; display: flex; flex-direction: column; gap: 4px; }
.summary li { display: list-item; background: none; border: 0; padding: 0; border-radius: 0; }
.titlebar fieldset.choice { margin: 0; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.small { font-size: 13px; }
`;
