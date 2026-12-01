// The desk's league, series and team screens, and the team parts of one
// tournament on the desk (docs/design/LEAGUES_SEASONS_TEAMS.md §7). Script
// only; it runs inside the desk page, with its `api`, `esc`, `$` and `ME`.
import { EVENT_TEAMS_DESK } from "./desk-event-teams.ts";
import { DASH_COMMON, LEAGUE_DASH } from "./desk-league.ts";
import { SERIES_DASH } from "./desk-series.ts";
import { TEAM_BUILDER } from "./desk-team.ts";

/** The league, series and team screens: `dashRoute()` gives them #league/, #series/ and #team/. */
export const LEAGUE_DESK = DASH_COMMON + LEAGUE_DASH + SERIES_DASH + TEAM_BUILDER;

/** The team parts of one tournament on the desk: the setting, its teams (`desk-event-teams.ts`), and beginning ties. */
export const TEAM_DESK = EVENT_TEAMS_DESK + `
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
  eventTeamHandlers(t, again);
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
