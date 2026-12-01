// The organizers' desk: their tournaments run from a browser signed in with
// Discord, on the site's own routes (the session cookie; writes carry the
// site's Origin). One page; its script draws the list and one tournament.
import { LEAGUE_DESK, TEAM_DESK } from "./desk-leagues.ts";
import { escape } from "./page.ts";
import { foot, head } from "./style.ts";

/** `who`: the signed-in Discord account, its name and whether they organize or are an admin, or null when no one is. */
export function deskPage(who: { name: string; organizer: boolean; admin?: boolean; discord?: string | null } | null): string {
  const me = JSON.stringify({ discord: who?.discord ?? null, admin: !!who?.admin }).replace(/</g, "\\u003c");
  const body = !who
    ? `<section class="hero"><span class="eyebrow">Tournament desk</span><h1>Run your tournaments here</h1><p>Create brackets, open sign-ups and follow every set as it is played in Ember. Sign in with the Discord account you use in Ember.</p><a class="button primary big" href="/signin?back=/desk">Sign in with Discord</a></section>`
    : !who.organizer
      ? `<section class="hero"><span class="eyebrow">Tournament desk</span><h1>Become an organizer</h1><p>Ember's admins hand out organizer access. Tell them what you would like to run, or enter the invite code they sent you.</p>
<div class="split-2" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; width: 100%">
<form id="request" style="background: var(--deep)"><h3>Ask the admins</h3><label style="flex-direction: column; align-items: stretch">What would you like to organize? <textarea name="message" rows="4" maxlength="500" required placeholder="A weekly FT2 for the EU scene, about 16 players"></textarea></label><button class="primary">Send request</button></form>
<form id="redeem" style="background: var(--deep)"><h3>Have an invite?</h3><label style="flex-direction: column; align-items: stretch">Invite code <input name="code" required pattern="[A-Za-z0-9_-]{1,64}" autocomplete="off" spellcheck="false"></label><button>Become an organizer</button></form></div>
<p id="said" role="status" class="note"></p><p class="error" id="error" role="alert"></p></section><script>${REDEEM}</script>`
      : `<p class="error" id="error" role="alert"></p><div id="desk"></div>${ASK_DIALOG}<script>const ME = ${me};
${DESK}</script>`;
  return `${head("Ember desk", "", { name: who?.name ?? null, signIn: true, here: "/desk", admin: !!who?.admin })}
${body}
${foot}`;
}

/** The fetch the desk's and the admin page's scripts share: the site's own JSON, or its error shown. `reason`: an admin's, for a change to a tournament they do not organize. */
export const API = `const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
async function api(method, path, body, reason) {
  $("error").textContent = "";
  const headers = body ? { "content-type": "application/json" } : {};
  if (reason) headers["x-admin-reason"] = encodeURIComponent(reason);
  const r = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  const t = await r.text();
  const v = t ? JSON.parse(t) : {};
  if (!r.ok) { $("error").textContent = v.error || "Failed (" + r.status + ")"; throw new Error(v.error); }
  return v;
}`;

const REDEEM = `${API}
$("redeem").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/organizer-invites/redeem", { code: e.target.code.value }); location.reload(); };
$("request").onsubmit = async (e) => { e.preventDefault(); await api("POST", "/organizer-requests", { message: e.target.message.value }); $("said").textContent = "Sent. An admin answers on Discord."; e.target.reset(); };`;

/** The dialog that asks for a reason: an admin's, and a score correction's. */
const ASK_DIALOG = `<dialog id="ask"><form method="dialog" style="display: flex; flex-direction: column; gap: 12px">
<h2 id="ask-title" style="margin: 0; font-size: 18px; color: var(--ivory); letter-spacing: 0; text-transform: none"></h2>
<p id="ask-text" class="note"></p><div id="ask-extra"></div>
<label style="flex-direction: column; align-items: stretch">Reason <textarea id="ask-note" rows="3" maxlength="500"></textarea></label>
<p class="actions" style="justify-content: flex-end"><button value="cancel" formnovalidate class="ghost">Cancel</button><button value="ok" class="primary" id="ask-ok">Confirm</button></p>
</form></dialog>`;

const DESK = `${API}
${LEAGUE_DESK}
${TEAM_DESK}
const EDITABLE = ["draft", "planned", "sign_ups", "check_in"];
const STATES = { draft: "Draft", planned: "Planned", sign_ups: "Sign-ups open", check_in: "Check-in open", live: "Live", finished: "Finished", archived: "Archived", cancelled: "Cancelled" };
const LABELS = { plan: "Plan it", open_sign_ups: "Open sign-ups", close_sign_ups: "Close sign-ups", open_check_in: "Open check-in", reopen_sign_ups: "Reopen sign-ups", start: "Start the bracket", reset: "Reset bracket", archive: "Archive", cancel: "Cancel event" };
/** The move that takes the event on, shown big; the rest are smaller, and the ones that undo are marked. */
const NEXT = ["plan", "open_sign_ups", "open_check_in", "start", "archive"];
const UNDO = ["reset", "cancel"];
const REASON = "Decided at the tournament desk";
/** The organizer's own clock: the desk shows and takes times in it, the site keeps UTC. */
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const two = (n) => String(n).padStart(2, "0");
const localInput = (iso) => { if (!iso) return ""; const d = new Date(iso); return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" + two(d.getHours()) + ":" + two(d.getMinutes()); };
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
const FORFEIT = { no_show: "No-show", dq: "DQ", withdrew: "Withdrew" };
const SET_STATUS = { open: "Ready to play", pending: "Waiting for players", decided: "Done" };
/** Sets to act on first, then those still to come, then those done, each in bracket order. */
const RANK = { open: 0, pending: 1, decided: 2 };
const bySet = (a, b) => RANK[a.status] - RANK[b.status] || (a.round < 0 ? 100 - a.round : a.round) - (b.round < 0 ? 100 - b.round : b.round) || a.position - b.position;
const T = (id) => "/tournaments/" + encodeURIComponent(id);
const tag = (state) => '<span class="tag ' + esc(state) + '">' + esc(STATES[state] ?? state) + '</span>';
let tab = "run";
const HINTS = { draft: "Set the format and date under Settings, then plan it so players can see it.", planned: "Players can see it. Open sign-ups when you are ready.", sign_ups: "Share the public page; players sign up there with Discord.", check_in: "Players check in on the public page. Start the bracket when enough are in.", live: "Sets report themselves from the game. Hold, call or correct sets under Matches.", finished: "It is over. The results page is public.", cancelled: "It was cancelled." };
/** The tournament shown, and whether it is someone else's that an admin changes: then each change asks why. */
let current = null;
const foreign = () => !!current && ME.admin && !current.organizers.includes(ME.discord);
function ask(title, text, required, ok, extra) {
  return new Promise((resolve) => {
    $("ask-title").textContent = title; $("ask-text").textContent = text || ""; $("ask-extra").innerHTML = extra || ""; $("ask-note").value = "";
    $("ask-note").required = !!required; $("ask-ok").textContent = ok || "Confirm";
    $("ask").onclose = () => resolve($("ask").returnValue === "ok" ? $("ask-note").value.trim() : null);
    $("ask").showModal();
  });
}
/** A change to the tournament shown: an admin on someone else's says why first. */
async function act(method, path, body) {
  if (!foreign()) return api(method, path, body);
  const why = await ask("Why this change?", "You are changing " + current.title + " as an admin. Its organizers see your reason, and it goes in the admin log.", true, "Change it");
  if (why === null) throw new Error("cancelled");
  return api(method, path, body, why);
}
async function list() {
  const { tournaments: all } = await api("GET", "/tournaments");
  const meta = (t) => formatName(t) + " · First to " + t.games_to_win + " · " + t.entrants.length + (t.cap ? " / " + t.cap : "") + " players";
  const done = (t) => t.sets.filter((s) => s.winner).length;
  $("desk").innerHTML = '<div class="titlebar"><div><span class="eyebrow">Tournament desk</span><h1>Your tournaments</h1></div><a class="button" href="#leagues">Leagues, series and teams</a></div>'
    + '<form id="new" class="inline"><label style="flex: 1 1 320px; flex-direction: column; align-items: stretch">New tournament <input name="title" required maxlength="100" placeholder="Ember Weekly #4"></label><button class="primary" style="align-self: flex-end">Create tournament</button></form>'
    + (all.length ? '<div class="cards">' + all.map((t) => '<a class="card" style="flex-direction: column; align-items: stretch; gap: 8px" href="#' + esc(t.id) + '"><span class="row" style="justify-content: space-between">' + tag(t.state) + (t.starts_at ? '<span class="faint" style="font-size: 13px">' + esc(new Date(t.starts_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + '</span>' : "") + '</span><strong style="font-size: 17px">' + esc(t.title) + '</strong><span class="note" style="font-size: 13px">' + meta(t) + '</span>' + (t.sets.length ? '<span class="faint" style="font-size: 13px">' + done(t) + ' of ' + t.sets.length + ' sets done</span>' : "") + '</a>').join("") + '</div>' : '<div class="empty"><b>No tournaments yet</b>Give your first one a name above; you set the format, date and sign-ups next.</div>');
  $("new").onsubmit = async (e) => { e.preventDefault(); const t = await api("POST", "/tournaments", { title: e.target.title.value }); tab = "settings"; location.hash = t.id; };
}
async function show(id) {
  const t = await api("GET", T(id));
  current = t;
  const names = new Map(t.entrants.map((e) => [e.ember_id, e.name]));
  const name = (entry) => entry ? esc(names.get(entry) ?? entry) : '<span class="note">TBD</span>';
  const done = t.sets.filter((s) => s.status === "decided").length;
  const tabs = [["run", "Run"], ["settings", EDITABLE.includes(t.state) ? "Settings" : "Rules"], ["entrants", "Entrants (" + t.entrants.length + ")"], ...(t.sets.length ? [["sets", "Matches"]] : []), ["discord", "Discord"]];
  if (!tabs.some(([key]) => key === tab)) tab = "run";
  let html = (foreign() ? '<p><a href="/admin#tournaments">← All tournaments</a></p>' : '<p><a href="#">← Your tournaments</a></p>') + '<div class="titlebar"><h1>' + esc(t.title) + '</h1>' + tag(t.state) + (t.official ? '<span class="tag official">Official</span>' : "") + '<a class="button" href="/t/' + esc(t.id) + '">Public page</a></div>'
    + (foreign() ? '<div class="banner"><span class="tag admin">Admin</span><span class="note" style="flex: 1 1 300px">Not one of your tournaments. You can do everything its organizers can; each change asks for a reason they see.</span></div>' : "")
    + '<div class="tabs" role="tablist">' + tabs.map(([key, label]) => '<button role="tab" data-tab="' + key + '" aria-selected="' + (key === tab) + '"' + (key === tab ? "" : ' tabindex="-1"') + '>' + label + '</button>').join("") + '</div>';
  const next = t.actions.filter((a) => NEXT.includes(a));
  const other = t.actions.filter((a) => !NEXT.includes(a));
  const run = '<div class="stats"><div><b>' + t.entrants.length + '</b>entrants</div><div><b>' + t.entrants.filter((e) => e.checked_in).length + '</b>checked in</div><div><b>' + done + '/' + t.sets.length + '</b>matches done</div><div><b>' + ({ double: "Double", swiss: "Swiss", round_robin: "Round robin" }[t.format] ?? "Single") + '</b>first to ' + t.games_to_win + '</div></div>'
    + (t.actions.includes("start") ? '<label>Seeding <select id="seeding"><option value="join">As listed under Entrants</option><option value="random">Random</option><option value="points">Season points</option></select></label>' : "")
    + '<div id="attention"></div>'
    + '<section><h3>Next step</h3><p class="note">' + (HINTS[t.state] ?? "") + '</p><div class="actions">' + next.map((a) => '<button class="primary big" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + other.map((a) => '<button class="' + (UNDO.includes(a) ? "danger" : "") + '" data-action="' + a + '">' + esc(LABELS[a] ?? a) + '</button>').join("")
    + (t.state === "draft" ? '<button class="danger" id="delete">Delete</button>' : "") + '</div></section>' + (t.team ? teamTies(t) : "");
  const rules = '<label style="flex-direction: column; align-items: stretch">Rules <span class="note">Shown on the public page: stages, timer, character or lag rules, what happens on a disconnect.</span><textarea name="description" rows="7" maxlength="4000">' + esc(t.description ?? "") + '</textarea></label>';
  const settings = !EDITABLE.includes(t.state) ? '<form id="rules">' + rules + '<button class="primary">Save rules</button></form>' : '<form id="settings">'
    + '<label>Title <input name="title" required maxlength="100" value="' + esc(t.title) + '"></label>'
    + formatSetting(t)
    + '<label>First to <input name="games_to_win" type="number" min="1" max="10" value="' + t.games_to_win + '"> games</label>'
    + '<label>At most <input name="cap" type="number" min="2" max="1024" value="' + (t.cap ?? "") + '" placeholder="any"> entrants</label>'
    + '<label>Starts <input name="starts_at" type="datetime-local" value="' + esc(localInput(t.starts_at)) + '"> <span class="note">your time, ' + esc(ZONE) + '; players see it in theirs</span></label>'
    + '<label><input name="check_in" type="checkbox"' + (t.check_in ? " checked" : "") + '> Check-in before the bracket</label>' + teamSetting(t) + rules + '<button class="primary">Save</button></form>';
  const before = EDITABLE.includes(t.state);
  const entrantButtons = (e, i) => (before && i > 0 ? '<button data-up="' + i + '" aria-label="Seed ' + esc(e.name) + ' higher">↑</button>' : "")
    + (before && i < t.entrants.length - 1 ? '<button data-down="' + i + '" aria-label="Seed ' + esc(e.name) + ' lower">↓</button>' : "")
    + (t.state === "check_in" ? '<button data-checkin="' + esc(e.discord) + '" data-to="' + !e.checked_in + '">' + (e.checked_in ? "Check out" : "Check in") + '</button>' : "")
    + (before ? '<button class="danger" data-remove="' + esc(e.discord) + '" data-name="' + esc(e.name) + '">Remove</button>' : "")
    + (t.state === "live" && !e.out ? '<button class="danger" data-dq="' + esc(e.discord) + '" data-name="' + esc(e.name) + '">Disqualify</button>' : "");
  const entrants = t.team ? teamEntrants(t) : (before ? '<form id="add" class="inline"><label style="flex: 1 1 220px; flex-direction: column; align-items: stretch">Discord user ID <input name="discord" required pattern="[0-9]{17,20}" inputmode="numeric" placeholder="In Discord: right-click them, Copy User ID"></label><label style="flex: 1 1 200px; flex-direction: column; align-items: stretch">Name <input name="name" required maxlength="64"></label><button class="primary" style="align-self: flex-end">Add player</button></form>' : "")
    + (t.entrants.length ? (before ? '<p class="note">This order is the seeding when you start with "As listed under Entrants".</p>' : "") + '<ul>' + t.entrants.map((e, i) => '<li class="row"><span class="faint" style="width: 2ch; text-align: right">' + (i + 1) + '</span><span class="grow"><strong>' + esc(e.name) + '</strong> '
    + (e.checked_in ? '<span class="tag live">Checked in</span> ' : "") + (e.ember_id ? "" : '<span class="tag cancelled">No Ember link</span> ') + (e.out ? '<span class="tag bad">' + (e.out.why === "dq" ? "Disqualified" : "Withdrew") + '</span>' : "") + '</span>' + entrantButtons(e, i) + '</li>').join("") + '</ul>' : '<p class="note">Nobody has signed up yet.</p>');
  const sets = '<div class="table"><table style="display: table"><thead><tr><th>Round</th><th>Players</th><th>Score</th><th>Status</th><th></th></tr></thead><tbody>' + [...t.sets].sort(bySet).map((s) => '<tr><td>' + esc(s.round_label) + '</td><td>'
    + name(s.entries[0]) + '<br>' + name(s.entries[1]) + '</td><td>' + (s.scores ? s.scores.join(" - ") : s.forfeit ? FORFEIT[s.forfeit] : "") + '</td><td>' + esc(SET_STATUS[s.status] ?? s.status) + (s.held ? " (held)" : "") + (s.underway ? ' <span class="tag live">Playing</span>' : "") + '</td><td>'
    + (s.status === "open" ? '<button data-hold="' + esc(s.id) + '" data-held="' + !s.held + '">' + (s.held ? "Release" : "Hold") + '</button> <button data-call="' + esc(s.id) + '">Call again</button> ' : "")
    + (s.status === "open" && t.state === "live" ? '<button data-result="' + esc(s.id) + '">Enter result</button> <button data-noshow="' + esc(s.id) + '">No-show…</button> ' : "")
    + (s.status === "decided" && (t.state === "live" || t.state === "finished") ? '<button data-correct="' + esc(s.id) + '">Correct score</button> ' : "")
    + (s.ember_match ? '<button data-games="' + esc(s.id) + '">Games</button>' : "") + '<div id="games-' + esc(s.id) + '"></div></td></tr>').join("") + '</tbody></table></div>';
  const discord = '<form id="webhook"><p>' + (t.discord ? '<span class="tag live">Posting</span> Announcements go to your Discord channel.' : '<span class="tag">Off</span> Announcements go only to the Ember server.') + '</p>'
    + '<p class="note">Posted: the announcement with its start time (in local time for every reader), sign-ups and check-in opening, a reminder 30 minutes before the start, each set going live, results, upsets and the podium. Players are pinged for check-in, the reminder and their own sets, never @everyone.</p>'
    + '<p class="note">In Discord: Server Settings, Integrations, Webhooks, New Webhook, pick the channel, Copy Webhook URL.</p>'
    + '<label>Channel webhook URL <input name="url" type="url" size="50" placeholder="https://discord.com/api/webhooks/..."></label><button class="primary">Set</button>' + (t.discord ? ' <button type="button" class="danger" id="unhook">Stop posting</button>' : "") + '</form>';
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
  if (form) form.onsubmit = async (e) => { e.preventDefault(); await act("PATCH", T(id), { title: form.title.value, format: form.format.value, starts_at: form.starts_at.value ? new Date(form.starts_at.value).toISOString() : null, games_to_win: Number(form.games_to_win.value), cap: form.cap.value ? Number(form.cap.value) : null, check_in: form.check_in.checked, description: form.description.value, ...groupOf(form), ...teamOf(form) }); again(); };
  if ($("rules")) $("rules").onsubmit = async (e) => { e.preventDefault(); await act("PATCH", T(id), { description: e.target.description.value }); again(); };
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
  if ($("unhook")) $("unhook").onclick = async () => { await act("PATCH", T(id), { discord_webhook: null }); again(); };
  if ($("delete")) $("delete").onclick = async () => { if (confirm("Delete " + t.title + "?")) { await act("DELETE", T(id)); location.hash = ""; } };
  for (const b of document.querySelectorAll("[data-action]")) b.onclick = async () => {
    const action = b.dataset.action;
    if (UNDO.includes(action) && !confirm(LABELS[action] + ": " + t.title + "?")) return;
    await act("PUT", T(id) + "/state", action === "start" ? { action, seeding: $("seeding").value } : { action }); again();
  };
  setButtons(t, name);
  if ($("attention")) attention(t, name).catch(() => {});
  if (t.team) teamHandlers(t, again);
  for (const b of document.querySelectorAll("[data-hold]")) b.onclick = async () => { await act("POST", T(id) + "/sets/" + b.dataset.hold + "/hold", { held: b.dataset.held === "true" }); again(); };
  for (const b of document.querySelectorAll("[data-games]")) b.onclick = () => games(t, t.sets.find((s) => s.id === b.dataset.games), name);
  for (const b of document.querySelectorAll("[data-correct]")) b.onclick = () => correct(t, t.sets.find((s) => s.id === b.dataset.correct), name).catch(() => {});
}
/** The buttons a set row or a "Needs you" line carries; bound again whenever either is drawn. */
function setButtons(t, name) {
  const set = (id) => t.sets.find((s) => s.id === id);
  for (const b of document.querySelectorAll("[data-call]")) b.onclick = async () => { await act("POST", T(t.id) + "/sets/" + b.dataset.call + "/call", {}); b.textContent = "Called"; };
  for (const b of document.querySelectorAll("[data-result]")) b.onclick = () => result(t, set(b.dataset.result), name).catch(() => {});
  for (const b of document.querySelectorAll("[data-noshow]")) b.onclick = () => noshow(t, set(b.dataset.noshow), name).catch(() => {});
  for (const b of document.querySelectorAll("[data-release]")) b.onclick = async () => { await act("POST", T(t.id) + "/sets/" + b.dataset.release + "/hold", { held: false }); show(t.id); };
  for (const b of document.querySelectorAll("[data-goto]")) b.onclick = async () => { tab = "sets"; await show(t.id); games(current, current.sets.find((s) => s.id === b.dataset.goto), name); };
}
const WHY = {
  review: ["bad", "Needs review", "a game ended in a disconnect or the two games disagreed; decide it under Games"],
  waiting: ["planned", "Not started", "both players are known but nobody started it"],
  held: ["", "Held", "you are holding it"],
};
/** What needs the organizers now: games to decide, likely no-shows, held sets, and before the start who is not linked or checked in. */
async function attention(t, name) {
  const a = await api("GET", T(t.id) + "/attention");
  const box = $("attention");
  if (!box) return;
  const line = (cls, label, what, note, buttons) => '<li class="row"><span class="tag ' + cls + '">' + label + '</span><span class="grow"><b>' + what + '</b> <span class="note">· ' + note + '</span></span>' + buttons + '</li>';
  const rows = a.sets.map((s) => line(WHY[s.reason][0], WHY[s.reason][1], esc(s.round_label) + ': ' + esc(s.players.join(" vs ")), WHY[s.reason][2] + (s.reason === "waiting" && s.since ? " for " + ago(s.since) : ""),
    s.reason === "held" ? '<button data-release="' + esc(s.set) + '">Release</button>' : s.reason === "review" ? '<button class="primary" data-goto="' + esc(s.set) + '">Open games</button>' : '<button data-call="' + esc(s.set) + '">Call again</button><button data-noshow="' + esc(s.set) + '">No-show…</button>'));
  if (a.unlinked.length) rows.push(line("bad", "No Ember link", esc(a.unlinked.join(", ")), "left out of the bracket unless they connect this Discord account in Ember (Settings, Online, Discord) before you start", ""));
  if (a.not_checked_in.length) rows.push(line("planned", "Not checked in", esc(a.not_checked_in.join(", ")), "left out when you start; check them in under Entrants", ""));
  box.innerHTML = rows.length ? '<section><h3>Needs you</h3><ul>' + rows.join("") + '</ul></section>' : t.state === "live" ? '<p class="note">Nothing needs you right now. Games to decide and sets not started after ' + a.waiting_minutes + ' minutes show up here.</p>' : "";
  setButtons(t, name);
}
/** A set's result typed in: one played on stream, off Ember or held. */
async function result(t, set, name) {
  const [a, b] = set.entries;
  const field = (i, entry) => '<label>' + name(entry) + ' <input id="score-' + i + '" type="number" min="0" max="20" value="0" style="width: 5em"></label>';
  const ok = await ask("Result of " + set.round_label, "Games each player won, first to " + t.games_to_win + ". The reason is optional.", false, "Save result", '<div class="row">' + field(0, a) + field(1, b) + '</div>');
  if (ok === null) return;
  const s0 = Number($("score-0").value), s1 = Number($("score-1").value);
  if (s0 === s1) { $("error").textContent = "A set needs a winner: the scores cannot be equal."; return; }
  const scores = {}; scores[a] = s0; scores[b] = s1;
  await act("POST", T(t.id) + "/sets/" + set.id + "/result", { winner: s0 > s1 ? a : b, scores });
  show(t.id);
}
/** A set given to the player who showed up; the other is out of this set, or of the event when disqualified. */
async function noshow(t, set, name) {
  const [a, b] = set.entries;
  const pick = (entry) => '<label><input type="radio" name="absent" value="' + esc(entry) + '"> ' + name(entry) + ' did not show</label>';
  const why = await ask("No-show in " + set.round_label, "The player who showed goes on. A no-show loses this set only; disqualifying takes them out of the event.", false, "Give the set away", '<fieldset class="choice" style="margin-bottom: 10px">' + pick(a) + pick(b) + '</fieldset><label><input type="checkbox" id="dq"> Disqualify them from the event</label>');
  if (why === null) return;
  const absent = document.querySelector("input[name=absent]:checked");
  if (!absent) { $("error").textContent = "Choose who did not show."; return; }
  await act("POST", T(t.id) + "/sets/" + set.id + "/forfeit", { winner: absent.value === a ? b : a, why: $("dq").checked ? "dq" : "no_show", ...(why ? { reason: why } : {}) });
  show(t.id);
}
/** A decided set's winner and games, changed with a reason; another winner only while their next sets have not started. */
async function correct(t, set, name) {
  const [a, b] = set.entries;
  const field = (i, entry) => '<label>' + name(entry) + ' <input id="score-' + i + '" type="number" min="0" max="20" value="' + (set.scores ? set.scores[i] : 0) + '" style="width: 5em"></label>';
  const why = await ask("Correct " + set.round_label, "Now " + set.scores.join(" - ") + ". The winner is who has more games.", true, "Correct it", '<div class="row">' + field(0, a) + field(1, b) + '</div>');
  if (why === null) return;
  const s0 = Number($("score-0").value), s1 = Number($("score-1").value);
  if (s0 === s1) { $("error").textContent = "A set needs a winner: the scores cannot be equal."; return; }
  const scores = {}; scores[a] = s0; scores[b] = s1;
  await api("POST", T(t.id) + "/sets/" + set.id + "/correction", { winner: s0 > s1 ? a : b, scores, reason: why }, foreign() ? why : undefined);
  show(t.id);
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
    await act("POST", path + "/adjudications", { reason: REASON, expected_revision: String(revision), ...JSON.parse(b.dataset.body) });
    show(t.id);
  };
}
const route = () => (location.hash === "#leagues" ? leagues() : location.hash.length > 1 ? show(decodeURIComponent(location.hash.slice(1))) : list()).catch(() => {});
onhashchange = route;
route();`;
