// The home page: what waits for the signed-in player, the tournaments by
// state, a few leagues and series, and the latest results.
import { leagueCard, seriesCard } from "./league-page.ts";
import { escape, format, isFull, players, PUBLIC, tag, when } from "./page.ts";
import type { HomeExtra, Step } from "./public-data.ts";
import { foot, head } from "./style.ts";
import { byStart, type Tournament } from "./tournament.ts";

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
    tournaments.filter((each) => states.includes(each.state)).sort(byStart);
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
