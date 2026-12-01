// The desk's Leagues view (`/desk#leagues`): an organizer's series, leagues
// and seasons, and the teams they captain (docs/design/LEAGUES_SEASONS_TEAMS.md
// §7). Script only; it runs inside the desk page, with its `api`, `esc`, `$`
// and `ME`.
import { DASH_COMMON, LEAGUE_DASH } from "./desk-league.ts";
import { SERIES_DASH } from "./desk-series.ts";
import { TEAM_BUILDER } from "./desk-team.ts";

/** The league, series and team screens (the desk routes #league/, #series/ and #team/ to them), then the old Leagues view. */
export const LEAGUE_DESK = DASH_COMMON + LEAGUE_DASH + SERIES_DASH + TEAM_BUILDER + `
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const mine = (x) => ME.admin || (x.organizers || []).includes(ME.discord);
const field = (label, input) => '<label style="flex-direction: column; align-items: stretch">' + label + ' ' + input + '</label>';
async function leagues() {
  const [{ series }, { leagues }, { teams }] = await Promise.all([api("GET", "/series"), api("GET", "/leagues"), api("GET", "/teams")]);
  const schedule = (s) => (s.every === "monthly" ? "Monthly, day " + s.day : (s.every === "biweekly" ? "Every two weeks, " : "Weekly, ") + DAYS[s.weekday]) + " " + esc(s.time) + " UTC";
  const seriesCards = series.filter(mine).map((s) => '<div class="card" style="flex-direction: column; align-items: stretch; gap: 8px"><span class="row" style="justify-content: space-between">' + (s.paused ? '<span class="tag cancelled">Paused</span>' : '<span class="tag sign_ups">Running</span>') + '<a href="/s/' + esc(s.id) + '">Public page</a></span><strong>' + esc(s.title) + '</strong><span class="note">' + schedule(s) + ' · next #' + s.next_n + '</span>'
    + '<span class="actions"><button class="primary" data-next="' + esc(s.id) + '">Make next event</button><button data-pause="' + esc(s.id) + '" data-paused="' + !s.paused + '">' + (s.paused ? "Resume" : "Pause") + '</button></span></div>').join("");
  const seasonRow = (l, s) => '<li><a href="/l/' + esc(l.id) + '/' + esc(s.id) + '"><b>' + esc(s.title) + '</b></a> ' + (s.closed_at ? '<span class="tag">Closed</span>' : '<button data-close="' + esc(l.id) + '/' + esc(s.id) + '">Close season</button> <button data-adjust="' + esc(l.id) + '/' + esc(s.id) + '">Adjust points</button>') + '</li>';
  const leagueCards = leagues.filter(mine).map((l) => '<div class="card" style="flex-direction: column; align-items: stretch; gap: 8px"><strong>' + esc(l.title) + '</strong><ul>' + (l.seasons.map((s) => seasonRow(l, s)).join("") || '<li class="note">No season yet.</li>') + '</ul></div>').join("");
  const myTeams = teams.filter((t) => t.captain === ME.discord || ME.admin).map((t) => '<div class="card" style="flex-direction: column; align-items: stretch; gap: 8px"><span class="row" style="justify-content: space-between"><strong>' + (t.tag ? "[" + esc(t.tag) + "] " : "") + esc(t.name) + '</strong><a href="/team/' + esc(t.id) + '">Public page</a></span><span class="note">' + t.members.map((m) => esc(m.name) + (m.role === "sub" ? " (sub)" : "")).join(", ") + '</span><span class="note">Team ID for sign-ups: <code>' + esc(t.id) + '</code></span>'
    + '<form class="inline" data-member="' + esc(t.id) + '"><input name="discord" required pattern="\\\\d{17,20}" placeholder="Discord user ID"><input name="name" required maxlength="64" placeholder="Name"><select name="role"><option value="starter">Starter</option><option value="sub">Substitute</option></select><button>Add</button></form></div>').join("");
  $("desk").innerHTML = '<p><a href="#">← Your tournaments</a></p><div class="titlebar"><div><span class="eyebrow">Tournament desk</span><h1>Leagues, series and teams</h1></div></div>'
    + '<section><h3>Series</h3><p class="note">A series makes its next event by itself, a few days before it starts, and opens its sign-ups and check-in on time. You start the bracket.</p>' + (seriesCards ? '<div class="cards">' + seriesCards + '</div>' : "")
    + '<form id="new-series" class="inline">' + field("ID", '<input name="id" required pattern="[A-Za-z0-9_-]{1,64}" placeholder="friday">') + field("Title", '<input name="title" required maxlength="90" placeholder="Friday Fights">')
    + field("Day", '<select name="weekday">' + DAYS.map((d, i) => '<option value="' + i + '"' + (i === 5 ? " selected" : "") + '>' + d + '</option>').join("") + '</select>') + field("Time (UTC)", '<input name="time" required pattern="[0-2]\\\\d:[0-5]\\\\d" value="19:00">')
    + field("League (optional)", '<select name="league"><option value="">None</option>' + leagues.filter(mine).map((l) => '<option value="' + esc(l.id) + '">' + esc(l.title) + '</option>').join("") + '</select>')
    + field("First to", '<input name="games_to_win" type="number" min="1" max="10" value="2">') + '<button class="primary" style="align-self: flex-end">Create weekly series</button></form></section>'
    + '<section><h3>Leagues and seasons</h3>' + (leagueCards ? '<div class="cards">' + leagueCards + '</div>' : "")
    + '<form id="new-league" class="inline">' + field("ID", '<input name="id" required pattern="[A-Za-z0-9_-]{1,64}">') + field("Title", '<input name="title" required maxlength="100" placeholder="Ember League">') + '<button style="align-self: flex-end">Create league</button></form>'
    + '<form id="new-season" class="inline">' + field("League", '<select name="league">' + leagues.filter(mine).map((l) => '<option value="' + esc(l.id) + '">' + esc(l.title) + '</option>').join("") + '</select>') + field("Season ID", '<input name="id" required pattern="[A-Za-z0-9_-]{1,64}" placeholder="2027-q1">')
    + field("Title", '<input name="title" required maxlength="100" placeholder="Season 1">') + field("Starts", '<input name="starts_at" type="date">') + field("Ends", '<input name="ends_at" type="date">') + field("Best of", '<input name="best_of" type="number" min="1" max="100" placeholder="all">') + '<button style="align-self: flex-end">Add season</button></form></section>'
    + '<section><h3>Your teams</h3><p class="note">Make a team, add its players, then enter it in a team event from that event\\'s Entrants tab.</p>' + (myTeams ? '<div class="cards">' + myTeams + '</div>' : "")
    + '<form id="new-team" class="inline">' + field("Team name", '<input name="name" required maxlength="40">') + field("Tag", '<input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}" placeholder="EMB">') + '<button style="align-self: flex-end">Create team</button></form></section>';
  const again = () => leagues();
  $("new-series").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api("POST", "/series", { id: f.id.value, title: f.title.value, every: "weekly", weekday: Number(f.weekday.value), time: f.time.value, league: f.league.value || null, template: { games_to_win: Number(f.games_to_win.value) } }); again(); };
  $("new-league").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/leagues", { id: e.target.id.value, title: e.target.title.value }); again(); };
  $("new-season").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api("POST", "/leagues/" + encodeURIComponent(f.league.value) + "/seasons", { id: f.id.value, title: f.title.value, ...(f.starts_at.value ? { starts_at: f.starts_at.value + "T00:00:00Z" } : {}), ...(f.ends_at.value ? { ends_at: f.ends_at.value + "T00:00:00Z" } : {}), best_of: f.best_of.value ? Number(f.best_of.value) : null }); again(); };
  $("new-team").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/teams", { name: e.target.name.value, ...(e.target.tag.value ? { tag: e.target.tag.value } : {}) }); again(); };
  for (const b of document.querySelectorAll("[data-next]")) b.onclick = async () => { const t = await api("POST", "/series/" + encodeURIComponent(b.dataset.next) + "/next"); location.hash = t.id; };
  for (const b of document.querySelectorAll("[data-pause]")) b.onclick = async () => { await api("PATCH", "/series/" + encodeURIComponent(b.dataset.pause), { paused: b.dataset.paused === "true" }); again(); };
  for (const b of document.querySelectorAll("[data-close]")) b.onclick = async () => {
    if (!confirm("Close this season? Its table is frozen, its awards are given and its top players enter the finals. This cannot be undone.")) return;
    await api("POST", "/leagues/" + b.dataset.close.split("/").map(encodeURIComponent).join("/seasons/") + "/close"); again();
  };
  for (const b of document.querySelectorAll("[data-adjust]")) b.onclick = async () => {
    const extra = '<div class="row">' + field("Discord user ID", '<input id="adj-discord" pattern="\\\\d{17,20}">') + field("Name", '<input id="adj-name" maxlength="64">') + field("Points", '<input id="adj-points" type="number" min="-10000" max="10000" value="0">') + '</div>';
    const why = await ask("Adjust points", "Shown on the season's page with the reason.", true, "Adjust", extra);
    if (why === null) return;
    await api("POST", "/leagues/" + b.dataset.adjust.split("/").map(encodeURIComponent).join("/seasons/") + "/adjustments", { discord: $("adj-discord").value, name: $("adj-name").value, points: Number($("adj-points").value), reason: why }); again();
  };
  for (const f of document.querySelectorAll("[data-member]")) f.onsubmit = async (e) => { e.preventDefault(); await api("POST", "/teams/" + encodeURIComponent(f.dataset.member) + "/members", { discord: f.discord.value, name: f.name.value, role: f.role.value }); again(); };
}`;

/** The team parts of one tournament on the desk: the setting, entering a team, and beginning ties. */
export const TEAM_DESK = `
const FORMATS = [["single", "Single elimination"], ["double", "Double elimination"], ["swiss", "Swiss"], ["round_robin", "Round robin"]];
const formatName = (t) => (FORMATS.find(([v]) => v === (t.format ?? "single")) ?? FORMATS[0])[1];
// Swiss and round robin: the format, then rounds (Swiss), pools (round robin) and the top cut.
const formatSetting = (t) => {
  const rule = t.group_rule ?? { rounds: null, pools: 1, cut: null, cut_format: "double" };
  return '<fieldset class="choice"><legend>Format</legend>' + FORMATS.map(([v, l]) => '<label><input type="radio" name="format" value="' + v + '"' + ((t.format ?? "single") === v ? " checked" : "") + '> ' + l + '</label>').join("") + '</fieldset>'
    + '<label>Swiss rounds <input name="group_rounds" type="number" min="1" max="20" value="' + (rule.rounds ?? "") + '" placeholder="auto"> <span class="note">empty: enough to find one unbeaten player</span></label>'
    + '<label>Round robin pools <input name="group_pools" type="number" min="1" max="16" value="' + rule.pools + '"></label>'
    + '<label>Top cut <input name="group_cut" type="number" min="2" max="64" value="' + (rule.cut ?? "") + '" placeholder="none"> <span class="note">the best this many play single elimination after</span></label>'
    + '<label>Cut bracket <select name="group_cut_format">' + [["double", "Double elimination"], ["single", "Single elimination"]].map(([v, l]) => '<option value="' + v + '"' + ((rule.cut_format ?? "single") === v ? " selected" : "") + '>' + l + '</option>').join("") + '</select></label>';
};
const groupOf = (form) => ({ group_rule: { rounds: form.group_rounds.value ? Number(form.group_rounds.value) : null, pools: Number(form.group_pools.value || 1), cut: form.group_cut.value ? Number(form.group_cut.value) : null, cut_format: form.group_cut_format.value } });
const TEAM_MODES = [["", "Singles"], ...[2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((n) => [[n + ":points", n + "v" + n + ", every pair plays"], [n + ":crew", n + "v" + n + " crew battle"]])];
const teamValue = (t) => (t.team ? t.team.size + ":" + t.team.mode : "");
const teamSetting = (t) => t.entrants.length ? "" : '<label>Teams <select name="team">' + TEAM_MODES.map(([v, l]) => '<option value="' + v + '"' + (teamValue(t) === v ? " selected" : "") + '>' + l + '</option>').join("") + '</select></label>';
const teamOf = (form) => (form.team ? (form.team.value ? { team: { size: Number(form.team.value.split(":")[0]), mode: form.team.value.split(":")[1] } } : { team: null }) : {});
function teamEntrants(t) {
  const names = new Map(t.entrants.map((e) => [e.discord, e]));
  return (t.teams.length ? '<ul>' + t.teams.map((team) => '<li><strong>' + esc(team.name) + '</strong> ' + team.players.map((d) => esc(names.get(d)?.name ?? d) + (names.get(d)?.ember_id ? "" : " (no Ember ID)")).join(", ") + (EDITABLE.includes(t.state) ? ' <button class="danger" data-withdraw="' + esc(team.id) + '">Withdraw</button>' : "") + '</li>').join("") + '</ul>' : '<p class="note">No team has entered yet.</p>')
    + (EDITABLE.includes(t.state) ? '<form id="enter-team" class="inline"><label>Team <select name="team" id="team-pick" required><option value="">Loading teams…</option></select></label><button class="primary">Enter team</button><a href="#team/new">New team</a></form>' : "");
}
function teamTies(t) {
  const teamName = (id) => esc(t.teams.find((x) => x.id === id)?.name ?? "TBD");
  const open = t.sets.filter((s) => s.status === "open");
  if (!open.length) return "";
  return '<section><h3>Ties</h3><ul>' + open.map((s) => {
    const tie = (t.ties || []).find((x) => x.set === s.id);
    const begun = tie && tie.legs.length;
    return '<li>' + esc(s.round_label) + ': ' + teamName(s.entries[0]) + ' vs ' + teamName(s.entries[1]) + ' '
      + (begun ? '<span class="tag live">' + tie.legs.filter((l) => l.winner).length + ' legs done</span>' : '<span class="note">' + (tie ? tie.orders_in.filter(Boolean).length : 0) + ' of 2 orders in</span> <button data-begin="' + esc(s.id) + '">Begin with default orders</button>') + '</li>';
  }).join("") + '</ul></section>';
}
function teamHandlers(t, again) {
  if ($("enter-team")) {
    // A captain picks one of their teams; the event's organizers may enter any team. Teams of another size, or entered already, are left out.
    api("GET", "/teams").then(({ teams }) => {
      const organizer = ME.admin || t.organizers.includes(ME.discord);
      const fits = teams.filter((x) => (organizer || x.captain === ME.discord) && (!x.size || x.size === t.team.size) && !t.teams.some((e) => e.id === x.id));
      fits.sort((a, b) => (b.captain === ME.discord) - (a.captain === ME.discord) || a.name.localeCompare(b.name));
      $("team-pick").innerHTML = fits.length ? fits.map((x) => '<option value="' + esc(x.id) + '">' + esc((x.tag ? "[" + x.tag + "] " : "") + x.name) + (x.captain === ME.discord ? " (yours)" : "") + '</option>').join("") : '<option value="">No team fits: make one first</option>';
    }).catch(() => {});
    $("enter-team").onsubmit = async (e) => { e.preventDefault(); await act("POST", T(t.id) + "/teams", { team: e.target.team.value }); again(); };
  }
  for (const b of document.querySelectorAll("[data-withdraw]")) b.onclick = async () => { await act("DELETE", T(t.id) + "/teams/" + encodeURIComponent(b.dataset.withdraw)); again(); };
  for (const b of document.querySelectorAll("[data-begin]")) b.onclick = async () => { await act("POST", T(t.id) + "/ties/" + b.dataset.begin + "/begin", {}); again(); };
}`;
