// The organizers' desk: their tournaments run from a browser signed in with
// Discord, on the site's own routes (the session cookie; writes carry the
// site's Origin). One page; its script draws the list and one tournament.
import { escape } from "./page.ts";
import { foot, head } from "./style.ts";

/** `who`: the signed-in Discord name and whether they organize, or null when no one is. */
export function deskPage(who: { name: string; organizer: boolean } | null): string {
  const body = !who
    ? `<section class="hero"><h1>Tournament desk</h1><p>Run your tournaments from here. Sign in with the Discord account you use in Ember.</p><a class="button primary" href="/signin?back=/desk">Sign in with Discord</a></section>`
    : !who.organizer
      ? `<section class="hero"><h1>Become an organizer</h1><p>Ask FRaccie for an organizer invite on the Ember Discord, then enter it below.</p>
<p><a class="button" href="https://discord.gg/uPNqF5A5uq">Open the Ember Discord</a></p>
<form id="redeem" class="inline"><label>Invite <input name="code" required pattern="[A-Za-z0-9_-]{1,64}" autocomplete="off"></label><button class="primary">Become an organizer</button></form>
<p class="error" id="error" role="alert"></p></section><script>${REDEEM}</script>`
      : `<p class="error" id="error" role="alert"></p><div id="desk"></div><script>${DESK}</script>`;
  return `${head("Ember desk", "Tournament desk", "", { name: who?.name ?? null, signIn: true, here: "/desk" })}
${body}
${foot}`;
}

/** The fetch both scripts share: the site's own JSON, or its error shown. */
const API = `const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
async function api(method, path, body) {
  $("error").textContent = "";
  const r = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const t = await r.text();
  const v = t ? JSON.parse(t) : {};
  if (!r.ok) { $("error").textContent = v.error || "Failed (" + r.status + ")"; throw new Error(v.error); }
  return v;
}`;

const REDEEM = `${API}
$("redeem").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/organizer-invites/redeem", { code: e.target.code.value }); location.reload(); };`;

const DESK = `${API}
const EDITABLE = ["draft", "planned", "sign_ups", "check_in"];
const STATES = { draft: "Draft", planned: "Planned", sign_ups: "Sign-ups open", check_in: "Check-in open", live: "Live", finished: "Finished", archived: "Archived", cancelled: "Cancelled" };
const LABELS = { plan: "Plan it", open_sign_ups: "Open sign-ups", close_sign_ups: "Close sign-ups", open_check_in: "Open check-in", reopen_sign_ups: "Reopen sign-ups", start: "Start the bracket", reset: "Reset bracket", archive: "Archive", cancel: "Cancel event" };
/** The move that takes the event on, shown big; the rest are smaller, and the ones that undo are marked. */
const NEXT = ["plan", "open_sign_ups", "open_check_in", "start", "archive"];
const UNDO = ["reset", "cancel"];
const REASON = "Decided at the tournament desk";
const T = (id) => "/tournaments/" + encodeURIComponent(id);
const tag = (state) => '<span class="tag ' + esc(state) + '">' + esc(STATES[state] ?? state) + '</span>';
let tab = "run";
async function list() {
  const { tournaments: all } = await api("GET", "/tournaments");
  $("desk").innerHTML = '<div class="titlebar"><h1>Your tournaments</h1></div>'
    + '<form id="new" class="inline"><label>New tournament <input name="title" required maxlength="100" placeholder="Ember Weekly #4"></label><button class="primary">Make it</button></form>'
    + (all.length ? '<div class="cards">' + all.map((t) => '<a class="card" href="#' + esc(t.id) + '"><strong>' + esc(t.title) + '</strong>' + tag(t.state) + '</a>').join("") + '</div>' : '<p class="note">No tournaments yet. Make your first one above.</p>');
  $("new").onsubmit = async (e) => { e.preventDefault(); const t = await api("POST", "/tournaments", { title: e.target.title.value }); tab = "settings"; location.hash = t.id; };
}
async function show(id) {
  const t = await api("GET", T(id));
  const names = new Map(t.entrants.map((e) => [e.ember_id, e.name]));
  const name = (entry) => entry ? esc(names.get(entry) ?? entry) : '<span class="note">TBD</span>';
  const done = t.sets.filter((s) => s.status === "decided").length;
  const tabs = [["run", "Run"], ...(EDITABLE.includes(t.state) ? [["settings", "Settings"]] : []), ["entrants", "Entrants (" + t.entrants.length + ")"], ...(t.sets.length ? [["sets", "Matches"]] : []), ["discord", "Discord"]];
  if (!tabs.some(([key]) => key === tab)) tab = "run";
  let html = '<p><a href="#">← Your tournaments</a></p><div class="titlebar"><h1>' + esc(t.title) + '</h1>' + tag(t.state) + '<a class="button" href="/t/' + esc(t.id) + '">Public page</a></div>'
    + '<div class="tabs" role="tablist">' + tabs.map(([key, label]) => '<button role="tab" data-tab="' + key + '" aria-selected="' + (key === tab) + '"' + (key === tab ? "" : ' tabindex="-1"') + '>' + label + '</button>').join("") + '</div>';
  const next = t.actions.filter((a) => NEXT.includes(a));
  const other = t.actions.filter((a) => !NEXT.includes(a));
  const run = '<div class="stats"><div><b>' + t.entrants.length + '</b>entrants</div><div><b>' + t.entrants.filter((e) => e.checked_in).length + '</b>checked in</div><div><b>' + done + '/' + t.sets.length + '</b>matches done</div><div><b>' + (t.format === "double" ? "Double" : "Single") + '</b>first to ' + t.games_to_win + '</div></div>'
    + (t.actions.includes("start") ? '<label>Seeding <select id="seeding"><option value="join">Order of joining</option><option value="random">Random</option><option value="points">Season points</option></select></label>' : "")
    + '<div class="actions">' + next.map((a) => '<button class="primary big" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + other.map((a) => '<button class="' + (UNDO.includes(a) ? "danger" : "") + '" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + (t.state === "draft" ? '<button class="danger" id="delete">Delete</button>' : "") + '</div>';
  const settings = '<form id="settings">'
    + '<label>Title <input name="title" required maxlength="100" value="' + esc(t.title) + '"></label>'
    + '<fieldset class="choice"><legend>Format</legend><label><input type="radio" name="format" value="single"' + (t.format !== "double" ? " checked" : "") + '> Single elimination</label><label><input type="radio" name="format" value="double"' + (t.format === "double" ? " checked" : "") + '> Double elimination</label></fieldset>'
    + '<label>First to <input name="games_to_win" type="number" min="1" max="10" value="' + t.games_to_win + '"> games</label>'
    + '<label>At most <input name="cap" type="number" min="2" max="1024" value="' + (t.cap ?? "") + '" placeholder="any"> entrants</label>'
    + '<label>Starts <input name="starts_at" type="datetime-local" value="' + esc(t.starts_at ? t.starts_at.slice(0, 16) : "") + '"> <span class="note">UTC</span></label>'
    + '<label><input name="check_in" type="checkbox"' + (t.check_in ? " checked" : "") + '> Check-in before the bracket</label><button class="primary">Save</button></form>';
  const entrants = t.entrants.length ? '<ul>' + t.entrants.map((e) => '<li><strong>' + esc(e.name) + '</strong> '
    + (e.checked_in ? '<span class="tag live">Checked in</span>' : "") + (e.ember_id ? "" : ' <span class="tag cancelled">No Ember ID yet</span>') + '</li>').join("") + '</ul>' : '<p class="note">Nobody has signed up yet.</p>';
  const sets = '<table><tr><th>Round</th><th>Players</th><th>Score</th><th>Status</th><th></th></tr>' + t.sets.map((s) => '<tr><td>' + esc(s.round_label) + '</td><td>'
    + name(s.entries[0]) + '<br>' + name(s.entries[1]) + '</td><td>' + (s.scores ? s.scores.join(" - ") : "") + '</td><td>' + esc(s.status) + (s.held ? " (held)" : "") + (s.underway ? ' <span class="tag live">Playing</span>' : "") + '</td><td>'
    + (s.status === "open" ? '<button data-hold="' + esc(s.id) + '" data-held="' + !s.held + '">' + (s.held ? "Release" : "Hold") + '</button> <button data-call="' + esc(s.id) + '">Call again</button> ' : "")
    + (s.ember_match ? '<button data-games="' + esc(s.id) + '">Games</button>' : "") + '<div id="games-' + esc(s.id) + '"></div></td></tr>').join("") + '</table>';
  const discord = '<form id="webhook"><p class="note">' + (t.discord ? "Posting news to a Discord channel." : "Not posting to Discord.") + '</p>'
    + '<label>Channel webhook URL <input name="url" type="url" size="50"></label><button class="primary">Set</button>' + (t.discord ? ' <button type="button" class="danger" id="unhook">Stop posting</button>' : "") + '</form>';
  const panels = { run, settings, entrants, sets, discord };
  html += '<div role="tabpanel">' + panels[tab] + '</div>';
  $("desk").innerHTML = html;
  const again = () => show(id);
  const strip = document.querySelectorAll("[data-tab]");
  strip.forEach((b, i) => {
    b.onclick = () => { tab = b.dataset.tab; again(); };
    // Left and right move along the tabs, as the D-pad does in the game.
    b.onkeydown = (e) => { const n = strip.length; const to = { ArrowRight: strip[(i + 1) % n], ArrowLeft: strip[(i + n - 1) % n], Home: strip[0], End: strip[n - 1] }[e.key]; if (to) { e.preventDefault(); tab = to.dataset.tab; again().then(() => document.querySelector('[data-tab="' + tab + '"]').focus()); } };
  });
  const form = $("settings");
  if (form) form.onsubmit = async (e) => { e.preventDefault(); await api("PATCH", T(id), { title: form.title.value, format: form.format.value, starts_at: form.starts_at.value ? form.starts_at.value + ":00Z" : null, games_to_win: Number(form.games_to_win.value), cap: form.cap.value ? Number(form.cap.value) : null, check_in: form.check_in.checked }); again(); };
  if ($("webhook")) $("webhook").onsubmit = async (e) => { e.preventDefault(); await api("PATCH", T(id), { discord_webhook: e.target.url.value }); again(); };
  if ($("unhook")) $("unhook").onclick = async () => { await api("PATCH", T(id), { discord_webhook: null }); again(); };
  if ($("delete")) $("delete").onclick = async () => { if (confirm("Delete " + t.title + "?")) { await api("DELETE", T(id)); location.hash = ""; } };
  for (const b of document.querySelectorAll("[data-action]")) b.onclick = async () => {
    const action = b.dataset.action;
    if (UNDO.includes(action) && !confirm(LABELS[action] + ": " + t.title + "?")) return;
    await api("PUT", T(id) + "/state", action === "start" ? { action, seeding: $("seeding").value } : { action }); again();
  };
  for (const b of document.querySelectorAll("[data-hold]")) b.onclick = async () => { await api("POST", T(id) + "/sets/" + b.dataset.hold + "/hold", { held: b.dataset.held === "true" }); again(); };
  for (const b of document.querySelectorAll("[data-call]")) b.onclick = async () => { await api("POST", T(id) + "/sets/" + b.dataset.call + "/call", {}); b.textContent = "Called"; };
  for (const b of document.querySelectorAll("[data-games]")) b.onclick = () => games(t, t.sets.find((s) => s.id === b.dataset.games), name);
}
/** A set's games from its Ember match, each decided, drawn or voided here. */
async function games(t, set, name) {
  const path = T(t.id) + "/sets/" + set.id;
  const { revision, games } = await api("GET", path + "/games");
  const box = $("games-" + set.id);
  const decide = (label, body) => '<button data-body="' + esc(JSON.stringify(body)) + '">' + label + '</button> ';
  box.innerHTML = '<ol>' + games.map((g) => '<li>' + esc(g.outcome ?? g.state) + ' '
    + (g.state === "review" ? decide("Win: " + name(set.entries[0]), { kind: "game_result", winner_slot: 0, attempt_id: g.attempt_id }) + decide("Win: " + name(set.entries[1]), { kind: "game_result", winner_slot: 1, attempt_id: g.attempt_id }) + decide("Draw", { kind: "game_result", draw: true, attempt_id: g.attempt_id }) : "")
    + (g.state === "accepted" ? decide("Void", { kind: "void_game", attempt_id: g.attempt_id }) : "") + '</li>').join("") + '</ol>'
    + (set.status === "open" ? '<p>Add a game: ' + decide(name(set.entries[0]), { kind: "game_result", winner_slot: 0 }) + decide(name(set.entries[1]), { kind: "game_result", winner_slot: 1 }) + '</p>' : "");
  for (const b of box.querySelectorAll("[data-body]")) b.onclick = async () => {
    await api("POST", path + "/adjudications", { reason: REASON, expected_revision: String(revision), ...JSON.parse(b.dataset.body) });
    show(t.id);
  };
}
const route = () => (location.hash.length > 1 ? show(decodeURIComponent(location.hash.slice(1))) : list()).catch(() => {});
onhashchange = route;
route();`;
