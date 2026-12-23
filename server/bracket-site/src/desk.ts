// The organizers' desk: their tournaments run from a browser signed in with
// Discord, on the site's own routes (the session cookie; writes carry the
// site's Origin). One page; its script draws the list and one tournament.
import { CREATE_DESK, CREATE_STYLE } from "./desk-create.ts";
import { OBS_DESK } from "./desk-obs.ts";
import { HOME_DESK, HOME_STYLE } from "./desk-home.ts";
import { LEAGUE_DESK, TEAM_DESK } from "./desk-leagues.ts";
import { READY_DESK } from "./desk-ready.ts";
import { STREAM_DESK, STREAM_STYLE } from "./desk-stream.ts";
import { escape } from "./page.ts";
import { foot, head } from "./style.ts";

/** `who`: the signed-in Discord account, its name and whether they organize or are an admin, or null when no one is. */
export function deskPage(who: { name: string; organizer: boolean; admin?: boolean; discord?: string | null } | null): string {
  const me = JSON.stringify({ discord: who?.discord ?? null, admin: !!who?.admin, organizer: !!who?.organizer }).replace(/</g, "\\u003c");
  const body = !who
    ? `<section class="hero"><span class="eyebrow">Tournament desk</span><h1>Run your tournaments here</h1><p>Create brackets, open sign-ups and follow every set as it is played in Ember. Sign in with the Discord account you use in Ember.</p><a class="button primary big" href="/signin?back=/desk">Sign in with Discord</a></section>`
    : `<p class="toast error" id="error" role="alert"></p><p class="toast" id="said" role="status"></p><div id="desk"></div>${who.organizer ? ASK_DIALOG : BECOME}<script>const ME = ${me};
${DESK}</script>${who.organizer ? "" : `<script>${REDEEM}</script>`}`;
  return `${head("Ember desk", who ? `<style>${HOME_STYLE}${CREATE_STYLE}${STREAM_STYLE}${SETS_STYLE}</style>` : "", { name: who?.name ?? null, signIn: true, here: "/desk", admin: !!who?.admin })}
${body}
${foot()}`;
}

/** The fetch the desk's and the admin page's scripts share: the site's own JSON, or its error shown. `reason`: an admin's, for a change to a tournament they do not organize. */
export const API = `const $ = (id) => document.getElementById(id);
/** What was done, at the foot of the window for a few seconds. */
function said(text) { $("said").textContent = text; clearTimeout(said.timer); said.timer = setTimeout(() => { $("said").textContent = ""; }, 5000); }
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
async function api(method, path, body, reason) {
  $("error").textContent = "";
  const headers = body ? { "content-type": "application/json" } : {};
  if (reason) headers["x-admin-reason"] = encodeURIComponent(reason);
  const r = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  const t = await r.text();
  const v = t ? JSON.parse(t) : {};
  if (!r.ok) { $("error").textContent = v.error || "Failed (" + r.status + ")"; throw Object.assign(new Error(v.error), { status: r.status }); }
  return v;
}`;

/** Under a player's own teams: how to become an organizer. */
const BECOME = `<section class="hero" id="become"><span class="eyebrow">Tournament desk</span><h1>Become an organizer</h1><p>Ember's admins hand out organizer access. Tell them what you would like to run, or enter the invite code they sent you.</p>
<div class="split-2" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 16px; width: 100%">
<form id="request"><h3 class="numbered"><span class="step">1</span>Ask the admins</h3><label class="stack">What would you like to organize? <textarea name="message" rows="4" maxlength="500" required placeholder="A weekly FT2 for the EU scene, about 16 players"></textarea></label><button class="primary">Send request</button></form>
<form id="redeem"><h3 class="numbered"><span class="step">2</span>Or use an invite</h3><p class="note">Testing on staging? Read the <a href="/desk/qa">test guide</a>.</p><label class="stack">Invite code <input name="code" required pattern="[A-Za-z0-9_-]{1,64}" autocomplete="off" spellcheck="false"></label><button>Become an organizer</button></form></div></section>`;

const REDEEM = `
$("redeem").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/organizer-invites/redeem", { code: e.target.code.value }); location.reload(); };
$("request").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/organizer-requests", { message: e.target.message.value }); said("Sent. An admin answers on Discord."); e.target.reset(); };`;

/** The dialog that asks for a reason: an admin's, and a score correction's. */
const ASK_DIALOG = `<dialog id="ask"><form method="dialog" style="display: flex; flex-direction: column; gap: 12px">
<h2 id="ask-title" style="margin: 0; font-size: 18px; color: var(--ivory); letter-spacing: 0; text-transform: none"></h2>
<p id="ask-text" class="note"></p><div id="ask-extra"></div><p id="ask-wrong" class="error" role="alert"></p>
<label style="flex-direction: column; align-items: stretch">Reason <textarea id="ask-note" rows="3" maxlength="500"></textarea></label>
<p class="actions" style="justify-content: flex-end"><button type="button" class="ghost" id="ask-cancel">Cancel</button><button value="ok" class="primary" id="ask-ok">Confirm</button></p>
</form></dialog>`;

/** A game's own buttons carry a player's name, which may be long; a row's button and its More stand side by side. */
const SETS_STYLE = `
.games button { white-space: normal; } .games ol + .actions { margin-top: 8px; }
#sets-table .more > summary { margin: 2px 0; } @media (min-width: 641px) { #sets-table td:last-child { min-width: 240px; } }
`;

const DESK = `${API}
${LEAGUE_DESK}
${TEAM_DESK}
${HOME_DESK}
${CREATE_DESK}
${STREAM_DESK}
${OBS_DESK}
${READY_DESK}
const EDITABLE = ["draft", "planned", "sign_ups", "check_in"];
const STATES = { draft: "Draft", planned: "Planned", sign_ups: "Sign-ups open", check_in: "Check-in", live: "Live", finished: "Finished", archived: "Archived", cancelled: "Cancelled" };
const LABELS = { plan: "Mark planned", open_sign_ups: "Open sign-ups", close_sign_ups: "Close sign-ups", open_check_in: "Open check-in", reopen_sign_ups: "Reopen sign-ups", start: "Start the bracket", reset: "Reset bracket", archive: "Archive", cancel: "Cancel the tournament" };
/** The moves that take the event on, the first shown as the thing to do (putting a finished one away is not); the rest are smaller, and the ones that undo are marked. */
const NEXT = ["plan", "open_sign_ups", "open_check_in", "start", "archive"];
const UNDO = ["reset", "cancel"];
const REASON = "Decided at the tournament desk";
/** The organizer's own clock: the desk shows and takes times in it, the site keeps UTC. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const two = (n) => String(n).padStart(2, "0");
const localInput = (iso) => { if (!iso) return ""; const d = new Date(iso); return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" + two(d.getHours()) + ":" + two(d.getMinutes()); };
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
const FORFEIT = { no_show: "No-show", dq: "DQ", withdrew: "Withdrew", conceded: "Forfeited" };
const SET_STATUS = { open: "Ready to play", pending: "Waiting for players", decided: "Done" };
/** Held by the desk, before its match or between its games; the stream's own hold is not the desk's. */
const isHeld = (s) => !!s.held || (!!s.start_held && !s.stream_hold);
/** Sets to act on first (\`need\`: the set's row in the attention list), then those still to come, then those done, each in bracket order. */
const RANK = { review: 0, waiting: 1, not_reached: 1, held: 2, open: 3, pending: 4, decided: 5 };
const rank = (s) => s.status === "open" && s.problems?.length ? 0 : RANK[s.status !== "open" ? s.status : s.need?.reason ?? (isHeld(s) ? "held" : "open")];
const bySet = (a, b) => rank(a) - rank(b) || (a.round < 0 ? 100 - a.round : a.round) - (b.round < 0 ? 100 - b.round : b.round) || a.position - b.position;
const T = (id) => "/tournaments/" + encodeURIComponent(id);
const tag = (state) => '<span class="tag ' + esc(state) + '">' + esc(STATES[state] ?? state) + '</span>';
let tab = "run";
const HINTS = { draft: "Set the format and date under Settings, then mark it planned so players can see it.", planned: "Players can see it. Open sign-ups when you are ready.", sign_ups: "Share the public page; players sign up there with Discord.", check_in: "Players check in on the public page. Start the bracket when enough are in.", live: "Sets report themselves from the game. Hold, call or correct sets under Sets.", finished: "It is over. The results page is public.", cancelled: "It was cancelled." };
/** The tournament shown, and whether it is someone else's that an admin changes: then each change asks why. */
let current = null;
const foreign = () => !!current && ME.admin && !current.organizers.includes(ME.discord);
/** \`wrong\`: what is wrong with the fields of \`extra\`, said in the dialog while it stays open. */
function ask(title, text, required, ok, extra, wrong) {
  return new Promise((resolve) => {
    $("ask-title").textContent = title; $("ask-text").textContent = text || ""; $("ask-extra").innerHTML = extra || ""; $("ask-note").value = "";
    $("ask-note").required = !!required; $("ask-ok").textContent = ok || "Confirm"; $("ask-wrong").textContent = "";
    $("ask").querySelector("form").onsubmit = (e) => { const bad = wrong && wrong(); if (bad) { e.preventDefault(); $("ask-wrong").textContent = bad; } };
    $("ask-cancel").onclick = () => $("ask").close();
    $("ask").onclose = () => resolve($("ask").returnValue === "ok" ? $("ask-note").value.trim() : null);
    // Closed with Escape it keeps this, not the last answer.
    $("ask").returnValue = "";
    $("ask").showModal();
  });
}
/** A change to the tournament shown: an admin on someone else's says why first. */
async function act(method, path, body) {
  if (!foreign()) return api(method, path, body);
  const why = await ask("Why this change?", "You are changing " + current.title + " as an admin. Your reason goes in the admin log, which only admins read; the organizers do not see it.", true, "Change it");
  if (why === null) throw new Error("cancelled");
  return api(method, path, body, why);
}
/** The people an organizer may pick from (GET /me/people), read once. */
let people = null;
const loadPeople = () => people ??= api("GET", "/me/people").then((r) => r.people, () => { people = null; return []; });
async function show(id) {
  const t = await api("GET", T(id));
  // The review state of a set is only in the attention list.
  if (t.state === "live") t.attention = await api("GET", T(id) + "/attention").catch(() => null);
  for (const s of t.sets) { s.need = t.attention?.sets.find((each) => each.set === s.id); s.problems = t.attention?.problems.filter((each) => each.set === s.id); }
  if (current?.id !== t.id) { setView = null; setFind = ""; }
  current = t;
  const before = EDITABLE.includes(t.state);
  const known = tab === "settings" || (tab === "entrants" && before && !t.team) ? await loadPeople() : [];
  const names = new Map([...(t.teams || []).map((x) => [x.id, x.name]), ...t.entrants.map((e) => [e.ember_id, e.name])]);
  const name = (entry) => entry ? esc(names.get(entry) ?? entry) : '<span class="note">TBD</span>';
  const done = t.sets.filter((s) => s.status === "decided").length;
  const tabs = [["run", "Run"], ["settings", EDITABLE.includes(t.state) ? "Settings" : "Rules"], ["entrants", t.team ? "Teams (" + (t.teams || []).length + ")" : "Entrants (" + t.entrants.length + ")"], ...(t.sets.length ? [["sets", "Sets"]] : []), ["stream", "Stream"], ["discord", "Discord"]];
  if (!tabs.some(([key]) => key === tab)) tab = "run";
  const next = t.actions.filter((a) => NEXT.includes(a));
  const other = t.actions.filter((a) => !NEXT.includes(a));
  const checked = t.entrants.filter((e) => e.checked_in).length;
  // The head says what it is and when, and away from Run carries the move that takes it on; the tiles fill in as the attention list comes.
  const about = [formatName(t) + ", first to " + t.games_to_win, t.team ? t.team.size + "v" + t.team.size + " teams" : "", t.starts_at ? shortDate(t.starts_at) : "no start time yet"].filter(Boolean).map(esc).join(" · ");
  let html = '<div class="dash event-dash">' + (foreign() ? '<a class="button ghost back" href="/admin#tournaments">← All tournaments</a>' : '<a class="button ghost back" href="#">← Desk</a>')
    + '<div class="head"><div><div class="kicker">' + tag(t.state) + (t.official ? '<span class="tag official">Official</span>' : "") + '<span class="note">' + about + '</span></div><h1>' + esc(t.title) + '</h1></div>'
    + '<a class="button" href="/t/' + esc(t.id) + '">Public page</a>' + (tab === "run" ? "" : next.slice(0, 1).map((a) => '<button class="' + (tab === "entrants" && a !== "archive" ? "primary" : "") + '" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")) + '</div>'
    + (foreign() ? '<div class="banner"><span class="tag admin">Admin</span><span class="note" style="flex: 1 1 300px">Not one of your tournaments. You can do everything its organizers can; each change asks for a reason, which goes in the admin log.</span></div>' : "")
    + '<div class="tiles"><div class="tile"><b>' + (t.team ? (t.teams || []).length : t.entrants.length) + (t.cap ? '<small> / ' + t.cap + '</small>' : "") + '</b><span>' + (t.team ? "teams" : "players") + '</span></div>'
    + '<div class="tile"><b>' + (t.check_in ? checked : "-") + '</b><span>' + (t.check_in ? "checked in" : "no check-in") + '</span></div>'
    + '<div class="tile"><b>' + done + '<small> / ' + t.sets.length + '</small></b><span>sets done</span>' + (t.sets.length ? '<span class="track" aria-hidden="true"><i style="width: ' + Math.round(100 * done / t.sets.length) + '%"></i></span>' : "") + '</div>'
    + '<div class="tile" id="tile-review"><b>-</b><span>sets in review</span></div></div>'
    + '<div class="tabs" role="tablist">' + tabs.map(([key, label]) => '<button role="tab" data-tab="' + key + '" aria-selected="' + (key === tab) + '"' + (key === tab ? "" : ' tabindex="-1"') + '>' + label + '</button>').join("") + '</div>';
  const run = '<div class="cols"><div class="wide"><div id="attention"></div>'
    + '<section class="panel hot"><h2>Next step</h2><p class="note">' + (HINTS[t.state] ?? "") + '</p>'
    + (t.actions.includes("start") ? '<label class="stack">Seeding <select id="seeding"><option value="join">As listed under Entrants</option><option value="random">Random</option><option value="points">Season points</option></select></label>' : "")
    + '<div class="actions">' + next.map((a, i) => '<button class="' + (a === "archive" ? "" : i ? "big" : "primary big") + '" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + other.map((a) => '<button class="' + (UNDO.includes(a) ? "danger" : "") + '" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + (t.state === "draft" ? '<button class="danger" id="delete">Delete</button>' : "") + '</div></section>' + (t.team ? teamTies(t) : "") + '</div>'
    + '<aside class="side"><section class="panel"><span class="eyebrow">Summary</span><ul class="plain">'
    + '<li>' + esc(formatName(t)) + ', first to ' + t.games_to_win + '</li>'
    + '<li>' + (t.starts_at ? "Starts " + esc(shortDate(t.starts_at)) : "No start time yet") + '</li>'
    + '<li>' + (t.cap ? "Up to " + t.cap + (t.team ? " teams" : " players") : "No cap on " + (t.team ? "teams" : "players")) + ', check-in ' + (t.check_in ? "on" : "off") + '</li>'
    + '<li>' + (t.discord ? "Posts to your Discord channel" : "Posts only to the Ember server") + '</li>'
    + '</ul></section></aside></div>';
  const rules = '<label class="stack">Rules <span class="faint small">Shown on the public page: stages, timer, character or lag rules, what happens on a disconnect.</span><textarea name="description" rows="7" maxlength="4000">' + esc(t.description ?? "") + '</textarea></label>';
  // The same groups as Create: labels above the fields, the save button in the side panel.
  const settings = (!before ? '<section class="panel"><h2>Rules</h2><p class="note">Fixed once the event is live, so players play by what they signed up for.</p>' + (t.description ? '<p style="white-space: pre-wrap">' + esc(t.description) + '</p>' : '<p class="faint">No rules text.</p>') + '</section>' : '<form id="settings" class="create">'
    + '<div class="parts"><section class="part wide">' + step(1, "Name and start") + '<div class="row wrap">'
    + '<label class="stack" style="flex: 3 1 260px">Title <input name="title" required maxlength="100" value="' + esc(t.title) + '"></label>'
    + '<label class="stack" style="flex: 2 1 220px">Starts <input name="starts_at" type="datetime-local" value="' + esc(localInput(t.starts_at)) + '"></label></div>'
    + '<p class="faint small">Your time, ' + esc(ZONE) + '; players see it in theirs.</p></section>'
    + '<section class="part">' + step(2, "Format") + formatSetting(t)
    + '<label class="stack">Every set first to <input name="games_to_win" type="number" min="1" max="10" value="' + t.games_to_win + '"></label></section>'
    + '<section class="part">' + step(3, "Players") + '<label class="stack">Most players <input name="cap" type="number" min="2" max="1024" value="' + (t.cap ?? "") + '" placeholder="any"></label>'
    + '<label class="check"><input name="check_in" type="checkbox"' + (t.check_in ? " checked" : "") + '> Check-in before the bracket</label>'
    + '<label class="check"><input name="ready_check" type="checkbox"' + (t.ready_check ? " checked" : "") + '> Players press Ready in their Discord message</label>' + teamSetting(t) + '</section>'
    + '<section class="part wide">' + step(4, "Rules") + rules + '</section></div>'
    + '<aside class="side"><section class="part"><span class="eyebrow">Save</span><p class="note">Players see the changes on the public page at once.</p><button class="primary">Save</button></section></aside></form>') + organizersPanel(t, known);
  const entrantButtons = (e, i) => (before && i > 0 ? '<button data-up="' + i + '" aria-label="Seed ' + esc(e.name) + ' higher">↑</button>' : "")
    + (before && i < t.entrants.length - 1 ? '<button data-down="' + i + '" aria-label="Seed ' + esc(e.name) + ' lower">↓</button>' : "")
    + (t.state === "check_in" ? '<button data-checkin="' + esc(e.discord) + '" data-to="' + !e.checked_in + '">' + (e.checked_in ? "Check out" : "Check in") + '</button>' : "")
    + (before ? '<button class="danger" data-remove="' + esc(e.discord) + '" data-name="' + esc(e.name) + '">Remove</button>' : "")
    + (t.state === "live" && !e.out ? '<button class="danger" data-dq="' + esc(e.discord) + '" data-name="' + esc(e.name) + '">Disqualify</button>' : "");
  const entrants = t.team ? teamEntrants(t) : (before ? '<form id="add" class="inline panel"><h2 class="full">Add a player</h2>' + pickSomeone(known.filter((p) => p.name && !t.entrants.some((e) => e.discord === p.discord)).map(personOption).join(""), "Pick someone", '<label class="stack" style="flex: 1 1 200px">Name <input name="name" required maxlength="64"></label>') + '<button>Add player</button></form>' : "")
    + (t.entrants.length ? '<section class="panel"><div class="bar"><h2>Players <span class="tag">' + t.entrants.length + '</span></h2>' + (before ? '<span class="small">This order is the seeding when you start with "As listed under Entrants".</span>' : "") + '</div><ul class="entrants">' + t.entrants.map((e, i) => '<li class="row"><span class="faint" style="width: 2ch; text-align: right">' + (i + 1) + '</span><span class="grow"><strong>' + esc(e.name) + '</strong> '
    + (e.checked_in ? '<span class="tag sign_ups">Checked in</span> ' : "") + (e.test ? '<span class="tag planned">Test player</span> ' : e.ember_id ? "" : t.test_players ? '<span class="tag planned">No Ember ID: joins as a test player</span> ' : '<span class="tag cancelled">No Ember ID</span> ') + (e.out ? '<span class="tag bad">' + (e.out.why === "dq" ? "Disqualified" : "Withdrew") + '</span>' : "") + '</span>' + entrantButtons(e, i) + '</li>').join("") + '</ul></section>' : '<p class="empty"><b>Nobody has signed up yet</b>Share the public page, or add players here.</p>');
  const discord = '<div class="cols"><form id="webhook" class="panel wide"><h2>Discord channel</h2><p class="line"><span class="dot' + (t.discord ? " on" : "") + '"></span><span class="grow">' + (t.discord ? "Announcements go to your Discord channel." : "Announcements go only to the Ember server.") + '</span>' + (t.discord ? '<span class="tag live">Posting</span>' : '<span class="tag">Off</span>') + '</p>'
    + '<label class="stack">Channel webhook URL <input name="url" type="url" size="50" placeholder="https://discord.com/api/webhooks/..."></label>'
    + '<p class="small">In Discord: Server Settings, Integrations, Webhooks, New Webhook, pick the channel, Copy Webhook URL.</p>'
    + '<div class="actions"><button class="primary">Set</button>' + (t.discord ? '<button type="button" class="danger" id="unhook">Stop posting</button>' : "") + '</div></form>'
    + '<aside class="side"><section class="panel"><span class="eyebrow">What is posted</span><p class="note">The announcement with its start time (in local time for every reader), sign-ups and check-in opening, a reminder 30 minutes before the start, each set going live, results, upsets and the podium. Players are pinged for check-in, the reminder and their own sets, never @everyone.</p></section></aside></div>';
  const panels = { run, settings, entrants, sets: setsPanel(t, name), discord, stream: tab === "stream" ? streamPanel(t, name) : "" };
  html += '<div role="tabpanel">' + panels[tab] + '</div></div>';
  dashStyles();
  $("desk").innerHTML = html;
  const again = () => show(id);
  const strip = document.querySelectorAll("[data-tab]");
  strip.forEach((b, i) => {
    b.onclick = () => { tab = b.dataset.tab; again(); };
    // Left and right move along the tabs, as the D-pad does in the game.
    b.onkeydown = (e) => { const n = strip.length; const to = { ArrowRight: strip[(i + 1) % n], ArrowLeft: strip[(i + n - 1) % n], Home: strip[0], End: strip[n - 1] }[e.key]; if (to) { e.preventDefault(); tab = to.dataset.tab; again().then(() => document.querySelector('[data-tab="' + tab + '"]').focus()); } };
  });
  const form = $("settings");
  if (form) form.onsubmit = async (e) => { e.preventDefault(); await act("PATCH", T(id), { title: form.title.value, format: form.format.value, starts_at: form.starts_at.value ? new Date(form.starts_at.value).toISOString() : null, games_to_win: Number(form.games_to_win.value), cap: form.cap.value ? Number(form.cap.value) : null, check_in: form.check_in.checked, ready_check: form.ready_check.checked, description: form.description.value, ...groupOf(form), ...teamOf(form) }); again(); };
  organizerHandlers(t);
  if ($("add")) bindPick($("add"));
  if ($("add")) $("add").onsubmit = async (e) => { e.preventDefault(); await act("POST", T(id) + "/entrants", { discord: e.target.discord.value.trim(), name: e.target.name.value }); again(); };
  const order = t.entrants.map((e) => e.discord);
  const swap = async (i, j) => { [order[i], order[j]] = [order[j], order[i]]; await act("PUT", T(id) + "/entrants/order", { order }); again(); };
  for (const b of document.querySelectorAll("[data-up]")) b.onclick = () => swap(Number(b.dataset.up), Number(b.dataset.up) - 1);
  for (const b of document.querySelectorAll("[data-down]")) b.onclick = () => swap(Number(b.dataset.down), Number(b.dataset.down) + 1);
  for (const b of document.querySelectorAll("[data-checkin]")) b.onclick = async () => { await act("POST", T(id) + "/check-in", { discord: b.dataset.checkin, checked_in: b.dataset.to === "true" }); again(); };
  for (const b of document.querySelectorAll("[data-remove]")) b.onclick = async () => { if (confirm("Remove " + b.dataset.name + "?")) { await act("DELETE", T(id) + "/entrants/" + b.dataset.remove); again(); } };
  for (const b of document.querySelectorAll("[data-dq]")) b.onclick = async () => {
    const why = await ask("Disqualify " + b.dataset.name + "?", "Every set left to them goes to their opponent, and they earn no season points from this event. The feed shows your reason.", true, "Disqualify");
    if (why === null) return;
    await act("POST", T(id) + "/entrants/" + b.dataset.dq + "/dq", { reason: why }); again();
  };
  if ($("webhook")) $("webhook").onsubmit = async (e) => { e.preventDefault(); await act("PATCH", T(id), { discord_webhook: e.target.url.value }); again(); };
  if ($("unhook")) $("unhook").onclick = async () => { if (confirm("Stop posting to your Discord channel?")) { await act("PATCH", T(id), { discord_webhook: null }); again(); } };
  if ($("delete")) $("delete").onclick = async () => { if (confirm("Delete " + t.title + "?")) { await act("DELETE", T(id)); location.hash = ""; } };
  for (const b of document.querySelectorAll("[data-action]")) b.onclick = async () => {
    const action = b.dataset.action;
    if (UNDO.includes(action) && !confirm(LABELS[action] + ": " + t.title + "?")) return;
    // The seeding is picked on Run: the head's Start goes there first.
    if (action === "start" && !$("seeding")) { tab = "run"; await again(); $("seeding").focus(); return; }
    if (action === "start" && !confirm(startAsks(t))) return;
    await act("PUT", T(id) + "/state", action === "start" ? { action, seeding: $("seeding").value } : { action }); again();
  };
  setButtons(t, name);
  attention(t, name).catch(() => {});
  readyWatch(t);
  if (t.team) teamHandlers(t, again);
  streamHandlers(t, again);
  for (const b of document.querySelectorAll("[data-hold]")) b.onclick = async () => { await act("POST", T(id) + "/sets/" + b.dataset.hold + "/hold", { held: b.dataset.held === "true" }); again(); };
  for (const b of document.querySelectorAll("[data-games]")) b.onclick = () => {
    if ($("games-" + b.dataset.games).innerHTML) return closeGames(b.dataset.games);
    games(t, t.sets.find((s) => s.id === b.dataset.games), name).catch(() => {});
  };
  for (const b of document.querySelectorAll("[data-correct]")) b.onclick = () => correct(t, t.sets.find((s) => s.id === b.dataset.correct), name).catch(() => {});
  if ($("sets-find")) {
    $("sets-find").oninput = (e) => { setFind = e.target.value; filterSets(t); };
    for (const b of document.querySelectorAll("[data-sets]")) b.onclick = () => { setView = b.dataset.sets; filterSets(t); };
    $("sets-every").onclick = () => { setView = "all"; setFind = $("sets-find").value = ""; filterSets(t); };
    filterSets(t);
  }
}
/** What Start asks: how many it leaves out, and why. */
function startAsks(t) {
  const why = [["not checked in", (e) => t.check_in && !e.checked_in], ["no Ember ID, unless connected since", (e) => !e.ember_id && !t.test_players], ["in no team", (e) => t.team && !e.team]];
  const out = t.entrants.filter((e) => why.some(([, is]) => is(e)));
  return "Start " + t.title + " now?" + (out.length ? " " + plural(out.length, "player") + (out.length === 1 ? " is" : " are") + " left out: " + why.filter(([, is]) => out.some(is)).map(([label]) => label).join(", ") + "." : "");
}
/** The Sets tab's filter, by status, and its search; null is the default (setsShown). Kept while one event is shown. */
let setView = null, setFind = "";
const SET_VIEWS = [["open", "To do"], ["pending", "Waiting"], ["decided", "Done"], ["all", "All"]];
const setsShown = (t) => setView ?? (t.state === "live" && t.sets.some((s) => s.status === "open") ? "open" : "all");
/** Shows the rows the filter and the search keep, in place. */
function filterSets(t) {
  const view = setsShown(t), find = setFind.trim().toLowerCase();
  let any = false;
  for (const row of document.querySelectorAll("tr[data-status]")) {
    row.hidden = !((view === "all" || row.dataset.status === view) && row.dataset.who.includes(find));
    any ||= !row.hidden;
  }
  for (const b of document.querySelectorAll("[data-sets]")) b.setAttribute("aria-pressed", b.dataset.sets === view);
  $("sets-table").hidden = !any; $("sets-none").hidden = any;
}
function setsPanel(t, name) {
  const count = (view) => view === "all" ? t.sets.length : t.sets.filter((s) => s.status === view).length;
  return '<section class="panel"><div class="bar"><h2>Sets <span class="tag">' + count("decided") + ' / ' + t.sets.length + ' done</span></h2></div>'
    + '<div class="bar"><input id="sets-find" type="search" aria-label="Find a player" placeholder="Find a player" value="' + esc(setFind) + '" style="flex: 1 1 200px"><span class="seg" role="group" aria-label="Show">'
    + SET_VIEWS.map(([key, label]) => '<button type="button" data-sets="' + key + '" aria-pressed="' + (key === setsShown(t)) + '">' + label + ' (' + count(key) + ')</button>').join("") + '</span></div>'
    + '<div class="table" id="sets-table"><table class="stack"><thead><tr><th>Round</th><th>Players</th><th>Score</th><th>Status</th><th></th></tr></thead><tbody>' + [...t.sets].sort(bySet).map((s) => setRow(t, s, name)).join("") + '</tbody></table></div>'
    + '<div class="actions" id="sets-none" hidden><p class="note">No set matches.</p><button type="button" id="sets-every">Show all</button></div></section>';
}
/** One set: who plays, how it stands in words, the one thing to do with it, and the rest under More. */
function setRow(t, s, name) {
  const who = s.entries.map((entry) => entry ? t.entrants.find((e) => e.ember_id === entry)?.name ?? (t.teams || []).find((x) => x.id === entry)?.name ?? entry : "TBD");
  return '<tr data-status="' + s.status + '" data-who="' + esc(who.join(" ").toLowerCase()) + '"><td>' + esc(s.round_label) + '</td><td>' + name(s.entries[0]) + '<br>' + name(s.entries[1]) + '</td><td>' + (s.scores ? s.scores.join(" - ") : s.forfeit ? FORFEIT[s.forfeit] : "") + '</td>'
    + '<td>' + setStatus(t, s) + '</td><td>' + setButtonsOf(t, s, who.join(" vs ")) + '<div class="games" id="games-' + esc(s.id) + '"></div></td></tr>';
}
function setStatus(t, s) {
  const why = s.status === "open" ? s.need?.reason : null;
  const need = why && why !== "held" ? '<span class="tag ' + WHY[why][0] + '">' + WHY[why][1] + '</span>' + (why === "waiting" ? (s.need.since ? " for " + ago(s.need.since) : "")
    : ' <span class="note">' + (why === "review" ? "A game ended in a disconnect or the two games disagreed." : "The bot could not message " + esc(s.need.not_reached.join(", ")) + ".") + '</span>') : "";
  const now = [need, s.status === "open" && isHeld(s) ? '<span class="tag">Held</span>' : "", s.status === "open" && s.stream_hold ? '<span class="tag">Held for the stream</span>' : "", s.underway && s.status === "open" && why !== "review" ? '<span class="tag live">Playing</span>' : ""].filter(Boolean).join(" ");
  const said = s.status === "open" ? (s.problems || []).map((p) => ' <span class="tag bad">Problem reported</span> <span class="note">' + esc(p.from) + ': ' + esc(p.text) + '</span>').join("") : "";
  return (now || esc(SET_STATUS[s.status] ?? s.status)) + said + (s.status !== "decided" && t.stream?.set === s.id ? ' <span class="tag live">On stream</span>' : "") + readyTag(s);
}
const handledButton = (p) => '<button data-handled="' + esc(p.id) + '" aria-label="Problem from ' + esc(p.from) + ' handled">Problem handled</button>';
/** The set's buttons, in More's order; the one its state asks for stands in the row. */
function setButtonsOf(t, s, who) {
  const id = esc(s.id), open = s.status === "open", live = t.state === "live", why = open ? s.need?.reason : null;
  const main = why === "review" ? "games" : why === "waiting" || why === "not_reached" ? "call" : open && isHeld(s) ? "hold" : s.status === "decided" ? "correct" : "result";
  const all = [
    ["result", open && live, '<button data-result="' + id + '">Enter result</button>'],
    ["call", open, '<button data-call="' + id + '">Call again</button>'],
    ["hold", open, '<button data-hold="' + id + '" data-held="' + !(isHeld(s) || s.stream_hold) + '">' + (isHeld(s) || s.stream_hold ? "Let go" : "Hold") + '</button>'],
    ["noshow", open && live, '<button data-noshow="' + id + '">No-show…</button>'],
    ["stream", s.status !== "decided" && t.stream?.set !== s.id, '<button data-stream-on="' + id + '">Put on stream</button>'],
    ["games", s.ember_match, '<button data-games="' + id + '" aria-expanded="false" aria-controls="games-' + id + '">' + (why === "review" ? "Open games" : "Games") + '</button>'],
    ["ember", s.play_url, '<a class="button" href="' + esc(s.play_url) + '" title="Opens the match in Ember: you watch it when the match is open to watchers or you are staff; it never takes a seat">Open in Ember</a>'],
    ...(open ? s.problems || [] : []).map((p) => ["handled", true, handledButton(p)]),
    ["correct", s.status === "decided" && (live || t.state === "finished"), '<button data-correct="' + id + '">Correct score</button>'],
  ].filter(([, on]) => on);
  const first = all.find(([key]) => key === main) ?? all[0];
  const rest = all.filter((each) => each !== first).map(([, , html]) => html).join("");
  return (first ? first[2] : "") + (rest ? ' <details class="more"><summary class="button ghost" aria-label="More for ' + esc(who) + '">More</summary><div class="actions">' + rest + '</div></details>' : "");
}
/** Who runs the event. The server takes a change from one of them only, never one that leaves the asker out, and once it is live only an added name. */
const orgName = (discord, known) => discord === ME.discord ? "You" : known.find((p) => p.discord === discord)?.name ?? "Organizer without a name here (ID ends in " + discord.slice(-4) + ")";
const personOption = (p) => '<option value="' + esc(p.discord) + '">' + esc(p.name ?? orgName(p.discord, [])) + '</option>';
function organizersPanel(t, known) {
  const live = t.state === "live";
  const fixed = !live && !EDITABLE.includes(t.state) ? "Fixed: the event is over." : foreign() ? "Only its own organizers can change this list." : "";
  const rows = t.organizers.map((d) => '<li class="row"><span class="grow"><b>' + esc(orgName(d, known)) + '</b></span>' + (fixed || live || d === ME.discord ? "" : '<button class="danger" data-org-remove="' + esc(d) + '" aria-label="Remove ' + esc(orgName(d, known)) + '">Remove</button>') + '</li>').join("");
  const others = known.filter((p) => p.discord !== ME.discord && !t.organizers.includes(p.discord));
  const group = (label, list) => list.length ? '<optgroup label="' + label + '">' + list.map(personOption).join("") + '</optgroup>' : "";
  return '<section class="panel" id="organizers"><h2>Organizers</h2><p class="note">' + (fixed || "Organizers can change and run this event as you can. You can add people from your own events here. They can only run it if Ember's admins have given them organizer access." + (live ? " While the event is live nobody can be removed." : "")) + '</p><ul>' + rows + '</ul>'
    + (fixed ? "" : '<form id="organizer-add" class="inline">' + pickSomeone(group("Organizes with you", others.filter((p) => p.organizer)) + group("Players of your events", others.filter((p) => !p.organizer)), "Add an organizer") + '<button>Add organizer</button></form>') + '</section>';
}
/** After a change only this panel is drawn again: the settings above it may hold what is not saved yet. */
function organizerHandlers(t) {
  const save = async (organizers, done) => {
    t.organizers = (await act("PATCH", T(t.id), { organizers })).organizers;
    people = null;
    const known = await loadPeople();
    if ($("organizers")) { $("organizers").outerHTML = organizersPanel(t, known); organizerHandlers(t); }
    said(done);
  };
  const nameOf = async (discord) => orgName(discord, await loadPeople());
  for (const b of document.querySelectorAll("[data-org-remove]")) b.onclick = async () => {
    const gone = b.dataset.orgRemove, who = await nameOf(gone);
    if (confirm("Remove " + who + "? They can no longer run this event.")) save(t.organizers.filter((d) => d !== gone), who + " removed.").catch(() => {});
  };
  const form = $("organizer-add");
  if (!form) return;
  bindPick(form);
  form.onsubmit = async (e) => { e.preventDefault(); const added = form.discord.value, who = await nameOf(added); if (t.state === "live" && !confirm("Add " + who + " as an organizer? You cannot remove them while the event is live.")) return; save([...t.organizers, added], who + " added.").catch(() => {}); };
}
/** The buttons a set row or a "Needs you" line carries; bound again whenever either is drawn. */
function setButtons(t, name) {
  const set = (id) => t.sets.find((s) => s.id === id);
  for (const b of document.querySelectorAll("[data-call]")) b.onclick = async () => { await act("POST", T(t.id) + "/sets/" + b.dataset.call + "/call", {}); b.textContent = "Called"; };
  for (const b of document.querySelectorAll("[data-result]")) b.onclick = () => result(t, set(b.dataset.result), name).catch(() => {});
  for (const b of document.querySelectorAll("[data-noshow]")) b.onclick = () => noshow(t, set(b.dataset.noshow), name).catch(() => {});
  for (const b of document.querySelectorAll("[data-release]")) b.onclick = async () => { await act("POST", T(t.id) + "/sets/" + b.dataset.release + "/hold", { held: false }); show(t.id); };
  for (const b of document.querySelectorAll("[data-handled]")) b.onclick = async () => { await act("POST", T(t.id) + "/problems/" + encodeURIComponent(b.dataset.handled) + "/handled"); show(t.id); };
  for (const b of document.querySelectorAll("[data-goto]")) b.onclick = async () => {
    tab = "sets"; setView = null; setFind = "";
    await show(t.id);
    await games(current, set(b.dataset.goto), name);
    $("games-" + b.dataset.goto).closest("tr").scrollIntoView({ block: "center" });
  };
}
const WHY = {
  review: ["bad", "Needs review", "a game ended in a disconnect or the two games disagreed; decide it under Games"],
  waiting: ["planned", "Not started", "both players are known but nobody started it"],
  held: ["", "Held", "you are holding it"],
  not_reached: ["planned", "Not messaged", "the bot could not send the match link privately to"],
};
/** What needs the organizers now: games to decide, likely no-shows, held sets, and before the start who is not linked or checked in. */
async function attention(t, name) {
  const a = t.attention ?? await api("GET", T(t.id) + "/attention");
  const review = a.sets.filter((s) => s.reason === "review").length;
  if ($("tile-review")) { $("tile-review").innerHTML = '<b>' + review + '</b><span>sets in review</span>'; $("tile-review").classList.toggle("hot", review > 0); }
  const box = $("attention");
  if (!box) return;
  const line = (cls, label, what, note, buttons) => '<li class="row"><span class="tag ' + cls + '">' + label + '</span><span class="grow"><b>' + what + '</b> <span class="note">· ' + note + '</span></span>' + buttons + '</li>';
  const firstReview = a.sets.find((s) => s.reason === "review" && !s.leg);
  const rows = a.sets.map((s) => line(WHY[s.reason][0], WHY[s.reason][1], esc(s.round_label) + ': ' + esc(s.players.join(" vs ")), WHY[s.reason][2] + (s.reason === "waiting" && s.since ? " for " + ago(s.since) : "") + (s.reason === "not_reached" ? " " + esc(s.not_reached.join(", ")) + "; they still see it in Ember under Tournaments, My matches" : ""),
    s.leg ? "" : s.reason === "held" ? '<button data-release="' + esc(s.set) + '">Let go</button>' : s.reason === "review" ? '<button class="' + (s === firstReview ? "primary" : "") + '" data-goto="' + esc(s.set) + '">Open games</button>' : '<button data-call="' + esc(s.set) + '">Call again</button><button data-noshow="' + esc(s.set) + '">No-show…</button>'));
  rows.unshift(...a.problems.map((p) => line("bad", "Problem reported", esc(p.round_label) + ': ' + esc(p.players.join(" vs ")), esc(p.from) + " wrote " + ago(p.since) + " ago: " + esc(p.text), handledButton(p))));
  if (a.discord_problem) rows.push(line("bad", "Discord", "Ember bot can't post in this channel", esc(a.discord_problem) + "; give the bot Send Messages and Embed Links there (Channel settings, Permissions)", ""));
  for (const g of a.gave_up || []) rows.push(g.reason === "left"
    ? line("", "Left", esc(g.name) + " left the tournament", "on the site, " + ago(g.since) + " ago; every set left to them went to their opponent", "")
    : line("", "Forfeited", esc(g.name) + " forfeited " + esc(g.round_label), "on the site, " + ago(g.since) + " ago; " + esc(g.players.filter((p) => p !== g.name).join("")) + " goes on", ""));
  if (a.unlinked.length) rows.push(a.test_players ? line("planned", "No Ember ID", esc(a.unlinked.join(", ")), "joins as a test player: you report their sets by hand here", "")
    : line("bad", "No Ember ID", esc(a.unlinked.join(", ")), "left out of the bracket unless they connect this Discord account in Ember (Online play, Tournaments, Setup, Discord) before you start", ""));
  if (a.not_checked_in.length) rows.push(line("planned", "Not checked in", esc(a.not_checked_in.join(", ")), "left out when you start; check them in under Entrants", ""));
  if (a.no_team && a.no_team.length) rows.push(line("planned", "No team", esc(a.no_team.length + (a.no_team.length === 1 ? " player" : " players") + " without a team: " + a.no_team.join(", ")), "left out when you start unless they join a team; put them in one under Teams", ""));
  box.innerHTML = rows.length ? '<section class="panel needs"><h2>Needs you <span class="tag ember">' + rows.length + '</span></h2><ul>' + rows.join("") + '</ul></section>' : t.state === "live" ? '<section class="panel"><h2>Needs you</h2><p class="note">Nothing right now. Games to decide, problems players report and sets not started after ' + a.waiting_minutes + ' minutes show up here.</p></section>' : "";
  setButtons(t, name);
}
const levelScores = () => Number($("score-0").value) === Number($("score-1").value) ? "A set needs a winner: the scores cannot be equal." : "";
/** A set's result typed in: one played on stream, off Ember or held. */
async function result(t, set, name) {
  const [a, b] = set.entries;
  const field = (i, entry) => '<label>' + name(entry) + ' <input id="score-' + i + '" type="number" min="0" max="20" value="0" style="width: 5em"></label>';
  const ok = await ask("Result of " + set.round_label, "Games each player won, first to " + t.games_to_win + ". The reason is optional.", false, "Save result", '<div class="row">' + field(0, a) + field(1, b) + '</div>', levelScores);
  if (ok === null) return;
  const s0 = Number($("score-0").value), s1 = Number($("score-1").value);
  const scores = {}; scores[a] = s0; scores[b] = s1;
  await act("POST", T(t.id) + "/sets/" + set.id + "/result", { winner: s0 > s1 ? a : b, scores });
  show(t.id);
}
/** A set given to the player who showed up; the other is out of this set, or of the event when disqualified. */
async function noshow(t, set, name) {
  const [a, b] = set.entries;
  const absent = () => document.querySelector("input[name=absent]:checked");
  const pick = (entry) => '<label><input type="radio" name="absent" value="' + esc(entry) + '"> ' + name(entry) + ' did not show</label>';
  const why = await ask("No-show in " + set.round_label, "The player who showed goes on. A no-show loses this set only; disqualifying takes them out of the event.", false, "Give the set away", '<fieldset class="choice" style="margin-bottom: 10px">' + pick(a) + pick(b) + '</fieldset><label><input type="checkbox" id="dq"> Disqualify them from the event</label>', () => absent() ? "" : "Choose who did not show.");
  if (why === null) return;
  await act("POST", T(t.id) + "/sets/" + set.id + "/forfeit", { winner: absent().value === a ? b : a, why: $("dq").checked ? "dq" : "no_show", ...(why ? { reason: why } : {}) });
  show(t.id);
}
/** A decided set's winner and games, changed with a reason; another winner only while their next sets have not started. */
async function correct(t, set, name) {
  const [a, b] = set.entries;
  const field = (i, entry) => '<label>' + name(entry) + ' <input id="score-' + i + '" type="number" min="0" max="20" value="' + (set.scores ? set.scores[i] : 0) + '" style="width: 5em"></label>';
  const why = await ask("Correct " + set.round_label, "Now " + (set.scores ? set.scores.join(" - ") : FORFEIT[set.forfeit]) + ". The winner is who has more games.", true, "Correct it", '<div class="row">' + field(0, a) + field(1, b) + '</div>',
    () => levelScores() || (t.state === "finished" && (Number($("score-0").value) > Number($("score-1").value) ? a : b) !== set.winner ? "The event is over: the winner stays, only the games can change." : ""));
  if (why === null) return;
  const s0 = Number($("score-0").value), s1 = Number($("score-1").value);
  const scores = {}; scores[a] = s0; scores[b] = s1;
  await api("POST", T(t.id) + "/sets/" + set.id + "/correction", { winner: s0 > s1 ? a : b, scores, reason: why }, foreign() ? why : undefined);
  show(t.id);
}
function closeGames(id) {
  $("games-" + id).innerHTML = "";
  for (const b of document.querySelectorAll('[data-games="' + id + '"]')) b.setAttribute("aria-expanded", "false");
}
/** A set's games from its Ember match, each decided, drawn or left without a result here. */
async function games(t, set, name) {
  const path = T(t.id) + "/sets/" + set.id;
  const { revision, games } = await api("GET", path + "/games");
  const box = $("games-" + set.id);
  const [p1, p2] = set.entries.map((entry) => name(entry) + " won");
  const words = { p1_win: p1, p2_win: p2, draw: "Draw", voided: "No result", review: "Needs a decision", permitted: "Being played", aborted: "Stopped before the end" };
  const decide = (label, body, look = "") => '<button class="' + look + '" data-body="' + esc(JSON.stringify(body)) + '">' + label + '</button> ';
  const result = (game) => decide(p1, { kind: "game_result", winner_slot: 0, ...game }) + decide(p2, { kind: "game_result", winner_slot: 1, ...game });
  // An accepted game says how it ended; any other says how it stands, whatever was reported before.
  box.innerHTML = '<ol>' + games.map((g, i) => { const word = g.state === "accepted" ? g.outcome : g.state; return '<li><p>Game ' + (g.seq ?? i + 1) + ': <b>' + (words[word] ?? esc(word)) + '</b></p>'
    + (g.state === "review" ? '<div class="actions">' + result({ attempt_id: g.attempt_id }) + decide("Draw", { kind: "game_result", draw: true, attempt_id: g.attempt_id }) + '</div>' : "")
    + (g.state === "accepted" ? '<div class="actions">' + decide("No result", { kind: "void_game", attempt_id: g.attempt_id }, "danger") + '</div>' : "") + '</li>'; }).join("") + '</ol>'
    + (set.status === "open" ? '<div class="actions" role="group" aria-label="Add a game"><span class="small">Add a game</span>' + result({}) + '</div>' : "");
  for (const b of document.querySelectorAll('[data-games="' + set.id + '"]')) b.setAttribute("aria-expanded", "true");
  for (const b of box.querySelectorAll("[data-body]")) b.onclick = async () => {
    if (b.className === "danger" && !confirm("Take this game's result away? The set's score follows.")) return;
    await act("POST", path + "/adjudications", { reason: REASON, expected_revision: String(revision), ...JSON.parse(b.dataset.body) });
    show(t.id);
  };
}
/** The page a hash names: a league, series or team screen, the home, Create, or one tournament, on the tab its ?tab= names. Someone who does not organize has their teams, and nothing else here. */
function route() {
  const [path, query] = decodeURIComponent(location.hash.slice(1)).split("?");
  tab = new URLSearchParams(query).get("tab") ?? "run";
  if (!ME.organizer) $("become").hidden = path.startsWith("team/");
  const page = !ME.organizer ? (path.startsWith("team/") ? dashRoute() : myTeams()) : dashRoute() ?? (path === "" ? home() : path === "create" ? create("tournament", query) : path.startsWith("create/") ? create(path.slice(7), query) : show(path));
  scrollTo(0, 0);
  return page.catch(() => {});
}
onhashchange = route;
route();`;
