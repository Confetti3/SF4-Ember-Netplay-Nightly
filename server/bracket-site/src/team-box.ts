// The team box of a team event, on its public page and in the desk's Teams
// tab: a signed-up player starts a team or answers a captain's request; a
// captain asks players without a team, sets each member's role, the default
// order and the order for each tie; a member leaves. Script and styles only:
// `teamBox(root, tournamentId)` fills `root` from GET /tournaments/{id}/my-team.
// Every name starts with `tb` or `teamBox`, as the desk runs it in one scope.
export const TEAM_BOX_CSS = `
.tbox { display: flex; flex-direction: column; gap: 14px; }
.tbox .tb-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.tbox .tb-head h2 { margin: 0; flex: 1 1 auto; }
.tbox .tb-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 10px 12px; background: var(--deep); border: 1px solid var(--line); border-radius: var(--radius); }
/* A team's card on the desk frames its players once: the rows inside are lines. */
.tbox.panel .tb-row { padding: 10px 0; background: none; border: 0; border-radius: 0; } .tbox.panel .tb-row + .tb-row { border-top: 1px solid var(--line); } .tbox.panel .tb-list { gap: 0; }
.tbox .tb-row .tb-who { flex: 1 1 160px; display: flex; align-items: center; gap: 10px; min-width: 0; }
.tbox .tb-av { width: 30px; height: 30px; flex: none; border-radius: 50%; display: grid; place-items: center; background: var(--button); border: 1px solid var(--button-border); color: var(--ember-light); font-weight: 600; font-size: 13px; }
.tbox .tb-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.tbox .tb-n { width: 2ch; text-align: right; color: var(--faint); font-variant-numeric: tabular-nums; }
.tbox .tb-sub { color: var(--muted); font-size: 13px; }
.tbox form { display: flex; flex-direction: row; flex-wrap: wrap; align-items: flex-end; gap: 10px; background: none; border: 0; padding: 0; }
.tbox form label { display: flex; flex-direction: column; align-items: stretch; text-align: left; gap: 4px; flex: 1 1 160px; }
.tbox form label > * { width: 100%; }
.tbox h3 { margin: 6px 0 0; }
.tbox .tb-off { opacity: .55; }
.tbox button[aria-pressed="true"] { border-color: var(--ember); color: var(--ember-light); }
.tbox .tb-said { color: var(--error); min-height: 1em; margin: 0; }
`;

export const TEAM_BOX = `
const tbEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const tbInitial = (name) => tbEsc(([...String(name)][0] ?? "?").toUpperCase());
async function tbCall(method, path, body) {
  const r = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const text = await r.text();
  const value = text ? JSON.parse(text) : {};
  if (!r.ok) throw new Error(value.error || "Failed (" + r.status + ")");
  return value;
}
/** The orders being put together, for a tie or the whole event: kept through a redraw and the live page's reload. */
const tbDrafts = (() => { try { return JSON.parse(sessionStorage.getItem("tb-drafts") || "{}"); } catch { return {}; } })();
const tbKeep = () => { try { sessionStorage.setItem("tb-drafts", JSON.stringify(tbDrafts)); } catch {} };
async function teamBox(root, id) {
  const T = "/tournaments/" + encodeURIComponent(id);
  let d;
  try { d = await tbCall("GET", T + "/my-team"); } catch { root.hidden = true; return; }
  // A standing team's member is asked before signing up: accepting signs them up.
  if (!d.signed_up && !d.asked.length) { root.hidden = true; return; }
  root.hidden = false;
  root.classList.add("tbox");
  const open = d.state === "sign_ups" || d.state === "check_in";
  const before = ["draft", "planned", "sign_ups", "check_in"].includes(d.state);
  const again = () => teamBox(root, id);
  const said = '<p class="tb-said" role="alert"></p>';
  const act = async (button, method, path, body) => {
    button.disabled = true;
    try { await tbCall(method, path, body); again(); } catch (e) { root.querySelector(".tb-said").textContent = e.message; button.disabled = false; }
  };
  const team = d.team;
  if (!team) {
    const asked = d.asked.map((a, i) => '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + tbInitial(a.tag || a.name) + '</span><span><b>' + tbEsc(a.tag ? "[" + a.tag + "] " + a.name : a.name) + '</b><br><span class="tb-sub">' + tbEsc(a.captain ?? "") + ' asks you to join</span></span></span><button' + (i ? "" : ' class="primary"') + ' data-accept="' + tbEsc(a.team) + '">Accept</button><button class="ghost" data-decline="' + tbEsc(a.team) + '">Decline</button></li>').join("");
    root.innerHTML = '<div class="tb-head"><h2>Your team</h2><span class="tb-sub">' + d.size + 'v' + d.size + ', up to ' + (d.size + 5) + ' with substitutes</span></div>'
      + (asked ? '<ul class="tb-list" aria-label="Requests to join">' + asked + '</ul>' : '<p class="tb-sub">You are signed up and in no team yet. Start one, or wait for a captain to ask you.' + (before ? " Players in no team at the start are left out." : "") + '</p>')
      + (open && d.signed_up ? (asked ? '<h3>Or start your own team</h3>' : "") + '<form id="tb-start"><label>Team name <input name="name" required maxlength="40" placeholder="Ember Squad"></label><label style="flex: 0 1 110px">Tag <input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}" placeholder="EMB"></label><button' + (asked ? "" : ' class="primary"') + '>Start a team</button></form>' : "") + said;
    for (const b of root.querySelectorAll("[data-accept]")) b.onclick = () => act(b, "POST", T + "/teams/" + encodeURIComponent(b.dataset.accept) + "/accept");
    for (const b of root.querySelectorAll("[data-decline]")) b.onclick = () => act(b, "DELETE", T + "/teams/" + encodeURIComponent(b.dataset.decline) + "/requests/" + d.me);
    const start = root.querySelector("#tb-start");
    if (start) start.onsubmit = (e) => { e.preventDefault(); act(start.querySelector("button"), "POST", T + "/teams", { name: start.name.value, ...(start.tag.value ? { tag: start.tag.value } : {}) }); };
    return;
  }
  const TB = T + "/teams/" + encodeURIComponent(team.id);
  const lead = d.captain;
  const players = team.members.filter((m) => !m.sub);
  const ready = team.members.filter((m) => m.linked).length;
  const status = (m) => (m.linked ? '<span class="tag sign_ups">Ember linked</span>' : '<span class="tag bad">No Ember ID</span>') + (d.state === "check_in" ? (m.checked_in ? ' <span class="tag sign_ups">Checked in</span>' : ' <span class="tag planned">Not checked in</span>') : "");
  const role = (m) => lead && (before || d.state === "live")
    ? '<select data-role="' + tbEsc(m.discord) + '" aria-label="Role of ' + tbEsc(m.name) + '"><option value="player"' + (m.sub ? "" : " selected") + '>Player</option><option value="sub"' + (m.sub ? " selected" : "") + '>Sub</option></select>'
    : '<span class="tb-sub">' + (m.sub ? "Sub" : "Player") + '</span>';
  const out = (m) => before && lead && m.discord !== d.me ? '<button class="danger" data-remove="' + tbEsc(m.discord) + '" aria-label="Remove ' + tbEsc(m.name) + '">Remove</button>' : "";
  const row = (m) => '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + tbInitial(m.name) + '</span><span><b>' + (m.discord === d.me ? "You" : tbEsc(m.name)) + '</b>' + (m.discord === team.captain ? ' <span class="tag official">Captain</span>' : "") + '</span></span>' + status(m) + role(m) + out(m) + '</li>';
  const short = players.length < d.size;
  let html = '<div class="tb-head"><span class="tb-av" style="width: 40px; height: 40px">' + tbInitial(team.tag || team.name) + '</span><h2>' + tbEsc(team.tag ? "[" + team.tag + "] " + team.name : team.name) + '</h2>'
    + (short ? '<span class="tag planned">' + (d.size - players.length) + ' short</span>' : '<span class="tag sign_ups">Full</span>')
    + (before ? '<button data-leave>' + (lead && team.members.length > 1 ? "Leave (the next player becomes captain)" : "Leave team") + '</button>' : "") + '</div>'
    + '<p class="tb-sub">' + players.length + ' of ' + d.size + ' players, ' + (team.members.length - players.length) + (team.members.length - players.length === 1 ? ' sub, ' : ' subs, ') + ready + ' linked to Ember. ' + (lead ? "You are the captain." : "") + '</p>'
    + '<ul class="tb-list" aria-label="Roster">' + team.members.map(row).join("") + '</ul>';
  if (lead && before) {
    const sent = d.sent.map((p) => '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + tbInitial(p.name) + '</span><b>' + tbEsc(p.name) + '</b></span><span class="tag planned">Asked</span><button data-unask="' + tbEsc(p.discord) + '">Take back</button></li>').join("");
    const asked = new Set(d.sent.map((p) => p.discord));
    const free = d.free.filter((p) => !asked.has(p.discord)).map((p) => '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + tbInitial(p.name) + '</span><b>' + tbEsc(p.name) + '</b></span>' + (p.linked ? "" : '<span class="tag bad">No Ember ID</span>') + '<button data-ask="' + tbEsc(p.discord) + '">Ask to join</button></li>').join("");
    html += '<h3>Ask players to join</h3>' + (sent ? '<ul class="tb-list" aria-label="Asked">' + sent + '</ul>' : "")
      + (free ? '<ul class="tb-list" aria-label="Players without a team">' + free + '</ul>' : '<p class="tb-sub">Everyone who signed up is in a team or asked already. Players who sign up later show here.</p>')
      + '<p class="tb-sub">Discord pings the player you ask; they accept on this page.</p>';
  }
  // One orange button: the first tie that still waits for an order.
  const due = lead && d.ties.find((tie) => !tie.begun && !tie.sent);
  for (const tie of d.ties) {
    const key = "tie-" + tie.set;
    const head = '<h3>' + tbEsc(tie.round_label) + ' vs ' + tbEsc(tie.opponent) + '</h3><p class="tb-sub">' + (tie.begun ? "Under way." : (tie.sent ? "Your order is in. " : "Your order is not in yet. ") + (tie.theirs_sent ? "They have sent theirs." : "They have not sent theirs yet.") + (lead ? " Orders stay hidden until both are in." : "")) + '</p>';
    if (!lead || tie.begun) { html += head; continue; }
    const order = tbDrafts[id + key] ?? (tie.order ?? [...players, ...team.members.filter((m) => m.sub)].map((m) => m.discord));
    html += head + tbOrder(team, order, key, d.size) + '<div class="actions"><button' + (tie === due ? ' class="primary"' : "") + ' data-send="' + tbEsc(tie.set) + '">' + (tie.sent ? "Change order" : "Send order") + '</button></div>';
  }
  if (lead && d.state !== "finished") {
    const key = "event";
    const order = tbDrafts[id + key] ?? team.members.map((m) => m.discord);
    html += '<h3>Default order</h3><p class="tb-sub">Your team plays in this order in every tie you send no order for: the first ' + d.size + ' who can play, subs last.</p>' + tbOrder(team, order, key, null) + '<div class="actions"><button data-save-order="' + key + '">Save default order</button></div>';
  }
  if (d.state === "finished" || d.state === "archived") {
    html += team.kept ? '<p class="tb-sub">Kept as a standing team. Enter it in a later event under Manage team; each member accepts again.</p><div class="actions"><a class="button" href="/team/' + encodeURIComponent(team.kept) + '">Team page</a>' + (lead ? '<a class="button" href="/desk#team/' + encodeURIComponent(team.kept) + '">Manage team</a>' : "") + '</div>'
      : lead && !team.standing ? '<h3>Play together again?</h3><p class="tb-sub">Keep this team, with its name, tag and roster, to enter it in later events. Each member still accepts every event.</p><div class="actions"><button class="primary" data-keep>Keep as a standing team</button></div>' : "";
  }
  root.innerHTML = html + said;
  for (const b of root.querySelectorAll("[data-keep]")) b.onclick = () => act(b, "POST", TB + "/keep");

  for (const b of root.querySelectorAll("[data-move]")) b.onclick = () => {
    const [key, from, by] = b.dataset.move.split(":");
    const list = (tbDrafts[id + key] ?? [...root.querySelectorAll('[data-order="' + key + '"] [data-who]')].map((li) => li.dataset.who)).slice();
    const to = Number(from) + Number(by);
    [list[from], list[to]] = [list[to], list[from]];
    tbDrafts[id + key] = list;
    tbKeep();
    again().then(() => root.querySelector('[data-move="' + key + ":" + to + ":" + by + '"]')?.focus() ?? root.querySelector('[data-move="' + key + ":" + to + ":" + (-by) + '"]')?.focus());
  };
  for (const s of root.querySelectorAll("[data-role]")) s.onchange = () => act(s, "PUT", TB + "/members/" + s.dataset.role, { role: s.value });
  for (const b of root.querySelectorAll("[data-remove]")) b.onclick = () => confirm(b.getAttribute("aria-label") + " from the team?") && act(b, "DELETE", TB + "/members/" + b.dataset.remove);
  for (const b of root.querySelectorAll("[data-leave]")) b.onclick = () => confirm("Leave the team?") && act(b, "DELETE", TB + "/members/" + d.me);
  for (const b of root.querySelectorAll("[data-ask]")) b.onclick = () => act(b, "POST", TB + "/requests", { discord: b.dataset.ask });
  for (const b of root.querySelectorAll("[data-unask]")) b.onclick = () => act(b, "DELETE", TB + "/requests/" + b.dataset.unask);
  const current = (key) => [...root.querySelectorAll('[data-order="' + key + '"] [data-who]')].map((li) => li.dataset.who);
  for (const b of root.querySelectorAll("[data-save-order]")) b.onclick = async () => { const order = current("event"); delete tbDrafts[id + "event"]; tbKeep(); await act(b, "PUT", TB + "/order", { order }); };
  for (const b of root.querySelectorAll("[data-send]")) b.onclick = async () => {
    const key = "tie-" + b.dataset.send;
    const order = current(key).slice(0, d.size);
    delete tbDrafts[id + key];
    tbKeep();
    await act(b, "PUT", T + "/ties/" + encodeURIComponent(b.dataset.send) + "/order", { order });
  };
}
/** An order to arrange with up and down buttons: for a tie, the first size play and the rest sit out. */
function tbOrder(team, order, key, size) {
  const byId = new Map(team.members.map((m) => [m.discord, m]));
  const list = order.filter((x) => byId.has(x)).concat(team.members.map((m) => m.discord).filter((x) => !order.includes(x)));
  return '<ol class="tb-list" data-order="' + key + '" aria-label="' + (size ? "Order for this tie" : "Default order") + '">' + list.map((x, i) => {
    const m = byId.get(x);
    const plays = size === null || i < size;
    return '<li class="tb-row' + (plays ? "" : " tb-off") + '" data-who="' + tbEsc(x) + '"><span class="tb-n">' + (plays ? i + 1 : "–") + '</span><span class="tb-who"><span class="tb-av">' + tbInitial(m.name) + '</span><b>' + tbEsc(m.name) + '</b>' + (m.sub ? ' <span class="tb-sub">sub</span>' : "") + '</span>'
      + (size !== null && i === size ? '<span class="tb-sub">sits out</span>' : "")
      + (i > 0 ? '<button data-move="' + key + ":" + i + ':-1" aria-label="Move ' + tbEsc(m.name) + ' up">↑</button>' : "")
      + (i < list.length - 1 ? '<button data-move="' + key + ":" + i + ':1" aria-label="Move ' + tbEsc(m.name) + ' down">↓</button>' : "") + '</li>';
  }).join("") + '</ol>';
}
`;
