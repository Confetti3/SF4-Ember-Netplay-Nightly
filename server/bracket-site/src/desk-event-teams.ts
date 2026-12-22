// A team event's teams on the desk (its Entrants tab): each team with its
// status (full or short) and roster, the players in no team, moving a
// player into a team and making teams; the organizer's own team box; and a
// standing team entered whole. Script only, run inside the desk page with
// `TEAM_BOX` (`team-box.ts`).
import { TEAM_BOX, TEAM_BOX_CSS } from "./team-box.ts";

export const EVENT_TEAMS_DESK = TEAM_BOX + `
const EVENT_TEAMS_CSS = ${JSON.stringify(TEAM_BOX_CSS)};
function teamEntrants(t) {
  if (!document.getElementById("tbox-css")) { const s = document.createElement("style"); s.id = "tbox-css"; s.textContent = EVENT_TEAMS_CSS; document.head.append(s); }
  const before = EDITABLE.includes(t.state);
  const size = t.team.size;
  const person = new Map(t.entrants.map((e) => [e.discord, e]));
  const alone = t.entrants.filter((e) => !e.team && !e.out);
  const asked = (t.requests || []);
  const option = (e) => '<option value="' + esc(e.discord) + '">' + esc(e.name) + (e.ember_id ? "" : " (no Ember ID)") + '</option>';
  const card = (team) => {
    const subs = new Set(team.subs || []);
    const players = team.players.filter((d) => !subs.has(d));
    // With test players on, an unlinked player still plays.
    const linked = t.test_players ? size : team.players.filter((d) => person.get(d)?.ember_id).length;
    const state = players.length < size ? '<span class="tag planned">' + (size - players.length) + ' short</span>' : linked < size ? '<span class="tag bad">' + (size - linked) + ' not linked</span>' : '<span class="tag sign_ups">Full</span>';
    const member = (d) => {
      const e = person.get(d) || { name: d };
      return '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + esc(([...e.name][0] || "?").toUpperCase()) + '</span><span><b>' + esc(e.name) + '</b>' + (d === team.captain ? ' <span class="tag official">Captain</span>' : "") + '</span></span>'
        + (e.test ? '<span class="tag planned">Test player</span>' : e.ember_id ? '<span class="tag sign_ups">Ember linked</span>' : t.test_players ? '<span class="tag planned">Test player at the start</span>' : '<span class="tag bad">No Ember ID</span>')
        + '<select data-team-role="' + esc(team.id) + '/' + esc(d) + '" aria-label="Role of ' + esc(e.name) + '"><option value="player"' + (subs.has(d) ? "" : " selected") + '>Player</option><option value="sub"' + (subs.has(d) ? " selected" : "") + '>Sub</option></select>'
        + (before ? '<button class="danger" data-team-out="' + esc(team.id) + '/' + esc(d) + '" aria-label="Take ' + esc(e.name) + ' out of the team" data-name="' + esc(e.name) + '">Remove</button>' : "") + '</li>';
    };
    const pending = asked.filter((r) => r.team === team.id).map((r) => esc(person.get(r.discord)?.name ?? r.discord));
    return '<section class="tbox panel" style="padding: 14px; border: 1px solid var(--line); border-radius: var(--radius)"><div class="tb-head"><span class="tb-av" style="width: 36px; height: 36px">' + esc((team.tag || [...team.name][0] || "?").toUpperCase()) + '</span><h2 style="font-size: 18px">' + esc(team.tag ? "[" + team.tag + "] " + team.name : team.name) + '</h2>' + state
      + (before ? '<button class="danger" data-withdraw="' + esc(team.id) + '" data-name="' + esc(team.name) + '">Break up</button>' : "") + '</div>'
      + '<span class="tb-sub">' + players.length + ' of ' + size + ' players, ' + (team.players.length - players.length) + ' subs, ' + linked + ' linked' + (pending.length ? '; asked: ' + pending.join(", ") : "") + '</span>'
      + '<ul class="tb-list">' + team.players.map(member).join("") + '</ul>'
      + (before && alone.length ? '<form class="inline" data-team-place="' + esc(team.id) + '"><label style="flex: 1 1 200px">Put in this team <select name="who">' + alone.map(option).join("") + '</select></label><button>Put in</button></form>' : "") + '</section>';
  };
  const teams = t.teams.length ? t.teams.map(card).join("") : '<p class="note">No team yet. Players sign up on their own, then start a team on the event page or accept a captain\\'s request.</p>';
  const lonely = alone.length ? '<ul class="tb-list">' + alone.map((e) => '<li class="tb-row"><span class="tb-who"><span class="tb-av">' + esc(([...e.name][0] || "?").toUpperCase()) + '</span><b>' + esc(e.name) + '</b></span>' + (e.ember_id ? "" : '<span class="tag bad">No Ember ID</span>')
    + (asked.some((r) => r.discord === e.discord) ? '<span class="tag planned">Asked by ' + esc(asked.filter((r) => r.discord === e.discord).map((r) => t.teams.find((x) => x.id === r.team)?.name ?? r.team).join(", ")) + '</span>' : "")
    + (before && t.teams.length ? '<select data-place-pick="' + esc(e.discord) + '" aria-label="Team for ' + esc(e.name) + '"><option value="">Move to team…</option>' + t.teams.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>').join("") + '</select>' : "") + '</li>').join("") + '</ul>' : '<p class="note">Everyone who signed up is in a team.</p>';
  const make = before && alone.length ? '<form id="make-team" class="inline"><label style="flex: 2 1 180px">Team name <input name="name" required maxlength="40"></label><label style="flex: 0 1 100px">Tag <input name="tag" maxlength="5" pattern="[A-Za-z0-9]{1,5}"></label><label style="flex: 1 1 180px">Captain <select name="captain">' + alone.map(option).join("") + '</select></label><button>Make team</button></form>' : "";
  return '<div class="tbox"><div id="desk-team-box" hidden></div>'
    + '<div class="tb-head"><h2>Teams</h2><span class="tb-sub">' + t.teams.length + (t.cap ? " of " + t.cap : "") + ' teams of ' + size + ', up to ' + (size + 5) + ' with subs · ' + t.entrants.length + ' signed up</span></div>' + teams
    + '<div class="tb-head"><h2>In no team</h2><span class="tb-sub">' + alone.length + (before ? ", left out at the start unless they join a team" : "") + '</span></div>' + lonely + make
    + (before ? '<h3>Enter a standing team</h3><form id="enter-team" class="inline"><label>Team <select name="team" id="team-pick" required><option value="">Loading teams…</option></select></label><button>Enter team</button></form>' : "") + '</div>';
}
function eventTeamHandlers(t, again) {
  const box = $("desk-team-box");
  if (box) teamBox(box, t.id);
  const TT = (team) => T(t.id) + "/teams/" + encodeURIComponent(team);
  for (const s of document.querySelectorAll("[data-team-role]")) s.onchange = async () => { const [team, d] = s.dataset.teamRole.split("/"); await act("PUT", TT(team) + "/members/" + d, { role: s.value }); again(); };
  for (const b of document.querySelectorAll("[data-team-out]")) b.onclick = async () => { if (!confirm("Take " + b.dataset.name + " out of the team?")) return; const [team, d] = b.dataset.teamOut.split("/"); await act("DELETE", TT(team) + "/members/" + d); again(); };
  // Asked before the handler that breaks it up (teamHandlers) hears the press.
  for (const b of document.querySelectorAll("[data-withdraw]")) b.addEventListener("click", (e) => { if (!confirm("Break up " + b.dataset.name + "? Its players stay signed up, in no team.")) e.stopImmediatePropagation(); });
  for (const f of document.querySelectorAll("[data-team-place]")) f.onsubmit = async (e) => { e.preventDefault(); await act("PUT", TT(f.dataset.teamPlace) + "/members/" + f.who.value, {}); again(); };
  for (const s of document.querySelectorAll("[data-place-pick]")) s.onchange = async () => { if (s.value) { await act("PUT", TT(s.value) + "/members/" + s.dataset.placePick, {}); again(); } };
  if ($("make-team")) $("make-team").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await act("POST", T(t.id) + "/teams", { name: f.name.value, ...(f.tag.value ? { tag: f.tag.value } : {}), captain: f.captain.value }); again(); };
}
`;
