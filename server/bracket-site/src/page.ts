// The public pages: the home page's tournaments, one tournament (its sign-up,
// bracket, players and news) and its after-report.
import { champion, roundLabel, setLabel, status } from "./bracket.ts";
import { withoutTeam } from "./event-teams.ts";
import { groupSection } from "./group-page.ts";
import { isDouble } from "./group.ts";
import { playedSets } from "./league.ts";
import { leagueCard, seriesCard } from "./league-page.ts";
import { isPrivate, stats, type FeedItem } from "./live.ts";
import type { HomeExtra, Step } from "./public-data.ts";
import type { Report } from "./report.ts";
import { cardButton, MATCHES_CSS, nowAndNext, playable, playUrl, type Linking } from "./page-matches.ts";
import { streamerOf } from "./stream.ts";
import { foot, head, type Nav } from "./style.ts";
import { TEAM_BOX, TEAM_BOX_CSS } from "./team-box.ts";
import { beforeLive, type Tournament } from "./tournament.ts";

export const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LABELS: Record<Tournament["state"], string> = {
  draft: "Draft",
  planned: "Planned",
  sign_ups: "Sign-ups open",
  check_in: "Check-in",
  live: "Live",
  finished: "Finished",
  archived: "Finished",
  cancelled: "Cancelled",
};

/** The look of the public pages, on top of style.ts. */
export const PUBLIC = `<style>${MATCHES_CSS}
.intro { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 28px; align-items: center; padding: 12px 0 6px; }
.intro h1 { margin-top: 6px; } .intro p { color: var(--muted); font-size: 1.0625rem; max-width: 54ch; margin-top: 14px; }
.intro .actions { margin-top: 20px; }
.steps { counter-reset: step; gap: 10px; } .steps li { display: flex; gap: 14px; align-items: flex-start; border-color: var(--border); }
.steps li::before { counter-increment: step; content: counter(step); flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--button); border: 1px solid var(--button-border); color: var(--ember-light); font-weight: 600; font-size: 13px; }
.steps b { display: block; color: var(--ivory); } .steps span { color: var(--muted); font-size: .9375rem; }
.group { display: flex; flex-direction: column; gap: 12px; }
.group header { display: flex; align-items: baseline; gap: 10px; } .group header h2 { margin: 0; }
.tcard { display: flex; flex-direction: column; gap: 10px; padding: 18px; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); color: var(--ivory); min-height: 150px; }
.tcard:hover, .tcard:focus-visible { border-color: var(--ember); background: var(--panel-2); color: var(--ivory); }
.tcard .top-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 8px; font-size: .875rem; color: var(--muted); }
.tcard strong { font-size: 1.125rem; line-height: 1.3; overflow-wrap: anywhere; }
.tcard .meta { color: var(--muted); font-size: .875rem; }
.tcard .end { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: .875rem; color: var(--muted); }
.progress { height: 6px; border-radius: 999px; background: var(--deep); overflow: hidden; flex: 1; } .progress i { display: block; height: 100%; background: linear-gradient(90deg, var(--ember), var(--ember-light)); border-radius: inherit; }
.trophy { color: var(--ember-light); font-weight: 600; }
.event { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 24px; align-items: start; }
.event :is(.lead, .about) { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
/* An event: the title, then what the reader can do, then the rest, so on a phone the button is not under the rules. On a wide screen the panel stands beside both. */
.event.full { grid-template-rows: auto 1fr; gap: 14px 24px; } .event.full .join { grid-column: 2; grid-row: 1 / 3; } .event.full .about { grid-column: 1; }
.event .tags { display: flex; gap: 8px; flex-wrap: wrap; }
.next .who span:not(.faint) { color: var(--muted); font-size: .9375rem; }
.actions .button { white-space: normal; }
.facts { display: flex; flex-wrap: wrap; gap: 1px; margin: 4px 0 0; background: var(--line); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
.facts div { flex: 1 1 140px; padding: 12px 16px; background: var(--panel); }
.facts dt { color: var(--muted); font-size: .8125rem; font-weight: 600; } .facts dd { margin: 2px 0 0; font-weight: 600; }
.join { position: sticky; top: calc(var(--header) + 16px); gap: 14px; background: linear-gradient(180deg, var(--panel-2), var(--panel)); border-color: var(--border); box-shadow: 0 10px 30px rgba(0, 0, 0, .3); }
.join h2 { margin: 0; font-size: 1.125rem; } .join p { color: var(--muted); font-size: .9375rem; }
.join .button, .join button { width: 100%; }
.join .fine { font-size: .8125rem; color: var(--faint); border-top: 1px solid var(--line); padding-top: 12px; }
.join .state { display: flex; align-items: center; gap: 10px; font-weight: 600; } .join .ok { color: var(--success); }
.join .champ { font-size: 22px; color: var(--ember-light); font-weight: 600; }
.split { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.players { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.players li { display: flex; align-items: center; gap: 10px; padding: 10px 12px; }
.players .who { flex: 1; min-width: 0; } .players .who b { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.players .who a { display: block; line-height: 44px; overflow: hidden; text-overflow: ellipsis; }
.players .who span { font-size: .8125rem; color: var(--faint); } .players .who span.warn { color: var(--pending); }
.players .seed { color: var(--faint); font-size: .8125rem; font-variant-numeric: tabular-nums; width: 2ch; text-align: right; }
.players li.me { border-color: var(--button-border); background: linear-gradient(90deg, var(--ember-glow), transparent), var(--panel); }
.feed li { display: flex; gap: 12px; align-items: baseline; padding: 10px 14px; font-size: .9375rem; }
.feed time { flex: none; color: var(--faint); font-size: .8125rem; font-variant-numeric: tabular-nums; min-width: 4.5em; }
.feed li.upset, .feed li.award { border-color: var(--button-border); }
.bracket-wrap { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px 4px 8px; }
.bracket-wrap + .bracket-wrap { margin-top: 4px; }
.bracket-wrap > .label { padding: 0 16px 10px; color: var(--muted); font-size: 13px; font-weight: 600; }
.rules { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px 18px; } .rules h2 { margin: 0 0 8px; font-size: 15px; }
.rules p { white-space: pre-wrap; color: var(--muted); font-size: .9375rem; overflow-wrap: anywhere; }
.podium { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; align-items: end; }
.podium li { display: flex; flex-direction: column; gap: 6px; padding: 18px 20px; text-align: left; }
.podium .place { font-size: .8125rem; font-weight: 600; color: var(--muted); }
.podium .name { font-size: 1.125rem; font-weight: 600; overflow-wrap: anywhere; }
.podium li.p1 { padding: 26px 22px; border-color: var(--ember); background: linear-gradient(160deg, rgba(255, 135, 56, .2), rgba(255, 135, 56, .03) 60%), var(--panel); box-shadow: 0 0 30px var(--ember-glow); }
.podium li.p1 .place { color: var(--ember-light); } .podium li.p1 .name { font-size: 24px; }
.podium li.p2 .place { color: #d9d2c6; } .podium li.p3 .place { color: #c99568; }
.path { display: flex; flex-wrap: wrap; gap: 6px; }
.path span { display: inline-flex; gap: 6px; align-items: center; padding: 2px 9px; border-radius: 4px; font-size: .8125rem; background: var(--deep); border: 1px solid var(--line); color: var(--muted); white-space: nowrap; }
.path span b { font-weight: 600; } .path .w b { color: var(--success); } .path .l b { color: var(--error); }
.place-cell { font-weight: 600; font-variant-numeric: tabular-nums; } .place-cell.p1 { color: var(--ember-light); }
@media (max-width: 900px) { .intro, .event, .split { grid-template-columns: 1fr; } .join { position: static; } .event.full { grid-template-rows: none; } .event.full :is(.join, .about) { grid-area: auto; } }
</style>`;

const FORFEIT_SHORT = { no_show: "NS", dq: "DQ", withdrew: "WD", conceded: "FF" } as const;
const FORMAT_NAMES = { single: "Single elimination", double: "Double elimination", swiss: "Swiss", round_robin: "Round robin" } as const;
const format = (t: Pick<Tournament, "format" | "games_to_win">) => `${FORMAT_NAMES[t.format ?? "single"]} · First to ${t.games_to_win}`;
/** A UTC time the page's script turns into the reader's own. */
export const when = (iso: string, kind: "date" | "time" = "time") =>
  `<time datetime="${escape(iso)}" data-local="${kind}">${escape(kind === "date" ? iso.slice(0, 10) : `${iso.slice(0, 16).replace("T", " ")} UTC`)}</time>`;
export const tag = (t: Tournament) => `<span class="tag ${t.state}">${LABELS[t.state]}</span>`;
/**
 * Every spot is taken: a singles event's cap counts its players, a team
 * event's its teams. The site keeps no waiting list: `enter` and `startTeam`
 * refuse until someone leaves, and then take the next to ask.
 */
export const isFull = (t: Tournament) => t.cap !== null && (t.team ? (t.teams ?? []).length : t.entrants.length) >= t.cap;
// A team event's cap counts teams, shown with them; its players are only counted.
const players = (t: Tournament) => {
  const cap = t.team ? null : t.cap;
  return `${t.entrants.length}${cap ? ` / ${cap}` : ""} player${t.entrants.length === 1 && !cap ? "" : "s"}`;
};

/** A row of "Your next step": what waits, and its one button. Only the first thing to do is orange; an event one is just in asks for nothing. */
function stepRow(step: Step, first: boolean): string {
  const event = `/t/${encodeURIComponent(step.id)}`;
  let state: string;
  let text: string;
  let label = "Open match";
  let href = event;
  switch (step.kind) {
    case "match":
      state = step.held ? '<span class="tag">On hold</span>' : '<span class="tag live">Your set is up</span>';
      text = step.held ? "The organizers are holding this set." : `${escape(step.round)} vs ${escape(step.opponent)}`;
      if (step.join && !step.held) [label, href] = ["Join your match", escape(step.join)];
      break;
    case "check_in":
      state = '<span class="tag check_in">Check-in open</span>';
      text = step.starts_at ? `Starts ${when(step.starts_at)}` : "Check in to play.";
      label = "Check in";
      break;
    case "team_request":
      state = '<span class="tag sign_ups">Team request</span>';
      text = `${escape(step.captain)} asks you to join ${escape(step.team)} for ${escape(step.title)}`;
      [label, href] = ["Answer", `${event}#team-box`];
      break;
    case "team_invite":
      state = '<span class="tag sign_ups">Team invite</span>';
      text = `You are invited to ${escape(step.title)}`;
      [label, href] = ["Answer", `/team/${encodeURIComponent(step.id)}`];
      break;
    case "signed_up":
      state = '<span class="tag">Signed up</span>';
      text = [
        step.starts_at ? `Starts ${when(step.starts_at)}.` : "",
        step.check_in ? "Check in when it opens." : "",
        step.linked ? "" : "Connect Discord in Ember first: Online play, Tournaments, Setup, Discord.",
      ].filter(Boolean).join(" ");
      label = "Open";
      break;
  }
  const kind = step.kind === "signed_up" ? " ghost" : first ? " primary" : "";
  return `<li>${state}<span class="who"><b>${escape(step.title)}</b><span>${text}</span></span><a class="button${kind} play" href="${href}">${label}</a></li>`;
}

/**
 * The home page: what is live, open for sign-ups and coming up, and the
 * latest results. Above it all, what waits for a signed-in player. `viewer`: the signed-in Discord name; `signIn`: whether
 * the site signs people in at all; `admin`: whether they are one, for its
 * Admin link; `me`: their Discord ID, to know the events they are in.
 */
export function home(tournaments: Tournament[], viewer: string | null, signIn: boolean, admin = false, me: string | null = null, extra: HomeExtra = {}): string {
  const by = (states: Tournament["state"][]) =>
    tournaments.filter((each) => states.includes(each.state)).sort((a, b) => (a.starts_at ?? "~").localeCompare(b.starts_at ?? "~"));
  const live = by(["live"]);
  const open = by(["sign_ups", "check_in"]);
  const soon = by(["planned"]);
  const finished = tournaments
    .filter((each) => each.report)
    .sort((a, b) => b.report!.finished_at.localeCompare(a.report!.finished_at))
    .slice(0, 9);
  const card = (t: Tournament, path: string, end: string) =>
    `<a class="tcard" href="/t/${encodeURIComponent(t.id)}${path}"><span class="top-row">${tag(t)}${t.starts_at ? when(t.starts_at) : ""}</span><strong>${escape(t.title)}</strong><span class="meta">${format(t)} · ${players(t)}</span><span class="end">${end}</span></a>`;
  const liveEnd = (t: Tournament) => {
    const done = t.sets.filter((set) => set.winner).length;
    return `<span class="progress" aria-hidden="true"><i style="width: ${t.sets.length ? Math.round((100 * done) / t.sets.length) : 0}%"></i></span><span>${done} of ${t.sets.length} sets</span><span class="go">Watch bracket</span>`;
  };
  // A full event offers no sign-up: the server would refuse it. A team event's spots are its teams'.
  const openEnd = (t: Tournament) => {
    if (t.state === "check_in") {
      // Sign-ups are over: only someone who is in has anything to do here.
      const mine = me ? t.entrants.find((each) => each.discord === me) : undefined;
      if (!mine) return `<span>Check-in, sign-ups are closed</span><span class="go">View</span>`;
      return mine.checked_in ? `<span>You are checked in</span><span class="go">View</span>` : `<span>Check-in is open</span><span class="go now">Check in</span>`;
    }
    if (t.cap === null) return `<span>Open to everyone</span><span class="go">Sign up</span>`;
    const left = t.cap - (t.team ? (t.teams ?? []).length : t.entrants.length);
    const spot = t.team ? "team spot" : "spot";
    return isFull(t) ? `<span>Full: all ${t.cap} ${spot}s are taken</span><span class="go">Details</span>` : `<span>${left} ${spot}${left === 1 ? "" : "s"} left</span><span class="go">Sign up</span>`;
  };
  const joinable = open.find((t) => t.state === "sign_ups" && !isFull(t));
  const group = (title: string, list: Tournament[], draw: (t: Tournament) => string, empty: string) =>
    `<div class="group"><header><h2>${title}</h2>${list.length ? `<span class="faint">${list.length}</span>` : ""}</header>${list.length ? `<div class="cards">${list.map(draw).join("")}</div>` : `<p class="empty">${empty}</p>`}</div>`;
  // A request to join a team says more than "signed up" for the same event; only the first three of those are shown.
  const asked = new Set((extra.steps ?? []).filter((step) => step.kind === "team_request").map((step) => step.id));
  let signedUp = 0;
  const steps = (extra.steps ?? []).filter((step) => step.kind !== "signed_up" || (!asked.has(step.id) && ++signedUp <= 3));
  const elsewhere = [...(extra.leagues ?? []).slice(0, 3).map(leagueCard), ...(extra.series ?? []).slice(0, 3).map(seriesCard)];
  return `${head("Ember brackets", PUBLIC, { name: viewer, signIn, here: "/", admin })}
${steps.length ? `<section class="group" aria-labelledby="next"><header><h2 id="next">Your next step</h2></header><ul class="next">${steps.map((step, index) => stepRow(step, index === 0)).join("")}</ul></section>\n` : ""}<div class="intro"><div><span class="eyebrow">Ultra Street Fighter IV · Ember Netplay</span><h1>Tournaments you play right in the game</h1>
<p>Sign up with Discord, play your sets in Ember with rollback, and the bracket fills itself in as games end.</p>
<p class="actions">${joinable && !steps.length ? `<a class="button primary big" href="/t/${encodeURIComponent(joinable.id)}">Join ${escape(joinable.title)}</a>` : ""}<a class="button big ghost" href="/desk">Run a tournament</a></p></div>
${steps.length ? "" : `<ol class="steps"><li><p><b>Sign in with Discord</b><span>The same account you connected in Ember.</span></p></li><li><p><b>Sign up and check in</b><span>One click on the tournament's page.</span></p></li><li><p><b>Play your sets in Ember</b><span>Results report themselves, no screenshots.</span></p></li></ol>`}</div>
${live.length ? group("Live now", live, (t) => card(t, "", liveEnd(t)), "") : ""}
${group("Open for sign-ups", open, (t) => card(t, "", openEnd(t)), "No tournament is open for sign-ups right now.")}
${soon.length ? group("Coming up", soon, (t) => card(t, "", `<span>Sign-ups open soon</span><span class="go">Details</span>`), "") : ""}
${elsewhere.length ? `<div class="group"><header><h2>Leagues and series</h2></header><div class="cards">${elsewhere.join("")}</div><p class="actions"><a class="button ghost" href="/l">All leagues and series</a></p></div>` : ""}
${group("Results", finished, (t) => card(t, "/report", `<span class="trophy">🏆 ${escape(t.report!.podium[0]?.name ?? "")}</span><span class="go">Results</span>`), "No results yet.")}
${foot()}`;
}

/**
 * One tournament. `viewer`: the signed-in Discord user, who gets the sign-up
 * and check-in buttons; `signIn`: whether the site signs people in at all;
 * `viewerName`: their Discord name, for the top bar; `admin`: whether they are one, for its Admin link.
 */
/** What the page links to: a set's Ember match (the bridge's ID, and whether anyone with the link may watch), and the series and season the event is part of. */
export interface Play {
  bridgeId?: string;
  watch?: boolean;
  series?: { id: string; title: string } | undefined;
  season?: { league: string; id: string; title: string } | undefined;
}

export function page(tournament: Tournament, viewer: string | null, signIn: boolean, viewerName: string | null = null, admin = false, testPlayers = false, play: Play = {}): string {
  const me = (viewer && tournament.entrants.find((each) => each.discord === viewer)?.ember_id) || null;
  // Watch is for the event's staff only, so the public bracket never hands out a set room's link.
  const staff = !!viewer && (admin || tournament.organizers.includes(viewer) || streamerOf(viewer, tournament) !== null);
  const link: Linking = { ...(play.bridgeId ? { bridgeId: play.bridgeId } : {}), me, watch: !!play.watch && staff };
  // A team event's bracket holds team IDs.
  const name = (id: string | null) => (id ? escape(teamName(tournament, id) ?? tournament.entrants.find((each) => each.ember_id === id)?.name ?? id) : "<i>to be decided</i>");
  // Every position of every round gets a slot, a bye's empty, so each set sits
  // level with the sets it is fed by and CSS draws the lines between them.
  const { rounds } = tournament;
  const double = isDouble(tournament);
  const column = (round: number, count: number, straight: boolean) => {
    const slots = Array.from({ length: count }, (_, position) => {
      const set = tournament.sets.find((each) => each.pool === undefined && each.round === round && each.position === position);
      if (!set) return '<div class="slot bye"></div>';
      // The Join button is the card's last row, so the card stays level with the lines between rounds.
      const go = (button: string) => (button ? `<tr class="go"><td colspan="2">${button}</td></tr>` : "");
      const rows = set.entries.map((entry, i) => {
        // A walkover has no games: the winner's cell says W, the other's why they lost it.
        const score = set.scores ? String(set.scores[i]) : set.forfeit ? (set.winner === entry ? "W" : FORFEIT_SHORT[set.forfeit]) : "";
        const won = set.winner ? (set.winner === entry ? ' class="won"' : ' class="lost"') : "";
        return `<tr${won}><td>${name(entry)}</td><td>${score}</td></tr>`;
      });
      return `<div class="slot"><table class="${set.underway ? "live" : status(set)}" aria-label="Set ${set.id}, ${set.underway ? "being played" : status(set)}">${rows.join("")}${go(cardButton(tournament, set, link))}</table></div>`;
    });
    return `<section class="round${straight ? " straight" : ""}"><h2>${roundLabel(round, rounds, double)}</h2><div class="slots">${slots.join("")}</div></section>`;
  };
  const top = Array.from({ length: rounds }, (_, i) => column(i + 1, 2 ** (rounds - i - 1), false));
  for (const set of tournament.sets.filter((each) => each.pool === undefined && each.round > rounds)) top.push(column(set.round, 1, false));
  const won = champion(tournament.sets, rounds);
  if (won) top.push(`<section class="round champion"><h2>Champion</h2><div class="slots"><div class="slot"><p>🏆 ${name(won)}</p></div></div></section>`);
  // A losers round's sets meet the next round's one to one after each odd round.
  // A first losers round made only of byes is left out.
  const bottom = Array.from({ length: double ? 2 * (rounds - 1) : 0 }, (_, i) => -(i + 1))
    .filter((round) => round !== -1 || tournament.sets.some((set) => set.round === -1))
    .map((round) => column(round, 2 ** rounds >> (((1 - round) >> 1) + 1), round % 2 !== 0));
  const bracket = `<div class="bracket-wrap">${double ? '<p class="label">Winners bracket</p>' : ""}<div class="rounds scroll" tabindex="0" role="group" aria-label="${double ? "Winners bracket" : "Bracket"}, scrolls sideways">${top.join("")}</div></div>${bottom.length ? `<div class="bracket-wrap"><p class="label">Losers bracket</p><div class="rounds scroll" tabindex="0" role="group" aria-label="Losers bracket, scrolls sideways">${bottom.join("")}</div></div>` : ""}`;
  const seeded = !beforeLive(tournament);
  const entrants = tournament.entrants
    .map((entrant, index) => {
      const detail = entrant.out
        ? `<span class="warn">${entrant.out.why === "dq" ? "Disqualified" : "Withdrew"}</span>`
        : entrant.test
        ? '<span class="tag planned">Test player</span>'
        : !entrant.ember_id
        ? testPlayers
          ? "Joins as a test player at the start"
          : '<span class="warn">Waiting for Discord to be connected in Ember</span>'
        : tournament.check_in && tournament.state === "check_in"
          ? `<span>${entrant.checked_in ? "Checked in" : "Not checked in yet"}</span>`
          : "";
      return `<li${entrant.discord === viewer ? ' class="me"' : ""}>${seeded ? `<span class="seed">${index + 1}</span>` : ""}<span class="avatar small" aria-hidden="true">${escape([...entrant.name][0]?.toUpperCase() ?? "?")}</span><span class="who"><b>${escape(entrant.name)}</b>${detail}</span>${entrant.checked_in && tournament.state === "check_in" ? '<span class="tag sign_ups">✓</span>' : ""}</li>`;
    })
    .join("");
  const people = tournament.team ? teams(tournament, viewer) : `<div class="group"><header><h2>Players</h2><span class="faint">${players(tournament)}</span></header>${entrants ? `<ul class="players">${entrants}</ul>` : '<p class="empty"><b>No one has signed up yet</b>Be the first.</p>'}</div>`;
  const facts = [
    tournament.starts_at ? ["Starts", when(tournament.starts_at)] : null,
    ["Format", FORMAT_NAMES[tournament.format ?? "single"]],
    ...(tournament.team ? [["Teams", `${tournament.team.size}v${tournament.team.size} ${tournament.team.mode === "crew" ? "crew battle" : "points"}`]] : []),
    ["Sets", `First to ${tournament.games_to_win}`],
    ["Players", players(tournament)],
    ["Check-in", tournament.check_in ? "Before the bracket" : "None"],
  ].filter((each): each is string[] => !!each);
  const part = [
    play.series ? `<a class="button ghost" href="/s/${encodeURIComponent(play.series.id)}">All ${escape(play.series.title)} events</a>` : "",
    play.season ? `<a class="button ghost" href="/l/${encodeURIComponent(play.season.league)}/${encodeURIComponent(play.season.id)}">${escape(play.season.title)} table</a>` : "",
  ].join("");
  const shared = `${tournament.title}: ${format(tournament)}, ${players(tournament)}. ${LABELS[tournament.state]}.`;
  const meta = `\n<meta property="og:title" content="${escape(tournament.title)}"><meta property="og:description" content="${escape(shared)}"><meta name="description" content="${escape(shared)}">`;
  return `${head(tournament.title, (tournament.state === "live" ? '\n<meta http-equiv="refresh" content="30">' : "") + meta + PUBLIC, { name: viewerName, signIn, here: `/t/${tournament.id}`, admin })}
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Brackets</a><span aria-hidden="true">/</span><span>${escape(tournament.title)}</span></nav>
<div class="event full"><div class="lead"><div class="tags">${tag(tournament)}${tournament.official ? '<span class="tag official">Official</span>' : ""}</div><h1>${escape(tournament.title)}</h1></div>
${panel(tournament, viewer, signIn, link)}
<div class="about"><dl class="facts">${facts.map(([term, value]) => `<div><dt>${term}</dt><dd>${value}</dd></div>`).join("")}</dl>
${part ? `<p class="actions">${part}</p>` : ""}
${tournament.state === "live" || tournament.state === "finished" ? summary(tournament) : ""}
${tournament.description ? `<div class="rules"><h2>Rules</h2><p>${escape(tournament.description)}</p></div>` : ""}</div></div>
${nowAndNext(tournament, link, name)}
${tournament.group ? groupSection(tournament) : ""}
${seeded && (!tournament.group || tournament.rounds > 0) ? `<div class="group"><header><h2>${tournament.group ? "Top cut" : "Bracket"}</h2>${tournament.state === "live" ? '<span class="faint">Updates every 30 seconds</span>' : ""}</header>${bracket}</div>` : ""}
${tournament.team && viewer && tournament.state !== "cancelled" ? teamBoxSection(tournament.id) : ""}
${tournament.team && tournament.ties?.length ? ties(tournament) : ""}
${seeded ? `<div class="split">${people}${news(tournament)}</div>` : people}
<script>
for (const button of document.querySelectorAll("button[data-path]")) {
  button.addEventListener("click", async () => {
    if (button.dataset.confirm && !confirm(button.dataset.confirm)) return;
    button.disabled = true;
    const answer = await fetch(button.dataset.path, { method: button.dataset.method, headers: { "content-type": "application/json" }, body: "{}" });
    if (answer.ok) location.reload();
    else { button.disabled = false; document.getElementById("said").textContent = (await answer.json()).error; }
  });
}
</script>
${foot()}`;
}

/** The after-report as a page to share: the podium first. */
export function reportPage(report: Report, id: string, nav?: Nav): string {
  const medal = ["", "Champion", "Second", "Third"];
  const podium = report.podium.map((each) => `<li class="p${each.place}"><span class="place">${medal[each.place] ?? `${each.place}th`}</span><span class="name">${escape(each.name)}</span></li>`).join("");
  const characters = report.players.some((player) => player.characters);
  const players = report.players
    .map((player) => {
      const path = player.path.map((step) => `<span class="${step.won ? "w" : "l"}" title="${escape(step.round)}"><b>${step.won ? "W" : "L"}</b>${escape(step.opponent)} ${step.score[0]}-${step.score[1]}</span>`).join("");
      const chars = player.characters ? Object.keys(player.characters).join(", ") : "";
      return `<tr><td class="place-cell${player.place === 1 ? " p1" : ""}">${player.place ?? ""}</td><td><b>${escape(player.name)}</b></td><td>${player.sets_won}-${player.sets_lost}</td><td>${player.games_won}-${player.games_lost}</td>${characters ? `<td>${escape(chars)}</td>` : ""}<td><div class="path">${path}</div></td></tr>`;
    })
    .join("");
  const upsets = report.upsets.map((upset) => `<li>${escape(upset.winner)} beat ${escape(upset.loser)} <span class="faint">· ${upset.gap} ${upset.gap === 1 ? "seed" : "seeds"} apart</span></li>`).join("");
  const numbers = [
    [String(report.players.length), "players"],
    [String(report.games), "games played"],
    report.longest_set ? [String(report.longest_set.games), "games in the longest set"] : null,
    [String(report.upsets.length), report.upsets.length === 1 ? "upset" : "upsets"],
    report.perfects === null ? null : [String(report.perfects), "perfects"],
    report.time_outs === null ? null : [String(report.time_outs), "time-outs"],
  ].filter((each): each is string[] => !!each);
  return `${head(`${report.title}: results`, `
<meta property="og:title" content="${escape(report.title)}: results">
<meta property="og:description" content="${escape(report.podium.map((each) => `${["", "1st", "2nd", "3rd"][each.place] ?? each.place} ${each.name}`).join(" · "))}">${PUBLIC}`, nav)}
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Brackets</a><span aria-hidden="true">/</span><a href="/t/${encodeURIComponent(id)}">${escape(report.title)}</a><span aria-hidden="true">/</span><span>Results</span></nav>
<div class="titlebar"><div><span class="eyebrow">Results · ${when(report.finished_at, "date")}</span><h1>${escape(report.title)}</h1></div><a class="button" href="/t/${encodeURIComponent(id)}">See the bracket</a></div>
<ol class="podium" aria-label="Podium">${podium}</ol>
<div class="stats">${numbers.map(([n, label]) => `<div><b>${n}</b>${label}</div>`).join("")}</div>
${upsets ? `<div class="group"><header><h2>Upsets</h2></header><ul>${upsets}</ul></div>` : ""}
<div class="group"><header><h2>Standings</h2></header>
<div class="table scroll" tabindex="0" role="group" aria-label="Standings"><table><thead><tr><th>Place</th><th>Player</th><th>Sets</th><th>Games</th>${characters ? "<th>Characters</th>" : ""}<th>Path</th></tr></thead><tbody>${players}</tbody></table></div></div>
${foot()}`;
}

/** The live numbers while it runs and once it is over. */
function summary(tournament: Tournament): string {
  const numbers = stats(tournament);
  return `<div class="stats"><div><b>${numbers.sets.done}<span class="faint" style="font-size: 16px"> / ${numbers.sets.total}</span></b>sets done</div>${tournament.state === "live" ? `<div${numbers.sets.live ? ' class="hot"' : ""}><b>${numbers.sets.live}</b>being played</div>` : ""}<div><b>${numbers.upsets.length}</b>${numbers.upsets.length === 1 ? "upset" : "upsets"}</div></div>`;
}

const ICONS: Partial<Record<FeedItem["kind"], string>> = { upset: "⚡ ", award: "🏅 ", streak: "🔥 ", call: "📣 " };
/** The latest news, newest first. */
function news(tournament: Tournament): string {
  const items = (tournament.feed ?? []).filter((item) => !isPrivate(item)).slice(-10).reverse();
  const time = (at: string) => `<time datetime="${escape(at)}" data-local="clock">${escape(at.slice(11, 16))}</time>`;
  return `<div class="group"><header><h2>Latest</h2></header>${items.length ? `<ul class="feed" aria-label="Latest">${items.map((item) => `<li class="${item.kind}">${time(item.at)}<span>${ICONS[item.kind] ?? ""}${escape(item.text)}</span></li>`).join("")}</ul>` : '<p class="empty">Nothing has happened yet.</p>'}</div>`;
}

/** The side panel: what the viewer can do now, sign in, sign up, check in or leave, or how it stands. */
function panel(tournament: Tournament, viewer: string | null, signIn: boolean, link: Linking): string {
  const path = `/tournaments/${encodeURIComponent(tournament.id)}`;
  const entrant = viewer ? tournament.entrants.find((each) => each.discord === viewer) : undefined;
  const button = (label: string, method: string, to: string, kind = "primary big", ask = "") =>
    `<button class="${kind}" data-method="${method}" data-path="${to}"${ask ? ` data-confirm="${escape(ask)}"` : ""}>${label}</button>`;
  const fine = '<p class="fine">You play your sets in Ember. Connect the same Discord account in the game (Online play, Tournaments, Setup, Discord) so the bracket can place you.</p>';
  const said = '<p id="said" role="alert" class="toast error"></p>';
  const leave = viewer ? button("Leave", "DELETE", `${path}/entrants/${viewer}`, "danger", "Leave this tournament?") : "";
  // A team event's cap counts teams; its players sign up on their own and form them (the team box).
  const full = !tournament.team && isFull(tournament);
  const taken = `<h2>It is full</h2><p>All ${tournament.cap} spots are taken. A spot opens again if a player leaves.</p>`;
  // A full team event still takes players: they join a team that asks them, and no new team can start.
  const teamsFull = tournament.team && isFull(tournament) ? `<p>All ${tournament.cap} team spots are taken. You can still sign up and join a team whose captain asks you.</p>` : "";
  let body: string;
  switch (tournament.state) {
    case "draft":
    case "planned":
      body = `<h2>Sign-ups open soon</h2><p>${tournament.starts_at ? `It starts ${when(tournament.starts_at)}.` : "The organizers have not opened sign-ups yet."}</p>`;
      break;
    case "sign_ups":
    case "check_in": {
      const checking = tournament.state === "check_in";
      if (!signIn) body = full && !checking ? taken : `<h2>${checking ? "Check-in is open" : "Sign-ups are open"}</h2>`;
      else if (!viewer && full && !checking) body = `${taken}<p class="fine">Already signed up? <a href="/signin?back=${encodeURIComponent(`/t/${tournament.id}`)}">Sign in with Discord</a> to see your spot.</p>`;
      else if (!viewer) body = `<h2>${checking ? "Check-in is open" : "Join this tournament"}</h2><p>${checking ? "Sign in to check in." : "Sign in to take your spot."}</p>${checking ? "" : teamsFull}<a class="button primary big" href="/signin?back=${encodeURIComponent(`/t/${tournament.id}`)}">Sign in with Discord</a>${checking ? "" : fine}`;
      else if (!entrant)
        body = checking
          ? `<h2>Sign-ups are closed</h2><p>Check-in is running for those who signed up.</p>`
          : full
            ? taken
            : `<h2>Join this tournament</h2><p>${format(tournament)}.</p>${teamsFull}${button("Sign up", "POST", `${path}/entrants`)}${fine}`;
      else if (checking && !entrant.checked_in) body = `<h2>Check in to play</h2><p>Only players who check in are put in the bracket.</p>${button("Check in", "POST", `${path}/check-in`)}${leave}`;
      else
        body = `<p class="state ok">✓ ${checking ? "You are checked in" : "You are signed up"}</p><p>${entrant.ember_id ? "The bracket is made when the organizers start it. Keep Ember open around the start time." : "Connect this Discord account in Ember (Online play, Tournaments, Setup, Discord) so you can be placed in the bracket."}</p>${leave}`;
      body += said;
      break;
    }
    case "live": {
      const mine = entrant?.ember_id ? playedSets(tournament).find((set) => !set.winner && set.entries.includes(entrant.ember_id) && set.entries[0] && set.entries[1]) : undefined;
      const join = mine && playable(mine) ? playUrl(link.bridgeId, mine.ember_match) : null;
      const opponent = mine ? mine.entries.find((each) => each !== entrant!.ember_id) : null;
      const name = opponent ? (tournament.entrants.find((each) => each.ember_id === opponent)?.name ?? "") : "";
      body = mine
        ? `<h2>Your set is up</h2><p class="state">vs ${escape(name)}</p><p>${setLabel(mine, tournament.rounds, isDouble(tournament))}.${join ? "" : " Open Ember and go to Online, Tournaments."}</p>${join ? `<a class="button primary big" href="${escape(join)}">Join your match</a><p class="fine">Opens your match in Ember. Or in Ember: Tournaments, My matches, Play.</p>` : ""}`
        : entrant?.out
          ? `<h2>You are out</h2><p>${entrant.out.why === "dq" ? "The organizers disqualified you." : "You left this tournament."} Your results so far stay on the bracket.</p>`
          : `<h2>In progress</h2><p>${entrant ? "You have no set to play right now." : "Follow the bracket below; it updates on its own."}</p>`;
      // A singles player can give up this set (they stay in) or the whole event; a team event's are its organizers' to decide.
      if (entrant && !entrant.out && !tournament.team) {
        const give = mine ? button("Forfeit this set", "POST", `${path}/sets/${encodeURIComponent(mine.id)}/concede`, "danger", `Forfeit this set? ${name} goes on and the bracket shows FF. You stay in the tournament.`) : "";
        const quit = button("Leave the tournament", "DELETE", `${path}/entrants/${viewer}`, "danger", "Leave the tournament? Every set you have left goes to your opponent. Your results so far stay.");
        body += `<div class="row">${give}${quit}</div>${said}`;
      }
      break;
    }
    case "finished":
    case "archived": {
      const won = champion(tournament.sets, tournament.rounds);
      const winner = won ? (teamName(tournament, won) ?? tournament.entrants.find((each) => each.ember_id === won)?.name ?? "") : "";
      body = `<span class="eyebrow">Champion</span><p class="champ">🏆 ${escape(winner)}</p>${tournament.report ? `<a class="button primary" href="/t/${encodeURIComponent(tournament.id)}/report">See the results</a>` : ""}`;
      break;
    }
    case "cancelled":
      body = "<h2>Cancelled</h2><p>This tournament will not be played.</p>";
      break;
  }
  return `<section class="join" aria-label="Your spot">${body}</section>`;
}

function teamName(tournament: Tournament, id: string): string | undefined {
  const team = tournament.teams?.find((each) => each.id === id);
  return team && (team.tag ? `[${team.tag}] ${team.name}` : team.name);
}

/** A team event's teams, each with its players, the captain first. */
function teams(tournament: Tournament, viewer: string | null): string {
  const list = tournament.teams ?? [];
  const alone = beforeLive(tournament) ? withoutTeam(tournament) : [];
  const cards = list
    .map((team) => {
      const players = team.players
        .map((discord) => tournament.entrants.find((each) => each.discord === discord))
        .filter((each) => !!each)
        .map((each) => `<span${each.ember_id ? "" : ' class="warn"'}>${escape(each.name)}${each.discord === team.captain ? " (captain)" : ""}${each.test ? ' <span class="tag planned">Test player</span>' : ""}</span>`)
        .join(", ");
      return `<li${team.players.includes(viewer ?? "") ? ' class="me"' : ""}><span class="avatar small" aria-hidden="true">${escape(team.tag?.[0] ?? [...team.name][0]?.toUpperCase() ?? "?")}</span><span class="who"><b><a href="/team/${encodeURIComponent(team.id)}">${escape(teamName(tournament, team.id)!)}</a></b><span>${players}</span></span></li>`;
    })
    .join("");
  return `<div class="group"><header><h2>Teams</h2><span class="faint">${list.length}${tournament.cap ? ` / ${tournament.cap}` : ""}</span></header>${cards ? `<ul class="players">${cards}</ul>` : '<p class="empty"><b>No team yet</b>Sign up, then start a team or accept a captain\'s request.</p>'}${alone.length ? `<p class="faint">In no team yet: ${alone.map((each) => escape(each.name)).join(", ")}</p>` : ""}</div>`;
}

/** Each tie's legs, in the order they were played. */
function ties(tournament: Tournament): string {
  const player = (ember: string | null) => escape(tournament.entrants.find((each) => each.ember_id === ember)?.name ?? "?");
  const rows = (tournament.ties ?? [])
    .map((tie) => {
      const set = tournament.sets.find((each) => each.id === tie.set)!;
      const title = `${teamName(tournament, set.entries[0]!) ?? "?"} vs ${teamName(tournament, set.entries[1]!) ?? "?"}`;
      const legs = tie.legs.length
        ? tie.legs.map((leg) => `<span class="${leg.winner ? "w" : ""}"><b>${leg.winner ? "✓" : "…"}</b>${player(leg.entries[0])} ${leg.scores ? leg.scores.join("-") : leg.forfeit ? "walkover" : "vs"} ${player(leg.entries[1])}</span>`).join("")
        : `<span>Waiting for ${tie.orders[0] || tie.orders[1] ? "one team's" : "both teams'"} order</span>`;
      return `<tr><td><b>${escape(title)}</b><br><span class="faint">${setLabel(set, tournament.rounds, isDouble(tournament))}</span></td><td><div class="path">${legs}</div></td></tr>`;
    })
    .join("");
  return `<div class="group"><header><h2>Ties</h2><span class="faint">${tournament.team!.mode === "crew" ? "Winner stays on" : "Order against order"}</span></header><div class="table"><table><tbody>${rows}</tbody></table></div></div>`;
}

/** The signed-in player's team in a team event (team-box.ts), filled in by its script. */
function teamBoxSection(id: string): string {
  return `<style>${TEAM_BOX_CSS}</style><div class="group" id="team-box" hidden></div><script>${TEAM_BOX}
const teamRoot = document.getElementById("team-box");
// The box is drawn after the page, so a link to it from the home page scrolls here.
teamBox(teamRoot, ${JSON.stringify(id).replace(/</g, "\\u003c")}).then(() => { if (location.hash === "#team-box") teamRoot.scrollIntoView(); });
</script>`;
}
