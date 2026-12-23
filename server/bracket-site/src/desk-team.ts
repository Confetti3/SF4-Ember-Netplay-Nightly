// The desk's standing team (`#team/{id}`; `#team/new` is how to get one): name, tag and size,
// the roster with who joined and who has Ember linked, what is missing
// before an event, and entering one. Most teams form inside an event
// instead (its Teams tab, `desk-event-teams.ts`). Script only, run inside the desk page with `DASH_COMMON`
// (`desk-league.ts`).
export const TEAM_BUILDER = `
const SIZES = [2, 3, 5];
const sizeChips = (size) => '<div role="group" aria-label="Players a side" class="bar" style="flex-wrap: wrap; gap: 6px"><span class="dim" style="font-size: 13px; margin-right: 4px">Plays as</span>'
  + SIZES.map((n) => '<button type="button" class="chip" data-size="' + n + '" aria-pressed="' + (size === n) + '">' + n + 'v' + n + '</button>').join("")
  + '<select class="chip" id="size-other" aria-label="Other size"><option value="">Other…</option>' + [4, 6, 7, 8, 9, 10].map((n) => '<option value="' + n + '"' + (size === n ? " selected" : "") + '>' + n + 'v' + n + '</option>').join("") + '</select><span class="small">plus up to 5 subs</span></div>';
async function teamPage(id) {
  dashStyles();
  if (id === null || id === "new") return newTeam();
  const T_ = "/teams/" + encodeURIComponent(id);
  // Someone else's team, or none: the refusal is said on the screen, and none of the team's data is drawn.
  const d = await api("GET", T_ + "/manage").catch((e) => { if (e.status !== 403 && e.status !== 404) throw e; return null; });
  if (!d) {
    $("error").textContent = "";
    $("desk").innerHTML = '<div class="dash"><a class="button ghost back" href="#">← Desk</a><p>Only the team\\'s captain can manage it.</p><p class="actions"><a class="button" href="/team/' + encodeURIComponent(id) + '">Team page</a></p></div>';
    return;
  }
  const team = d.team;
  const size = team.size ?? null;
  const joinedPlayers = team.members.filter((m) => !m.invited && m.role === "starter").length;
  const invite = d.played.filter((p) => !team.members.some((m) => m.discord === p.discord));
  const subs = team.members.filter((m) => m.role === "sub").length;
  const status = (m) => m.invited ? '<span class="tag wait">Invited, not joined yet</span>' : !d.linked[m.discord] ? '<span class="tag bad">No Ember ID</span>' : m.discord === team.captain ? '<span class="tag good">Ember linked</span>' : '<span class="tag good">Joined</span>';
  const slot = (m) => '<div class="mslot"><span class="av" aria-hidden="true">' + esc([...m.name][0]?.toUpperCase() ?? "?") + '</span><span style="flex: 1 1 200px"><b>' + (m.discord === ME.discord ? "You" : esc(m.name)) + '</b>' + (m.discord === team.captain ? ' <span class="tag ember">Captain</span>' : "") + '</span>' + status(m)
    + (m.discord === team.captain ? '<span class="dim" style="font-size: 13px">' + (m.role === "sub" ? "Sub" : "Player") + '</span>'
      : '<select class="chip" data-role="' + esc(m.discord) + '" aria-label="Role of ' + esc(m.name) + '"><option value="starter"' + (m.role === "starter" ? " selected" : "") + '>Player</option><option value="sub"' + (m.role === "sub" ? " selected" : "") + '>Sub</option></select><button class="danger" data-remove="' + esc(m.discord) + '" data-name="' + esc(m.name) + '" aria-label="Remove ' + esc(m.name) + '">Remove</button>') + '</div>';
  const name = (team.tag ? "[" + team.tag + "] " : "") + team.name;
  let html = '<div class="dash"><a class="button ghost back" href="#">← Desk</a><div class="head"><div><div class="kicker"><span class="tag ember">Team</span></div><h1>' + esc(name) + '</h1></div><a class="button" href="/team/' + encodeURIComponent(id) + '">Team page</a></div><div class="cols"><div class="wide" style="display: flex; flex-direction: column; gap: 16px">';
  html += '<section class="panel"><form id="who" class="bar" style="flex-wrap: wrap; align-items: flex-end; gap: 12px; background: none; border: 0; padding: 0"><span class="logo" aria-hidden="true">' + esc(team.tag ?? [...team.name][0] ?? "?") + '</span>'
    + '<label style="flex: 3 1 240px; flex-direction: column; align-items: stretch">Team name <input name="name" required maxlength="40" value="' + esc(team.name) + '"></label><label style="flex: 1 1 100px; flex-direction: column; align-items: stretch">Tag <input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}" value="' + esc(team.tag ?? "") + '"></label><button>Save</button></form>' + sizeChips(size) + '</section>';
  html += '<section class="panel"><div class="bar"><h2>Roster</h2><span class="small">' + (size ? joinedPlayers + " of " + size + " players" : plural(joinedPlayers, "player")) + ' · ' + plural(subs, "sub") + '</span></div>' + team.members.map(slot).join("")
    + (invite.length ? '<form id="invite" class="inline"><label class="stack" style="flex: 1 1 220px; min-width: 0">Invite someone you played with <select name="who" required><option value="">Choose…</option>' + invite.map((p) => '<option value="' + esc(p.discord) + '">' + esc(p.name) + '</option>').join("") + '</select></label><button>Invite</button></form>' : "")
    + '<p class="note">A standing team is kept from an event: after it, the captain presses Keep as a standing team on the event page. Entered in an event, its members are asked again and each accepts.</p></section></div>';
  html += '<aside class="side">';
  const todo = [
    "Everyone who plays needs Ember linked to Discord",
    ...team.members.filter((m) => m.invited).map((m) => esc(m.name) + " still has to join"),
    ...team.members.filter((m) => !m.invited && !d.linked[m.discord]).map((m) => esc(m.name) + " needs to link Ember (Online play, Tournaments, Setup, Discord)"),
    ...(size && joinedPlayers < size ? ["The team needs " + plural(size - joinedPlayers, "more player") + " who joined"] : []),
  ];
  html += '<section class="panel"><h2>Before an event</h2><ul class="plain">' + todo.map((x) => '<li>' + x + '</li>').join("") + '</ul></section>';
  html += '<section class="panel"><h2>Enter an event</h2>' + (d.events.length ? d.events.map((e, i) => '<div class="line"><span class="grow"><b>' + esc(e.title) + '</b><br><span class="small">' + e.size + 'v' + e.size + ' ' + (e.mode === "crew" ? "crew battle" : "points") + (e.starts_at ? ' · ' + esc(day(e.starts_at)) : "") + ' · ' + e.teams + (e.cap ? " of " + e.cap : "") + ' teams</span></span><button class="' + (i ? "" : "primary") + '" data-enter="' + esc(e.id) + '">Enter</button></div>').join("") : '<p class="note">No team event ' + (size ? "for " + size + " a side " : "") + 'has sign-ups open right now.</p>')
    + '<span class="small">Only events ' + (size ? "for " + size + " a side " : "") + 'with sign-ups open are listed. When you enter, each member is asked and plays once they accept.</span>'
    + (d.entered.length ? '<h2 style="margin-top: 8px">Entered</h2>' + d.entered.map((e) => '<div class="line">' + tag(e.state) + '<span class="grow">' + esc(e.title) + '</span><a class="button" href="/t/' + encodeURIComponent(e.id) + '">Open</a></div>').join("") : "") + '</section></aside></div></div>';
  $("desk").innerHTML = html;

  const again = () => teamPage(id);
  $("who").onsubmit = async (e) => { e.preventDefault(); await api("PATCH", T_, { name: e.target.name.value, tag: e.target.tag.value || null }); said("Saved."); again(); };
  const plays = async (n) => { await api("PATCH", T_, { size: n }); said("Now plays " + n + "v" + n + "."); again(); };
  for (const b of document.querySelectorAll("[data-size]")) b.onclick = () => plays(Number(b.dataset.size));
  $("size-other").onchange = (e) => { if (e.target.value) return plays(Number(e.target.value)); };
  for (const s of document.querySelectorAll("[data-role]")) s.onchange = async () => { await api("PATCH", T_ + "/members/" + s.dataset.role, { role: s.value }); again(); };
  if ($("invite")) $("invite").onsubmit = async (e) => {
    e.preventDefault();
    const { who } = e.target.elements, name = who.selectedOptions[0].text;
    await api("POST", T_ + "/members", { discord: who.value, name }); said(name + " is invited. They join from the team's page."); again();
  };
  for (const b of document.querySelectorAll("[data-remove]")) b.onclick = async () => {
    if (!confirm("Remove " + b.dataset.name + " from the team? " + (d.played.some((p) => p.discord === b.dataset.remove) ? "You can invite them again here." : "You cannot add them back here."))) return;
    await api("DELETE", T_ + "/members/" + b.dataset.remove); again();
  };
  for (const b of document.querySelectorAll("[data-enter]")) b.onclick = async () => { await api("POST", T(b.dataset.enter) + "/teams", { team: id }); said("Entered. Each member is asked to accept."); again(); };
}
/** A standing team as a card: its captain manages it, anyone else reads its page, and an invitation is answered there. */
const teamCard = (x) => {
  const captain = x.role === "captain";
  return '<a class="card" href="' + (captain ? "#team/" : "/team/") + encodeURIComponent(x.id) + '"><span><strong>' + esc((x.tag ? "[" + x.tag + "] " : "") + x.name) + '</strong><br><span class="note">' + x.members + ' joined</span></span>'
    + '<span class="go' + (x.role === "invited" ? " now" : "") + '">' + (captain ? "Manage team" : x.role === "invited" ? "Answer" : "Team page") + '</span></a>';
};
/** The finished events' teams this captain may still keep, one row each. */
const keepRows = (keep) => keep.map((k, i) => '<div class="line" style="flex-wrap: wrap"><span class="grow" style="flex-basis: 200px">' + esc(k.name) + ', from ' + esc(k.title) + '</span><button class="' + (i ? "" : "primary") + '" data-keep="' + esc(k.team) + '" data-from="' + esc(k.tournament) + '">Keep as a standing team</button></div>').join("");
function bindKeep() {
  for (const b of document.querySelectorAll("[data-keep]")) b.onclick = async () => {
    const team = await api("POST", T(b.dataset.from) + "/teams/" + encodeURIComponent(b.dataset.keep) + "/keep");
    location.hash = "team/" + encodeURIComponent(team.id);
  };
}
/** The desk of someone who does not organize: the standing teams they captain and may keep, or nothing. */
async function myTeams() {
  dashStyles();
  const { teams, keep } = await api("GET", "/me/teams");
  const mine = teams.filter((x) => x.role === "captain");
  $("desk").innerHTML = mine.length || keep.length ? '<section class="plain dash"><h2>Your teams</h2>' + (mine.length ? '<div class="cards">' + mine.map(teamCard).join("") + '</div>' : "")
    + (keep.length ? '<div class="panel"><h2>Keep a team you played with</h2>' + keepRows(keep) + '</div>' : "") + '</section>' : "";
  bindKeep();
}
/** Standing teams are kept from an event, so the desk makes none from nothing: keep one, or go to an event that forms them. */
async function newTeam() {
  const { keep, open } = await api("GET", "/me/teams");
  let html = '<div class="dash"><a class="button ghost back" href="#">← Desk</a><h1 style="margin: 0; font-size: 30px">Get a standing team</h1>';
  if (keep.length) html += '<section class="panel"><h2>Keep a team you played with</h2>' + keepRows(keep) + '</section>';
  if (open.length) html += '<section class="panel"><h2>' + (keep.length ? "Or form one in an event" : "Form one in an event") + '</h2>' + open.map((e) => '<div class="line"><span class="grow"><b>' + esc(e.title) + '</b><br><span class="small">' + e.size + 'v' + e.size + (e.starts_at ? ' · ' + esc(day(e.starts_at) + " " + clockTime(e.starts_at)) : "") + '</span></span><a class="button" href="/t/' + encodeURIComponent(e.id) + '">Open event</a></div>').join("") + '</section>';
  if (!keep.length && !open.length) html += '<section class="panel"><p>No team event has sign-ups open right now. After a team event, its captain keeps the team here.</p>' + (ME.organizer ? '<p class="actions"><a class="button" href="#create">Create a team event</a></p>' : "") + '</section>';
  $("desk").innerHTML = html + '</div>';
  bindKeep();
}
`;
