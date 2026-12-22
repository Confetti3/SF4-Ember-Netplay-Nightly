// The desk's home (`/desk`): everything an organizer runs on one page. What
// needs them now across all their events, their leagues and series as cards
// with what is next, and their tournaments by state. Script only; it runs
// inside the desk page, with its `api`, `esc`, `$`, `tag`, `formatName` and `ME`.
export const HOME_DESK = `
const owns = (x) => ME.admin || (x.organizers || []).includes(ME.discord);
const shortDate = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ORDINAL = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
/** The season running now, else the last one still open. */
function seasonNow(league, at) {
  const open = league.seasons.filter((s) => !s.closed_at);
  return open.find((s) => (!s.starts_at || Date.parse(s.starts_at) <= at) && (!s.ends_at || Date.parse(s.ends_at) >= at)) ?? open.at(-1) ?? null;
}
const hubNew = (look) => '<p class="actions"><a class="button' + look + '" href="#create/series">New series</a><a class="button' + look + '" href="#create/league">New league</a></p>';
const WHEN = { live: 0, check_in: 1, sign_ups: 2, planned: 3, draft: 4, finished: 5, archived: 6, cancelled: 7 };
const FILTERS = [["now", "Live and upcoming", ["live", "check_in", "sign_ups", "planned"]], ["done", "Finished", ["finished", "archived", "cancelled"]], ["draft", "Drafts", ["draft"]]];
let homeFilter = "now";
async function home() {
  const at = Date.now();
  const [{ tournaments }, { series }, { leagues }, { teams }] = await Promise.all([api("GET", "/tournaments"), api("GET", "/series"), api("GET", "/leagues"), api("GET", "/me/teams")]);
  const myLeagues = leagues.filter(owns);
  const mySeries = series.filter(owns);
  const byId = new Map(tournaments.map((t) => [t.id, t]));
  // What needs them: each running event's attention list, and seasons past their end that are still open.
  const running = tournaments.filter((t) => t.state === "live" || t.state === "check_in");
  const attention = await Promise.all(running.map((t) => api("GET", "/tournaments/" + encodeURIComponent(t.id) + "/attention").then((a) => [t, a]).catch(() => [t, null])));
  const WHY = { review: ["bad", "Needs review", "a game waits for your decision", "Open games"], waiting: ["planned", "Not started", "", "Open sets"], held: ["", "Held", "you are holding it", "Open sets"], not_reached: ["planned", "Not messaged", "the bot could not send the match link privately", "Open sets"] };
  const needs = [];
  for (const [t, a] of attention) {
    if (!a) continue;
    for (const p of a.problems) needs.push(["bad", "Problem reported", esc(t.title), esc(p.round_label) + ", " + esc(p.from) + ": " + esc(p.text), "#" + encodeURIComponent(t.id) + "?tab=sets", "Open sets"]);
    for (const s of a.sets) needs.push([WHY[s.reason][0], WHY[s.reason][1], esc(t.title), esc(s.round_label) + ": " + esc(s.players.join(" vs ")) + (s.reason === "waiting" && s.since ? ", waiting " + ago(s.since) : WHY[s.reason][2] ? ", " + WHY[s.reason][2] : ""), "#" + encodeURIComponent(t.id) + "?tab=sets", WHY[s.reason][3]]);
    if (a.not_checked_in.length) needs.push(["planned", "Not checked in", esc(t.title), a.not_checked_in.length + " of " + t.entrants.length + " players", "#" + encodeURIComponent(t.id) + "?tab=entrants", "Entrants"]);
    if (a.no_team?.length) needs.push(["planned", "No team", esc(t.title), a.no_team.length + " players without a team", "#" + encodeURIComponent(t.id) + "?tab=entrants", "Teams"]);
    if (a.unlinked.length) needs.push([a.test_players ? "planned" : "bad", "No Ember ID", esc(t.title), esc(a.unlinked.join(", ")) + (a.test_players ? " joins as a test player" : " would be left out at the start"), "#" + encodeURIComponent(t.id) + "?tab=entrants", "Entrants"]);
  }
  for (const l of myLeagues) for (const s of l.seasons) if (!s.closed_at && s.ends_at && Date.parse(s.ends_at) < at) {
    needs.push(["", "Season over", esc(l.title) + " · " + esc(s.title), "ended " + new Date(s.ends_at).toLocaleDateString() + "; close it to freeze the table and fill the finals", "#league/" + encodeURIComponent(l.id), "Close season"]);
  }
  // A league card shows its season's top 3.
  const tables = await Promise.all(myLeagues.map((l) => { const s = seasonNow(l, at); return s ? api("GET", "/leagues/" + encodeURIComponent(l.id) + "/seasons/" + encodeURIComponent(s.id) + "/standings").catch(() => null) : null; }));
  const leagueCard = (l, i) => {
    const s = seasonNow(l, at);
    const from = s && s.starts_at ? Date.parse(s.starts_at) : null, to = s && s.ends_at ? Date.parse(s.ends_at) : null;
    const share = from !== null && to !== null && to > from ? Math.max(0, Math.min(1, (at - from) / (to - from))) : null;
    const top = (tables[i]?.standings ?? []).slice(0, 3);
    const inLeague = mySeries.filter((x) => x.league === l.id).length;
    return '<a class="card hub" style="flex-direction: column; align-items: stretch; gap: 10px" href="#league/' + encodeURIComponent(l.id) + '"><span class="row"><span class="tag live">League</span><span class="faint small">' + (s ? esc(s.title) + (to ? " · ends " + new Date(to).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "") : "No season yet") + '</span></span>'
      + '<strong class="hub-title">' + esc(l.title) + '</strong>'
      + (share !== null ? '<span class="progress" role="img" aria-label="' + Math.round(share * 100) + '% of the season done"><span style="width: ' + (share * 100).toFixed(1) + '%"></span></span>' : "")
      + (top.length ? '<ol class="mini">' + top.map((r, n) => '<li><span>' + (n + 1) + '&#160; ' + esc(r.name) + '</span><span class="faint">' + r.points + ' pts</span></li>').join("") + '</ol>' : '<span class="note">No points yet.</span>')
      + '<span class="faint small">' + inLeague + (inLeague === 1 ? " series" : " series") + ' · ' + l.seasons.length + (l.seasons.length === 1 ? " season" : " seasons") + '</span><span class="go">Open</span></a>';
  };
  const EVERY = { weekly: "Weekly series", biweekly: "Every two weeks", monthly: "Monthly series" };
  const seriesCard = (x) => {
    const events = x.made.map((id) => byId.get(id)).filter(Boolean);
    const now = events.find((t) => ["live", "check_in", "sign_ups"].includes(t.state));
    const ahead = events.filter((t) => t.state === "planned" && t.starts_at).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, 4);
    const league = leagues.find((l) => l.id === x.league);
    return '<a class="card hub" style="flex-direction: column; align-items: stretch; gap: 10px" href="#series/' + encodeURIComponent(x.id) + '"><span class="row"><span class="tag sign_ups">' + EVERY[x.every] + '</span>' + (x.paused ? '<span class="tag cancelled">Paused</span>' : "") + (league ? '<span class="faint small">in ' + esc(league.title) + '</span>' : "") + '</span>'
      + '<strong class="hub-title">' + esc(x.title) + '</strong>'
      + (now ? '<span class="row"><b class="hub-big">' + esc(now.title.replace(x.title, "").trim() || now.title) + '</b><span class="note">' + esc(STATES[now.state]) + ' · ' + now.entrants.length + ' players</span></span>' : '<span class="note">No event open right now.</span>')
      + (ahead.length ? '<span class="row" style="flex-wrap: wrap; gap: 6px">' + ahead.map((t) => '<span class="tag">' + esc(shortDate(t.starts_at)) + '</span>').join("") + '</span>' : "")
      + '<span class="faint small">' + events.length + (events.length === 1 ? ' event so far' : ' events so far') + '</span><span class="go">Open</span></a>';
  };
  const [, , states] = FILTERS.find(([key]) => key === homeFilter);
  const shown = tournaments.filter((t) => states.includes(t.state)).sort((a, b) => WHEN[a.state] - WHEN[b.state] || Date.parse(a.starts_at ?? "9999") - Date.parse(b.starts_at ?? "9999"));
  const meta = (t) => (t.team ? t.team.size + "v" + t.team.size + " teams · " : "") + formatName(t) + " · " + (t.starts_at ? esc(shortDate(t.starts_at)) + " · " : "") + t.entrants.length + (t.cap ? " / " + t.cap : "") + " players";
  const done = (t) => t.sets.filter((s) => s.winner).length;
  $("desk").innerHTML = '<div class="titlebar"><div><span class="eyebrow">Tournament desk</span><h1>Everything you run</h1></div><span class="row"><a class="button ghost" href="/desk/qa">Test guide</a><a class="button primary" href="#create">+ Create</a></span></div>'
    + (needs.length ? '<section class="needs"><h2>Needs you <span class="tag">' + needs.length + '</span></h2><ul>' + needs.map(([cls, label, what, note, href, go]) => '<li class="row"><span class="tag ' + cls + '">' + label + '</span><span class="grow"><b>' + what + '</b> <span class="note">· ' + note + '</span></span><a class="button" href="' + href + '">' + go + '</a></li>').join("") + '</ul></section>' : "")
    + '<section class="plain"><h2>Leagues and series</h2>' + (myLeagues.length || mySeries.length ? '<div class="cards wide">' + myLeagues.map(leagueCard).join("") + mySeries.map(seriesCard).join("") + '</div>' + hubNew(" ghost")
      : '<p class="note">A series repeats an event every week or month and fills the calendar by itself. A league adds up points across events into a season table.</p>' + hubNew("")) + '</section>'
    + '<section class="plain"><h2>Your teams</h2>' + (teams.length ? '<div class="cards">' + teams.map(teamCard).join("") + '</div>' : '<p class="note">A standing team keeps its name and players from event to event.</p>') + '<p class="actions"><a class="button ghost" href="#team/new">Get a team</a></p></section>'
    + '<section class="plain"><div class="row" style="flex-wrap: wrap"><h2 class="grow">Tournaments</h2><span class="seg" role="group" aria-label="Show">' + FILTERS.map(([key, label]) => '<button type="button" data-filter="' + key + '" aria-pressed="' + (key === homeFilter) + '">' + label + '</button>').join("") + '</span></div>'
    + (shown.length ? '<div class="cards">' + shown.map((t) => '<a class="card" style="flex-direction: column; align-items: stretch; gap: 8px" href="#' + esc(t.id) + '"><span class="row" style="justify-content: space-between">' + tag(t.state) + '</span><strong style="font-size: 17px">' + esc(t.title) + '</strong><span class="note">' + meta(t) + '</span>'
      + (t.state === "live" || t.state === "finished" ? '<span class="faint small">' + done(t) + ' of ' + t.sets.length + ' sets done</span>' : "") + '<span class="go">Open</span></a>').join("") + '</div>'
      : '<p class="note">' + (homeFilter === "now" ? 'Nothing live or coming up.</p><p class="actions"><a class="button" href="#create">Create a tournament</a></p>' : "None.</p>"))
    + '</section>';
  for (const b of document.querySelectorAll("[data-filter]")) b.onclick = () => { homeFilter = b.dataset.filter; home(); };
}
`;

/** The home's own look, on top of the site's. */
export const HOME_STYLE = `
.hub { flex-direction: column; align-items: stretch; gap: 10px; }
.hub-title { font-size: 19px; }
.hub-big { font-size: 26px; }
.small { font-size: 13px; }
.progress { display: block; height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--ember); border-radius: 3px; }
.mini { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.mini { gap: 0; } .mini li { display: flex; justify-content: space-between; padding: 6px 0; background: none; border: 0; border-radius: 0; } .mini li + li { border-top: 1px solid var(--line); }
.cards.wide { grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
.needs { border-color: var(--button-border); }
.needs h2 { display: flex; align-items: center; gap: 10px; }
section.plain { background: none; border: 0; padding: 0; }
`;
