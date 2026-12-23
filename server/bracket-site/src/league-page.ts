// The public pages of a series, a season's table and a team
// (docs/design/LEAGUES_SEASONS_TEAMS.md §7), in the look of page.ts.
import type { Award } from "./awards.ts";
import { champion } from "./bracket.ts";
import { TIEBREAKERS, type League, type Season, type SeasonState, type Standing } from "./league.ts";
import type { LeagueCard, SeasonLinks, SeriesCard } from "./public-data.ts";
import { escape, isFull, PUBLIC, tag, when } from "./page.ts";
import { aheadWeeks, type Series } from "./series.ts";
import { foot, head, type Nav } from "./style.ts";
import type { Team } from "./team.ts";
import type { Tournament } from "./tournament.ts";

const EVERY: Record<Series["every"], string> = { weekly: "Every week", biweekly: "Every two weeks", monthly: "Every month" };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const STATE: Record<SeasonState, string> = { upcoming: "Coming up", running: "Running", ended: "Ended, not closed yet", closed: "Closed" };
const KEYS: Record<(typeof TIEBREAKERS)[number], string> = {
  events_won: "events won",
  head_to_head: "sets between those tied",
  best_result: "best placement",
  set_ratio: "share of sets won",
  game_diff: "game difference",
};

const crumbs = (...parts: [string, string | null][]) =>
  `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Brackets</a>${parts.map(([label, path]) => `<span aria-hidden="true">/</span>${path ? `<a href="${path}">${escape(label)}</a>` : `<span>${escape(label)}</span>`}`).join("")}</nav>`;
const facts = (rows: [string, string][]) => `<dl class="facts">${rows.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** A league as a card that opens its season's table. */
export const leagueCard = (league: LeagueCard) =>
  `<a class="tcard" href="/l/${encodeURIComponent(league.id)}/${encodeURIComponent(league.season.id)}"><span class="top-row"><span class="tag ${league.season.state === "running" ? "sign_ups" : ""}">${STATE[league.season.state]}</span>${league.season.ends_at ? `<span>ends ${when(league.season.ends_at, "date")}</span>` : ""}</span><strong>${escape(league.title)}</strong><span class="meta">${escape(league.season.title)}${league.top[0] ? ` · 1st ${escape(league.top[0].name)}, ${league.top[0].points} points` : ""}</span><span class="end"><span></span><span class="go">Open table</span></span></a>`;

/** A series as a card that opens its page. */
export const seriesCard = (series: SeriesCard) =>
  `<a class="tcard" href="/s/${encodeURIComponent(series.id)}"><span class="top-row"><span class="tag ${series.paused ? "cancelled" : "sign_ups"}">${series.paused ? "Paused" : EVERY[series.every]}</span>${series.next?.starts_at ? when(series.next.starts_at) : ""}</span><strong>${escape(series.title)}</strong><span class="meta">${series.league ? `Counts for ${escape(series.league)} · ` : ""}${series.next ? `Next: ${escape(series.next.title)}` : "No event planned"}</span><span class="end"><span></span><span class="go">All events</span></span></a>`;

/** Every league and series (`/l`). */
export function leaguesPage(leagues: LeagueCard[], series: SeriesCard[], nav: Nav): string {
  const group = (title: string, note: string, cards: string[], empty: string) =>
    `<div class="group"><header><h2>${title}</h2><span class="faint">${note}</span></header>${cards.length ? `<div class="cards">${cards.join("")}</div>` : `<p class="empty">${empty}</p>`}</div>`;
  return `${head("Leagues and series", PUBLIC, nav)}
<div class="titlebar"><h1>Leagues and series</h1></div>
${group("Leagues", "Points across a season's events", leagues.map(leagueCard), "No league yet.")}
${group("Series", "Events that come back every week or month", series.map(seriesCard), "No series yet.")}
${foot()}`;
}

/** A series' or season's event, with its winner once there is one. */
function eventCard(t: Tournament): string {
  const winner = t.report?.podium[0]?.name ?? t.teams?.find((team) => team.id === champion(t.sets, t.rounds))?.name ?? "";
  return `<a class="tcard" href="/t/${encodeURIComponent(t.id)}"><span class="top-row">${tag(t)}${t.starts_at ? when(t.starts_at, "date") : ""}</span><strong>${escape(t.title)}</strong><span class="meta">${t.team ? `${(t.teams ?? []).length} teams` : `${t.entrants.length} player${t.entrants.length === 1 ? "" : "s"}`}</span><span class="end">${winner ? `<span class="trophy">🏆 ${escape(winner)}</span>` : "<span></span>"}<span class="go">Open</span></span></a>`;
}

/** A series: when it runs, its next event, and the past ones with their winners. */
export function seriesPage(series: Series, events: Tournament[], season: { league: League; season: Season } | null, nav: Nav): string {
  const schedule = series.every === "monthly" ? `${EVERY.monthly}, the ${ordinal(series.day!)}` : `${EVERY[series.every]}, ${DAYS[series.weekday!]}`;
  // Events are made in start order; an organizer may move one, so order by start.
  const upcoming = events.filter((each) => ["planned", "sign_ups", "check_in", "live"].includes(each.state)).sort((a, b) => (a.starts_at ?? "").localeCompare(b.starts_at ?? ""));
  const next = upcoming[0];
  const later = upcoming.slice(1);
  const joinable = next?.state === "sign_ups" && !isFull(next);
  const past = events.filter((each) => !upcoming.includes(each) && each.state !== "draft").reverse();
  const rules = [
    ["Schedule", `${schedule}, ${escape(series.time)} UTC`],
    ["Sets", `First to ${series.template.games_to_win}, ${{ single: "single elimination", double: "double elimination", swiss: "Swiss", round_robin: "round robin" }[series.template.format]}`],
    ...(series.template.team ? [["Teams", `${series.template.team.size}v${series.template.team.size} ${series.template.team.mode === "crew" ? "crew battle" : "points"}`] as [string, string]] : []),
    ["Sign-ups", `${series.sign_ups_hours} hours before`],
    ...(season ? [["Counts for", escape(season.season.title)] as [string, string]] : []),
  ] as [string, string][];
  return `${head(series.title, PUBLIC, nav)}
${crumbs(["Leagues", "/l"], [series.title, null])}
<div class="event"><div class="lead"><div class="tags">${series.paused ? '<span class="tag cancelled">Paused</span>' : '<span class="tag sign_ups">Running</span>'}</div><h1>${escape(series.title)}</h1>${facts(rules)}${season ? `<p class="actions"><a class="button ghost" href="/l/${encodeURIComponent(season.league.id)}/${encodeURIComponent(season.season.id)}">${escape(season.season.title)} table</a></p>` : ""}</div>
<section class="join" aria-label="Next event">${next ? `<span class="eyebrow">Next</span><h2>${escape(next.title)}</h2><p>${next.starts_at ? when(next.starts_at) : ""}</p><a class="button${joinable ? " primary" : ""} big" href="/t/${encodeURIComponent(next.id)}">${joinable ? "Sign up" : "Open event"}</a>` : `<h2>No event yet</h2><p>${series.paused ? "The series is paused." : `Events appear ${aheadWeeks(series)} weeks ahead.`}</p>`}</section></div>
${later.length ? `<div class="group"><header><h2>Coming up</h2><span class="faint">${aheadWeeks(series)} weeks ahead</span></header><div class="cards">${later.map(eventCard).join("")}</div></div>` : ""}
<div class="group"><header><h2>Past events</h2><span class="faint">${past.length}</span></header>${past.length ? `<div class="cards">${past.map(eventCard).join("")}</div>` : '<p class="empty">None yet.</p>'}</div>
${foot()}`;
}

/** A season's table, its rules, adjustments and awards. */
export function seasonPage(league: League, season: Season, state: SeasonState, rows: Standing[], awards: Award[], nav: Nav, links: SeasonLinks = { events: [], finals: null, series: [], seasons: [] }): string {
  const qualify = season.finals?.qualify ?? 0;
  const table = rows
    .map(
      (row, index) =>
        `<tr${index < qualify ? ' class="in"' : index === qualify && qualify ? ' class="cut"' : ""}><td class="place-cell${index === 0 ? " p1" : ""}">${index + 1}</td><td><b>${escape(row.name)}</b></td><td><b>${row.points}</b></td><td>${row.events}</td><td>${row.won}</td><td>${row.best ? ordinal(row.best) : ""}</td><td>${row.sets_won}-${row.sets_lost}</td><td>${row.games_won - row.games_lost >= 0 ? "+" : ""}${row.games_won - row.games_lost}</td></tr>`,
    )
    .join("");
  const points = Object.entries(season.points)
    .map(([place, value]) => `${place === "*" ? "others" : ordinal(Number(place))} ${value}`)
    .join(" · ");
  const rules: [string, string][] = [
    ["State", STATE[state]],
    ...(season.starts_at || season.ends_at ? [["Dates", `${season.starts_at ? when(season.starts_at, "date") : "…"} to ${season.ends_at ? when(season.ends_at, "date") : "…"}`] as [string, string]] : []),
    ["Points", escape(points)],
    ["Counts", season.best_of ? `Best ${season.best_of} results` : "Every result"],
    ["Smallest event", season.min_entrants ? `${season.min_entrants} players; smaller events give no points` : "Any size"],
    ["Ties", `Then ${(season.tiebreakers ?? TIEBREAKERS).map((key) => KEYS[key]).join(", then ")}`],
    ...(season.finals ? [["Finals", `Top ${qualify} qualify`] as [string, string]] : []),
  ];
  const tiers = Object.entries(season.tiers ?? {})
    .map(([tier, table]) => `<li><b>${escape(tier)}</b> <span class="faint">${escape(Object.entries(table).map(([place, value]) => `${place === "*" ? "others" : ordinal(Number(place))} ${value}`).join(" · "))}</span></li>`)
    .join("");
  const adjustments = (season.adjustments ?? []).map((each) => `<li><span><b>${escape(each.name)}</b> ${each.points >= 0 ? "+" : ""}${each.points}: ${escape(each.reason)}</span></li>`).join("");
  const given = awards.map((award) => `<li><img src="/emblems/${award.kind}.svg" alt="" width="28" height="28"><span><b>${escape(award.name)}</b> ${escape(award.title)} <span class="faint">${escape(award.detail)}</span></span></li>`).join("");
  const { finals } = links;
  const onward = [
    finals ? `<a class="button" href="/t/${encodeURIComponent(finals.id)}">Finals event</a>` : "",
    ...links.seasons.map((each) => `<a class="button ghost" href="/l/${encodeURIComponent(league.id)}/${encodeURIComponent(each.id)}">${escape(each.title)}</a>`),
  ].join("");
  return `${head(`${season.title}: ${league.title}`, PUBLIC, nav)}
${crumbs(["Leagues", "/l"], [league.title, null], [season.title, null])}
<div class="titlebar"><div><span class="eyebrow">${escape(league.title)}</span><h1>${escape(season.title)}</h1></div><span class="tag ${state === "running" ? "sign_ups" : state === "upcoming" ? "planned" : ""}">${STATE[state]}</span></div>
${onward ? `<p class="actions">${onward}</p>\n` : ""}<div class="columns"><div class="main">
<div class="group"><header><h2>Standings</h2>${state === "closed" ? '<span class="faint">Final</span>' : qualify ? `<span class="faint">top ${qualify} go to the finals</span>` : ""}</header>${
    rows.length
      ? `<div class="table"><table><thead><tr><th>#</th><th>Player</th><th>Points</th><th>Events</th><th>Won</th><th>Best</th><th>Sets</th><th>Games</th></tr></thead><tbody>${table}</tbody></table></div>`
      : '<p class="empty"><b>No results yet</b>The table fills in as the season\'s events finish.</p>'
  }</div>
<div class="group"><header><h2>Events</h2><span class="faint">${links.events.length}</span></header>${links.events.length ? `<div class="cards">${links.events.map(eventCard).join("")}</div>` : '<p class="empty">No events yet.</p>'}</div>
${links.series.length ? `<div class="group"><header><h2>Series</h2></header><div class="cards">${links.series.map(seriesCard).join("")}</div></div>\n` : ""}${given ? `<div class="group"><header><h2>Awards</h2></header><ul class="feed">${given}</ul></div>` : ""}</div>
<aside class="aside"><div class="group"><header><h2>Season rules</h2></header>${facts(rules)}</div>
${tiers ? `<div class="group"><header><h2>Tiers</h2></header><ul class="feed">${tiers}</ul></div>` : ""}
${adjustments ? `<div class="group"><header><h2>Adjustments</h2></header><ul class="feed">${adjustments}</ul></div>` : ""}</aside></div>
${foot()}`;
}

/** A team: its roster and the events it entered. */
export function teamPage(team: Team, events: Tournament[], nav: Nav, viewer: string | null = null): string {
  const roster = team.members
    .map((member) => {
      const role = member.discord === team.captain ? "Captain" : member.role === "sub" ? "Substitute" : "Starter";
      return `<li><span class="avatar small" aria-hidden="true">${escape([...member.name][0]?.toUpperCase() ?? "?")}</span><span class="who"><b>${escape(member.name)}</b><span>${role}${member.invited ? " · invited, not joined yet" : ""}</span></span></li>`;
    })
    .join("");
  const card = (t: Tournament) => {
    const won = champion(t.sets, t.rounds) === team.id;
    return `<a class="tcard" href="/t/${encodeURIComponent(t.id)}"><span class="top-row">${tag(t)}${t.starts_at ? when(t.starts_at, "date") : ""}</span><strong>${escape(t.title)}</strong><span class="meta">${t.team!.size}v${t.team!.size} ${t.team!.mode === "crew" ? "crew battle" : "points"}</span><span class="end">${won ? '<span class="trophy">🏆 Won</span>' : "<span></span>"}<span class="go">Open</span></span></a>`;
  };
  const name = team.tag ? `[${team.tag}] ${team.name}` : team.name;
  // An invited player who is signed in says yes here.
  const invited = viewer !== null && team.members.some((member) => member.discord === viewer && member.invited);
  const join = invited ? `<div class="group"><p>You are invited to ${escape(team.name)}.</p><p class="actions"><button class="primary" id="join" data-path="/teams/${encodeURIComponent(team.id)}/join">Join the team</button><button class="ghost" id="decline" data-path="/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(viewer!)}" data-confirm="${escape(`Decline the invitation to ${team.name}?`)}">Decline</button></p><p class="error" id="error" role="alert"></p></div>${JOIN_SCRIPT}` : "";
  return `${head(name, PUBLIC, nav)}
${crumbs([name, null])}
<div class="titlebar"><div><span class="eyebrow">Team${team.size ? ` · plays ${team.size}v${team.size}` : ""}</span><h1>${escape(name)}</h1></div>${viewer !== null && viewer === team.captain ? `<a class="button" href="/desk#team/${encodeURIComponent(team.id)}">Manage team</a>` : ""}</div>
${join}
<div class="group"><header><h2>Roster</h2><span class="faint">${team.members.length}</span></header><ul class="players">${roster}</ul></div>
<div class="group"><header><h2>Events</h2><span class="faint">${events.length}</span></header>${events.length ? `<div class="cards">${events.map(card).join("")}</div>` : '<p class="empty">No events yet.</p>'}</div>
${foot()}`;
}

const JOIN_SCRIPT = `<script>
const answer = async (button, method, failed) => {
  if (button.dataset.confirm && !confirm(button.dataset.confirm)) return;
  button.disabled = true;
  const r = await fetch(button.dataset.path, { method });
  if (r.ok) location.reload();
  else { document.getElementById("error").textContent = (await r.json().catch(() => ({}))).error || failed; button.disabled = false; }
};
const join = document.getElementById("join");
const decline = document.getElementById("decline");
join.onclick = () => answer(join, "POST", "Could not join");
decline.onclick = () => answer(decline, "DELETE", "Could not decline");
</script>`;
