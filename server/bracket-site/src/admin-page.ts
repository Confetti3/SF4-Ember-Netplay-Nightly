// The admins' page (/admin): overview, organizers and invites, every
// tournament, and the admin log, on the routes in admin.ts. One page; its
// script draws the section the address names (#organizers ...).
import { API } from "./desk.ts";
import { QA_RESULTS_VIEW } from "./qa/admin-view.ts";
import { foot, head } from "./style.ts";

/** `who`: the signed-in Discord name and whether they are an admin, or null when no one is. */
export function adminPage(who: { name: string; admin: boolean } | null): string {
  const body = !who
    ? `<section class="hero"><h1>Admin</h1><p>Sign in with the Discord account named as an admin.</p><a class="button primary" href="/signin?back=/admin">Sign in with Discord</a></section>`
    : !who.admin
      ? `<section class="hero"><h1>Admins only</h1><p>This account is not one of the site's admins.</p><a class="button" href="/desk">Back to the desk</a></section>`
      : `<div id="admin" style="width: 100%; display: flex; flex-direction: column; gap: 16px">
<div class="titlebar"><div><span class="eyebrow">Ember tournaments</span><h1>Admin</h1></div><span class="tag" id="admins"></span></div>
<nav class="tabs" aria-label="Admin sections">${SECTIONS.map(([key, label]) => `<a href="#${key}" data-section="${key}">${label}</a>`).join("")}</nav>
<p class="toast error" id="error" role="alert"></p>
<p class="toast" id="said" role="status"></p>
<div id="section" style="display: flex; flex-direction: column; gap: 16px"></div></div>
<dialog id="ask"><form method="dialog" id="ask-form" style="display: flex; flex-direction: column; gap: 12px">
<h2 id="ask-title" style="margin: 0; font-size: 18px; color: var(--ivory); letter-spacing: 0; text-transform: none"></h2>
<p id="ask-text" class="note"></p>
<label style="flex-direction: column; align-items: stretch">Reason <textarea id="ask-note" rows="3" maxlength="500"></textarea></label>
<p class="actions" style="justify-content: flex-end"><button value="cancel" formnovalidate class="ghost">Cancel</button><button value="ok" class="primary" id="ask-ok">Confirm</button></p>
</form></dialog>
<script>${SCRIPT}</script>`;
  return `${head("Ember admin", `<style>${STYLE}</style>`, { name: who?.name ?? null, signIn: true, here: "/admin", admin: !!who?.admin })}
${body}
${foot()}`;
}

/** On a phone Open and More stay in every tournament's row, and an open More takes a line of its own. */
const STYLE = `.log a { display: inline-flex; align-items: center; min-height: 44px; } @media (max-width: 640px) { main table.brief td:last-child:not(:has(button)) { display: block; } main table.brief td:last-child:has(.more[open]) { flex-basis: 100%; } }`;

const SECTIONS: [string, string][] = [
  ["overview", "Overview"],
  ["organizers", "Organizers"],
  ["tournaments", "All tournaments"],
  ["log", "Admin log"],
  ["qa", "Test results"],
];

const SCRIPT = `${API}
const STATES = { draft: "Draft", planned: "Planned", sign_ups: "Sign-ups open", check_in: "Check-in", live: "Live", finished: "Finished", archived: "Archived", cancelled: "Cancelled" };
const T = (id) => "/tournaments/" + encodeURIComponent(id);
const tag = (cls, text) => '<span class="tag ' + esc(cls) + '">' + esc(text) + '</span>';
const when = (at) => at ? new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
const who = (p) => esc(p.name || p.discord);
/** Asks for a reason in the dialog; null when cancelled. */
function ask(title, text, required, ok) {
  return new Promise((resolve) => {
    $("ask-title").textContent = title; $("ask-text").textContent = text || ""; $("ask-note").value = "";
    $("ask-note").required = !!required; $("ask-ok").textContent = ok || "Confirm";
    $("ask").onclose = () => resolve($("ask").returnValue === "ok" ? $("ask-note").value.trim() : null);
    $("ask").showModal();
  });
}
const LOG_TEXT = {
  "invite.make": (r) => "Made an invite code" + (r.note ? "" : ""),
  "invite.withdraw": () => "Withdrew an invite code",
  "organizer.add": (r) => "Made " + esc(r.target_name || r.target) + " an organizer",
  "organizer.restore": (r) => "Gave " + esc(r.target_name || r.target) + " organizer access back",
  "organizer.remove": (r) => "Removed organizer access from " + esc(r.target_name || r.target),
  "request.decline": (r) => "Declined " + esc(r.target_name || r.target) + "'s request to organize",
  "official.set": (r) => "Made " + link(r) + " official",
  "official.revoke": (r) => "Revoked official for " + link(r),
  "score.correct": (r) => "Corrected set " + esc(r.target) + " in " + link(r),
  "tournament.change": (r) => "Changed " + link(r) + ": " + esc(r.target),
};
const link = (r) => '<a href="/desk#' + esc(r.tournament) + '">' + esc(r.title || r.tournament) + '</a>';
const logLine = (r) => (LOG_TEXT[r.action] ? LOG_TEXT[r.action](r) : esc(r.action + " " + r.target));

async function overview() {
  const o = await api("GET", "/admin/overview");
  $("admins").textContent = "Admins: " + o.admins.map((a) => a.name || a.discord).join(", ");
  const box = (n, label, hot) => '<div' + (hot ? ' class="hot"' : "") + '><b>' + n + '</b>' + label + '</div>';
  const item = (a) => {
    if (a.kind === "request") return '<li class="row">' + tag("planned", "Request") + '<span class="grow"><b>' + esc(a.name) + '</b> asks to organize: ' + esc(a.message) + '</span><a class="button" href="#organizers">Review</a></li>';
    if (a.kind === "stuck") return '<li class="row">' + tag("planned", "Quiet") + '<span class="grow"><b>' + esc(a.title) + '</b>: live, nothing happened since ' + esc(when(a.since)) + '. Run by ' + esc(a.organizers.join(", ")) + '.</span><a class="button" href="/desk#' + esc(a.tournament) + '">Open</a></li>';
    return '<li class="row">' + tag("", "Stale") + '<span class="grow"><b>' + esc(a.title) + '</b>: still ' + esc(STATES[a.state]) + ', it was to start ' + esc(when(a.starts_at)) + '.</span><button class="danger" data-close="' + esc(a.tournament) + '" data-title="' + esc(a.title) + '">Close it</button></li>';
  };
  $("section").innerHTML = '<div class="stats">' + box(o.counts.organizers, "organizers") + box(o.counts.live, "tournaments live") + box(o.counts.sign_ups, "in sign-ups") + box(o.attention.length, "need an admin", o.attention.length > 0) + '</div>'
    + '<section class="panel' + (o.attention.length ? " hot" : "") + '"><h2>Needs an admin</h2>' + (o.attention.length ? '<ul>' + o.attention.map(item).join("") + '</ul>' : '<p class="note">Nothing waits for an admin.</p>') + '</section>'
    + '<section class="panel"><h2>Latest from admins</h2>' + (o.log.length ? '<ul class="log">' + o.log.map((r) => '<li><b>' + esc(r.by_name) + '</b> ' + logLine(r) + (r.note ? ': <span class="note">' + esc(r.note) + '</span>' : "") + ' <span class="note">· ' + esc(when(r.at)) + '</span></li>').join("") + '</ul>' : '<p class="note">No admin changes yet.</p>')
    + '<p class="actions"><a class="button ghost" href="#log">Whole admin log</a></p></section>';
  bindClose();
}

function bindClose() {
  for (const b of document.querySelectorAll("[data-close]")) b.onclick = async () => {
    const why = await ask("Close " + b.dataset.title + "?", "It is cancelled. Your reason goes in the admin log, which only admins read; its organizers do not see it.", true, "Close it");
    if (why === null) return;
    await api("PUT", T(b.dataset.close) + "/state", { action: "cancel" }, why);
    said("Closed " + b.dataset.title + "."); route();
  };
}

async function organizers() {
  const o = await api("GET", "/admin/organizers");
  const row = (g) => '<tr><td><b>' + who(g) + '</b> ' + (g.admin ? tag("admin", "Admin") : "") + (g.removed ? tag("bad", "Removed") : "") + '<br><span class="note">' + esc(g.discord) + '</span></td>'
    + '<td class="note">' + esc(when(g.since)) + (g.added_by ? '<br>by ' + esc(g.added_by) : "") + (g.removed ? '<br>removed by ' + esc(g.removed.by) + ': ' + esc(g.removed.note) : "") + '</td>'
    + '<td>' + g.tournaments + '</td><td>' + g.live + '</td><td class="note">' + esc(when(g.last_active)) + '</td>'
    + '<td style="text-align: right; white-space: nowrap"><a class="button" href="#tournaments?organizer=' + esc(g.discord) + '">Tournaments</a> '
    + (g.admin ? "" : g.removed ? '<button data-restore="' + esc(g.discord) + '" data-name="' + who(g) + '">Give access back</button>' : '<button class="danger" data-remove="' + esc(g.discord) + '" data-name="' + who(g) + '">Remove access</button>') + '</td></tr>';
  $("section").innerHTML = '<div class="row" style="align-items: stretch">'
    + '<form id="invite" class="grow"><h2 style="margin: 0">Invite an organizer</h2><p class="note">A code works once. Send it on Discord; they enter it on the Desk or in the game.</p>'
    + '<label class="stack">For <input name="note" maxlength="120" placeholder="their Discord name"></label><button class="primary">Make a code</button><div id="code"></div></form>'
    + '<section class="grow"><h2 style="margin: 0">Codes not used yet</h2>' + (o.invites.length ? o.invites.map((i) => '<div class="row"><span class="grow">' + (i.note ? "for " + esc(i.note) : "No note") + ' <span class="note">· by ' + esc(i.made_by) + ', ' + esc(when(i.made_at)) + '</span></span><button class="danger" data-withdraw="' + esc(i.id) + '">Withdraw</button></div>').join("") : '<p class="note">None.</p>') + '</section></div>'
    + (o.requests.length ? '<section class="panel hot"><h2>Asking to organize</h2><ul>' + o.requests.map((q, i) => '<li class="row"><span class="grow"><b>' + esc(q.name) + '</b> <span class="note">· ' + esc(when(q.at)) + '</span><br>' + esc(q.message) + '</span><button class="' + (i ? "" : "primary") + '" data-restore="' + esc(q.discord) + '" data-name="' + esc(q.name) + '" data-new="1">Make organizer</button><button class="danger" data-decline="' + esc(q.discord) + '" data-name="' + esc(q.name) + '">Decline</button></li>').join("") + '</ul></section>' : "")
    + '<section class="panel"><h2>Organizers</h2><div class="wide" style="display: block"><table><thead><tr><th>Organizer</th><th>Since</th><th>Tournaments</th><th>Live now</th><th>Last active</th><th><span class="note" style="position: absolute; left: -9999px">Actions</span></th></tr></thead><tbody>'
    + o.organizers.map(row).join("") + '</tbody></table></div>'
    + '<p class="note">Removing access stops them making or changing tournaments. Their live ones keep running; an admin finishes or closes them.</p></section>';
  $("invite").onsubmit = async (e) => {
    e.preventDefault();
    const { code } = await api("POST", "/admin/invites", { note: e.target.note.value });
    $("code").innerHTML = '<p class="row" style="padding: 10px 12px; border: 1px solid #4f6b4c; border-radius: 6px"><code class="code grow" id="the-code">' + esc(code) + '</code><button type="button" id="copy">Copy</button></p><p class="note">Shown once. Withdraw it below if it goes astray.</p>';
    $("copy").onclick = () => navigator.clipboard.writeText(code).then(() => { $("copy").textContent = "Copied"; });
  };
  for (const b of document.querySelectorAll("[data-withdraw]")) b.onclick = async () => { await api("DELETE", "/admin/invites/" + b.dataset.withdraw, {}); route(); };
  for (const b of document.querySelectorAll("[data-remove]")) b.onclick = async () => {
    const why = await ask("Remove " + b.dataset.name + "'s organizer access?", "They can no longer make or change tournaments.", true, "Remove access");
    if (why === null) return;
    await api("DELETE", "/admin/organizers/" + b.dataset.remove, { note: why }); said("Removed " + b.dataset.name + "."); route();
  };
  for (const b of document.querySelectorAll("[data-restore]")) b.onclick = async () => {
    const why = await ask((b.dataset.new ? "Make " : "Give access back to ") + b.dataset.name + (b.dataset.new ? " an organizer?" : "?"), "", false, "Confirm");
    if (why === null) return;
    await api("PUT", "/admin/organizers/" + b.dataset.restore, { note: why }); said(b.dataset.name + " organizes now."); route();
  };
  for (const b of document.querySelectorAll("[data-decline]")) b.onclick = async () => {
    const why = await ask("Decline " + b.dataset.name + "'s request?", "", false, "Decline");
    if (why === null) return;
    await api("DELETE", "/admin/requests/" + b.dataset.decline, { note: why }); route();
  };
}

const FILTERS = [["", "All"], ["live", "Live"], ["sign_ups", "Sign-ups"], ["draft", "Drafts"], ["finished", "Finished"], ["cancelled", "Cancelled"]];
async function tournaments(params) {
  const q = new URLSearchParams(params);
  const o = await api("GET", "/admin/tournaments?" + q);
  const state = q.get("state") || "";
  // The row's main action is Open; the rest open in place under More, left out when there is nothing in it.
  const more = (t) => {
    const of = '" data-title="' + esc(t.title) + '">';
    const actions = (t.official ? '<button class="danger" data-unofficial="' + esc(t.id) + of + 'Revoke official</button>' : ["finished", "archived", "cancelled"].includes(t.state) ? "" : '<button data-official="' + esc(t.id) + of + 'Make official</button>')
      + (["draft", "planned", "sign_ups", "check_in", "live"].includes(t.state) && t.stale ? '<button class="danger" data-close="' + esc(t.id) + of + 'Close</button>' : "");
    return actions ? ' <details class="more"><summary class="button ghost" aria-label="More for ' + esc(t.title) + '">More</summary><div class="actions">' + actions + '</div></details>' : "";
  };
  const row = (t) => '<tr><td><a href="/desk#' + esc(t.id) + '"><b>' + esc(t.title) + '</b></a><br><span class="note">' + ({ double: "Double elim", swiss: "Swiss", round_robin: "Round robin" }[t.format] ?? "Single elim") + ' · FT' + t.games_to_win + '</span> ' + (t.official ? tag("official", "Official") : "") + '</td>'
    + '<td>' + t.organizers.map(who).join(", ") + '</td>'
    + '<td>' + tag(t.state, STATES[t.state] || t.state) + (t.stale ? " " + tag("", "Stale") : "") + '</td>'
    + '<td data-unit="players">' + t.entrants + (t.cap ? " / " + t.cap : "") + '</td><td data-unit="sets">' + (t.sets.all ? t.sets.done + " / " + t.sets.all : '<span class="note">-</span>') + '</td>'
    + '<td class="note">' + esc(when(t.starts_at)) + '</td>'
    + '<td style="text-align: right; white-space: nowrap"><a class="button" href="/desk#' + esc(t.id) + '">Open</a>' + more(t) + '</td></tr>';
  $("section").innerHTML = '<div class="row"><div class="chips" role="group" aria-label="State">' + FILTERS.map(([key, label]) => '<button data-state="' + key + '" aria-pressed="' + (key === state) + '">' + label + '</button>').join("") + '</div>'
    + '<label class="stack" style="margin-left: auto">Organizer <select id="org"><option value="">Everyone</option>' + o.organizers.map((g) => '<option value="' + esc(g.discord) + '"' + (q.get("organizer") === g.discord ? " selected" : "") + '>' + who(g) + '</option>').join("") + '</select></label>'
    + '<label class="stack">Find <input id="find" placeholder="Title or player" value="' + esc(q.get("q") || "") + '"></label></div>'
    + (o.tournaments.length ? '<div class="table"><table class="brief"><thead><tr><th>Tournament</th><th>Organizer</th><th>State</th><th>Players</th><th>Sets</th><th>Starts</th><th><span style="position: absolute; left: -9999px">Actions</span></th></tr></thead><tbody>' + o.tournaments.map(row).join("") + '</tbody></table></div>' : '<p class="note">No tournaments here.</p>')
    + '<p class="note">Open shows the organizer\\'s own desk page with your admin rights. What you change there asks for a reason and goes in the admin log.</p>';
  const go = (key, value) => { if (value) q.set(key, value); else q.delete(key); location.hash = "tournaments" + (q.toString() ? "?" + q : ""); };
  for (const b of document.querySelectorAll("[data-state]")) b.onclick = () => go("state", b.dataset.state);
  $("org").onchange = (e) => go("organizer", e.target.value);
  $("find").onchange = (e) => go("q", e.target.value.trim());
  for (const b of document.querySelectorAll("[data-official]")) b.onclick = async () => {
    const why = await ask("Make " + b.dataset.title + " official?", "This only adds an Official tag to its page and listings. It changes no results, awards or titles.", false, "Make official");
    if (why === null) return;
    await api("PUT", "/admin/tournaments/" + encodeURIComponent(b.dataset.official) + "/official", { official: true, note: why }); route();
  };
  for (const b of document.querySelectorAll("[data-unofficial]")) b.onclick = async () => {
    const why = await ask("Revoke official for " + b.dataset.title + "?", "", true, "Revoke");
    if (why === null) return;
    await api("PUT", "/admin/tournaments/" + encodeURIComponent(b.dataset.unofficial) + "/official", { official: false, note: why }); route();
  };
  bindClose();
}

const KINDS = [["", "Everything"], ["score", "Scores"], ["tournament", "Tournament changes"], ["organizer", "Organizers"], ["invite", "Invites"], ["request", "Requests"], ["official", "Official"]];
async function log(params) {
  const q = new URLSearchParams(params);
  const o = await api("GET", "/admin/log?" + q);
  const admins = (await api("GET", "/admin/overview")).admins;
  $("section").innerHTML = '<div class="row"><label class="stack">Who <select id="by"><option value="">All admins</option>' + admins.map((a) => '<option value="' + esc(a.discord) + '"' + (q.get("by") === a.discord ? " selected" : "") + '>' + who(a) + '</option>').join("") + '</select></label>'
    + '<label class="stack">What <select id="kind">' + KINDS.map(([k, l]) => '<option value="' + k + '"' + ((q.get("kind") || "") === k ? " selected" : "") + '>' + l + '</option>').join("") + '</select></label></div>'
    + (o.log.length ? '<div class="table"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Why</th></tr></thead><tbody>'
      + o.log.map((r) => '<tr><td class="note" style="white-space: nowrap">' + esc(when(r.at)) + '</td><td>' + esc(r.by_name) + '</td><td>' + logLine(r) + '</td><td class="note">' + esc(r.note) + '</td></tr>').join("") + '</tbody></table></div>' : '<p class="note">Nothing logged here yet.</p>')
    + '<p class="row"><span class="note grow">Rows are never changed or removed.</span>' + (o.more ? '<button id="older">Older</button>' : "") + '</p>';
  const go = (key, value) => { if (value) q.set(key, value); else q.delete(key); q.delete("before"); location.hash = "log" + (q.toString() ? "?" + q : ""); };
  $("by").onchange = (e) => go("by", e.target.value);
  $("kind").onchange = (e) => go("kind", e.target.value);
  if ($("older")) $("older").onclick = () => { q.set("before", String(o.log.at(-1).n)); location.hash = "log?" + q; };
}

${QA_RESULTS_VIEW}
const VIEWS = { overview, organizers, tournaments, log, qa };
function route() {
  const [name, params] = (location.hash.slice(1) || "overview").split("?");
  const view = VIEWS[name] ? name : "overview";
  for (const a of document.querySelectorAll("[data-section]")) {
    const on = a.dataset.section === view;
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  return VIEWS[view](params || "").catch(() => {});
}
onhashchange = () => { said(""); route(); };
if (!$("admins").textContent) api("GET", "/admin/overview").then((o) => { $("admins").textContent = "Admins: " + o.admins.map((a) => a.name || a.discord).join(", "); }).catch(() => {});
route();`;
