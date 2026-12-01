// The desk's team builder (`#team/new`, `#team/{id}`): name, tag and size,
// the roster with who joined and who has Ember linked, finding players to
// invite, the invite link, what is missing before an event, and entering
// one. Script only, run inside the desk page with `DASH_COMMON`
// (`desk-league.ts`).
export const TEAM_BUILDER = `
const SIZES = [2, 3, 5];
const sizeChips = (size) => '<div role="group" aria-label="Players a side" class="bar" style="flex-wrap: wrap; gap: 6px"><span class="dim" style="font-size: 13px; margin-right: 4px">Plays as</span>'
  + SIZES.map((n) => '<button type="button" class="chip" data-size="' + n + '" aria-pressed="' + (size === n) + '">' + n + 'v' + n + '</button>').join("")
  + '<select class="chip" id="size-other" aria-label="Other size"><option value="">Other…</option>' + [4, 6, 7, 8, 9, 10].map((n) => '<option value="' + n + '"' + (size === n ? " selected" : "") + '>' + n + 'v' + n + '</option>').join("") + '</select><span class="small">plus up to 5 subs</span></div>';
async function teamPage(id) {
  dashStyles();
  if (id === null) return newTeam();
  const T_ = "/teams/" + encodeURIComponent(id);
  const d = await api("GET", T_ + "/manage");
  const team = d.team;
  const size = team.size ?? null;
  const joinedPlayers = team.members.filter((m) => !m.invited && m.role === "starter").length;
  const subs = team.members.filter((m) => m.role === "sub").length;
  const status = (m) => m.invited ? '<span class="tag wait">Invited, not joined yet</span>' : !d.linked[m.discord] ? '<span class="tag bad">No Ember link</span>' : m.discord === team.captain ? '<span class="tag good">Ember linked</span>' : '<span class="tag good">Joined</span>';
  const slot = (m) => '<div class="mslot"><span class="av" aria-hidden="true">' + esc([...m.name][0]?.toUpperCase() ?? "?") + '</span><span style="flex: 1 1 200px"><b>' + (m.discord === ME.discord ? "You" : esc(m.name)) + '</b>' + (m.discord === team.captain ? ' <span class="tag ember">Captain</span>' : "") + '</span>' + status(m)
    + (m.discord === team.captain ? '<span class="dim" style="font-size: 13px">' + (m.role === "sub" ? "Sub" : "Player") + '</span>'
      : '<select class="chip" data-role="' + esc(m.discord) + '" aria-label="Role of ' + esc(m.name) + '"><option value="starter"' + (m.role === "starter" ? " selected" : "") + '>Player</option><option value="sub"' + (m.role === "sub" ? " selected" : "") + '>Sub</option></select><button class="chip" data-remove="' + esc(m.discord) + '" aria-label="Remove ' + esc(m.name) + '">✕</button>') + '</div>';
  const name = (team.tag ? "[" + team.tag + "] " : "") + team.name;
  let html = '<div class="dash"><a href="#">← Desk</a><div class="head"><div><div class="kicker"><span class="tag ember">Team</span></div><h1>' + esc(name) + '</h1></div><a class="button" href="/team/' + encodeURIComponent(id) + '">Public page</a></div><div class="cols"><div class="wide" style="display: flex; flex-direction: column; gap: 16px">';
  html += '<section class="panel"><form id="who" class="bar" style="flex-wrap: wrap; align-items: flex-end; gap: 12px; background: none; border: 0; padding: 0"><span class="logo" aria-hidden="true">' + esc(team.tag ?? [...team.name][0] ?? "?") + '</span>'
    + '<label style="flex: 3 1 240px; flex-direction: column; align-items: stretch">Team name <input name="name" required maxlength="40" value="' + esc(team.name) + '"></label><label style="flex: 1 1 100px; flex-direction: column; align-items: stretch">Tag <input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}" value="' + esc(team.tag ?? "") + '"></label><button>Save</button></form>' + sizeChips(size) + '</section>';
  html += '<section class="panel"><div class="bar"><h2>Roster</h2><span class="small">' + (size ? joinedPlayers + " of " + size + " players" : plural(joinedPlayers, "player")) + ' · ' + plural(subs, "sub") + '</span></div>' + team.members.map(slot).join("")
    + '<div style="display: flex; flex-direction: column; gap: 8px; padding-top: 4px"><label style="flex-direction: column; align-items: stretch">Add a player <input id="find" autocomplete="off" placeholder="Search players from your events and the site" aria-controls="found"></label><div id="found" class="results" hidden></div></div></section></div>';
  const link = d.invite?.on ? location.origin + "/team/join/" + d.invite.token : null;
  html += '<aside class="side"><section class="panel"><h2>Invite with a link</h2><span class="dim" style="font-size: 14px">Share it in your team chat. A player opens it, signs in with Discord and presses Join. Works for players you can\\'t find by search.</span>'
    + (link ? '<input readonly id="link" value="' + esc(link) + '" aria-label="Invite link"><div class="actions"><button class="primary" id="copy">Copy invite link</button><button id="link-off">Turn off</button></div>' : '<button id="link-on">Make an invite link</button>')
    + '<span class="small">' + (d.invite?.on && !d.invite.open ? "The roster is full: the link takes nobody now." : "The link stops working when the roster is full or you turn it off.") + '</span></section>';
  const todo = [
    "Everyone who plays needs Ember linked to Discord",
    ...team.members.filter((m) => m.invited).map((m) => esc(m.name) + " still has to join"),
    ...team.members.filter((m) => !m.invited && !d.linked[m.discord]).map((m) => esc(m.name) + " needs to link Ember (Settings, Online, Discord)"),
    ...(size && joinedPlayers < size ? ["The team needs " + plural(size - joinedPlayers, "more player") + " who joined"] : []),
  ];
  html += '<section class="panel"><h2>Before an event</h2><ul class="plain">' + todo.map((x) => '<li>' + x + '</li>').join("") + '</ul></section>';
  html += '<section class="panel"><h2>Enter an event</h2>' + (d.events.length ? d.events.map((e, i) => '<div class="line"><span class="grow"><b>' + esc(e.title) + '</b><br><span class="small">' + e.size + 'v' + e.size + ' ' + (e.mode === "crew" ? "crew battle" : "points") + (e.starts_at ? ' · ' + esc(day(e.starts_at)) : "") + ' · ' + e.teams + (e.cap ? " of " + e.cap : "") + ' teams</span></span><button class="' + (i ? "" : "primary") + '" data-enter="' + esc(e.id) + '">Enter</button></div>').join("") : '<p class="note">No team event ' + (size ? "for " + size + " a side " : "") + 'has sign-ups open right now.</p>')
    + '<span class="small">Only events ' + (size ? "for " + size + " a side " : "") + 'with sign-ups open are listed. The roster is copied in when you enter.</span>'
    + (d.entered.length ? '<h2 style="margin-top: 8px">Entered</h2>' + d.entered.map((e) => '<div class="line">' + tag(e.state) + '<span class="grow">' + esc(e.title) + '</span><a href="/t/' + encodeURIComponent(e.id) + '">Open</a></div>').join("") : "") + '</section></aside></div></div>';
  $("desk").innerHTML = html;

  const again = () => teamPage(id);
  $("who").onsubmit = async (e) => { e.preventDefault(); await api("PATCH", T_, { name: e.target.name.value, tag: e.target.tag.value || null }); again(); };
  for (const b of document.querySelectorAll("[data-size]")) b.onclick = async () => { await api("PATCH", T_, { size: Number(b.dataset.size) }); again(); };
  $("size-other").onchange = async (e) => { if (e.target.value) { await api("PATCH", T_, { size: Number(e.target.value) }); again(); } };
  for (const s of document.querySelectorAll("[data-role]")) s.onchange = async () => { await api("PATCH", T_ + "/members/" + s.dataset.role, { role: s.value }); again(); };
  for (const b of document.querySelectorAll("[data-remove]")) b.onclick = async () => { await api("DELETE", T_ + "/members/" + b.dataset.remove); again(); };
  for (const b of document.querySelectorAll("[data-enter]")) b.onclick = async () => { await api("POST", T(b.dataset.enter) + "/teams", { team: id }); again(); };
  if ($("link-on")) $("link-on").onclick = async () => { await api("PUT", T_ + "/invite", { on: true }); again(); };
  if ($("link-off")) $("link-off").onclick = async () => { await api("PUT", T_ + "/invite", { on: false }); again(); };
  if ($("copy")) $("copy").onclick = async () => { $("link").select(); try { await navigator.clipboard.writeText($("link").value); $("copy").textContent = "Copied"; } catch { document.execCommand("copy"); } };
  // Search as the captain types: players of their events first, then people who signed in to the site.
  // Friends from Ember will get their own group here (the response's "friends").
  let timer = 0;
  $("find").oninput = (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    if ([...q].length < 2) { $("found").hidden = true; return; }
    timer = setTimeout(async () => {
      const r = await api("GET", T_ + "/players?q=" + encodeURIComponent(q));
      const row = (p) => '<button type="button" data-invite="' + esc(p.discord) + '" data-name="' + esc(p.name) + '"><span class="av" style="width: 28px; height: 28px; font-size: 12px">' + esc([...p.name][0]?.toUpperCase() ?? "?") + '</span><span style="flex: 1">' + esc(p.name) + ' <span class="small">· ' + (p.source === "events" ? "played " + p.events + " of your events" : "signed in to the site") + '</span></span><span style="color: var(--ember-light)">Invite</span></button>';
      const groups = [...(r.friends.length ? [['Friends', r.friends]] : []), ['', r.players]];
      $("found").innerHTML = r.players.length || r.friends.length ? groups.map(([label, list]) => (label ? '<span class="small" style="padding: 4px 8px">' + label + '</span>' : "") + list.map(row).join("")).join("") : '<span class="note" style="padding: 8px">Nobody found. Send them the invite link instead.</span>';
      $("found").hidden = false;
      for (const b of $("found").querySelectorAll("[data-invite]")) b.onclick = async () => {
        const starters = team.members.filter((m) => m.role === "starter").length;
        await api("POST", T_ + "/members", { discord: b.dataset.invite, name: b.dataset.name, role: size && starters >= size ? "sub" : "starter" });
        again();
      };
    }, 250);
  };
}
async function newTeam() {
  let size = 3;
  $("desk").innerHTML = '<div class="dash"><a href="#">← Desk</a><h1 style="margin: 0; font-size: 30px">New team</h1><div class="cols"><div class="wide"><section class="panel"><form id="make" style="display: flex; flex-direction: column; gap: 12px; background: none; border: 0; padding: 0">'
    + '<div class="bar" style="flex-wrap: wrap; align-items: flex-end; gap: 12px"><span class="logo" id="logo" aria-hidden="true">?</span><label style="flex: 3 1 240px; flex-direction: column; align-items: stretch">Team name <input name="name" required maxlength="40" placeholder="Ember Squad"></label><label style="flex: 1 1 100px; flex-direction: column; align-items: stretch">Tag <input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}" placeholder="EMB"></label></div>'
    + '<div id="chips">' + sizeChips(size) + '</div><p class="note">You are its captain. Next you add players: from your events, by search, or with an invite link they open themselves.</p><button class="primary">Create team</button></form></section></div></div></div>';
  const form = $("make");
  const logo = () => { $("logo").textContent = form.tag.value || [...form.name.value][0] || "?"; };
  form.name.oninput = logo; form.tag.oninput = logo;
  const chips = () => {
    $("chips").innerHTML = sizeChips(size);
    for (const b of document.querySelectorAll("[data-size]")) b.onclick = () => { size = Number(b.dataset.size); chips(); };
    $("size-other").onchange = (e) => { if (e.target.value) { size = Number(e.target.value); chips(); } };
  };
  chips();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const team = await api("POST", "/teams", { name: form.name.value, ...(form.tag.value ? { tag: form.tag.value } : {}), size });
    location.hash = "team/" + encodeURIComponent(team.id);
  };
}
`;
