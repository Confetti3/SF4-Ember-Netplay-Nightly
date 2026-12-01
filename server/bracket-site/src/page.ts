// A read-only bracket page: one column a round, each set with its players
// and score.
import { champion, roundLabel, status } from "./bracket.ts";
import { stats } from "./live.ts";
import type { Report } from "./report.ts";
import { foot, head } from "./style.ts";
import { beforeLive, type Tournament } from "./tournament.ts";

export const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STATES: Record<Tournament["state"], string> = {
  draft: "Being set up.",
  planned: "Sign-ups are not open yet.",
  sign_ups: "Sign-ups are open.",
  check_in: "Check-in is open.",
  live: "Live.",
  finished: "Finished.",
  archived: "Finished.",
  cancelled: "Cancelled.",
};

/**
 * `viewer`: the signed-in Discord user, who gets the sign-up and check-in
 * buttons; `signIn`: whether the site signs people in at all.
 */
/**
 * The home page: who is signed in, the tournaments open or live, and the
 * reports of those finished lately. `viewer`: the signed-in Discord name;
 * `signIn`: whether the site signs people in at all.
 */
export function home(tournaments: Tournament[], viewer: string | null, signIn: boolean): string {
  const OPEN = ["sign_ups", "check_in", "live"];
  const open = tournaments.filter((each) => OPEN.includes(each.state));
  const finished = tournaments
    .filter((each) => each.report)
    .sort((a, b) => b.report!.finished_at.localeCompare(a.report!.finished_at))
    .slice(0, 10);
  const link = (each: Tournament, path: string, note: string) => `<a class="card" href="/t/${encodeURIComponent(each.id)}${path}"><strong>${escape(each.title)}</strong><span class="note">${note}</span></a>`;
  return `${head("Ember brackets", "Brackets", "", { name: viewer, signIn, here: "/" })}
<h1>Ember brackets</h1>
<h2>Now</h2>
${open.length ? `<div class="cards">${open.map((each) => link(each, "", STATES[each.state])).join("")}</div>` : "<p>No tournament is open or live right now.</p>"}
<h2>Results</h2>
${finished.length ? `<div class="cards">${finished.map((each) => link(each, "/report", each.report!.podium[0] ? `won by ${escape(each.report!.podium[0].name)}` : "")).join("")}</div>` : "<p>No results yet.</p>"}
${foot}`;
}

/** `viewerName`: the signed-in Discord name, for the top bar. */
export function page(tournament: Tournament, viewer: string | null, signIn: boolean, viewerName: string | null = null): string {
  const name = (id: string | null) => (id ? escape(tournament.entrants.find((each) => each.ember_id === id)?.name ?? id) : "<i>to be decided</i>");
  // Every position of every round gets a slot, a bye's empty, so each set sits
  // level with the sets it is fed by and CSS draws the lines between them.
  const { rounds } = tournament;
  const double = tournament.format === "double";
  const column = (round: number, count: number, straight: boolean) => {
    const slots = Array.from({ length: count }, (_, position) => {
      const set = tournament.sets.find((each) => each.round === round && each.position === position);
      if (!set) return '<div class="slot bye"></div>';
      const rows = set.entries.map((entry, i) => {
        const score = set.scores ? String(set.scores[i]) : "";
        const won = set.winner && set.winner === entry ? ' class="won"' : "";
        return `<tr${won}><td>${name(entry)}</td><td>${score}</td></tr>`;
      });
      return `<div class="slot"><table class="${set.underway ? "live" : status(set)}" aria-label="Set ${set.id}, ${status(set)}">${rows.join("")}</table></div>`;
    });
    return `<section class="round${straight ? " straight" : ""}"><h2>${roundLabel(round, rounds, double)}</h2><div class="slots">${slots.join("")}</div></section>`;
  };
  const top = Array.from({ length: rounds }, (_, i) => column(i + 1, 2 ** (rounds - i - 1), false));
  for (const set of tournament.sets.filter((each) => each.round > rounds)) top.push(column(set.round, 1, false));
  const won = champion(tournament.sets, rounds);
  if (won) top.push(`<section class="round champion"><h2>Champion</h2><div class="slots"><div class="slot"><p>${name(won)}</p></div></div></section>`);
  // A losers round's sets meet the next round's one to one after each odd round.
  // A first losers round made only of byes is left out.
  const bottom = Array.from({ length: double ? 2 * (rounds - 1) : 0 }, (_, i) => -(i + 1))
    .filter((round) => round !== -1 || tournament.sets.some((set) => set.round === -1))
    .map((round) => column(round, 2 ** rounds >> (((1 - round) >> 1) + 1), round % 2 !== 0));
  const bracket = `<div class="rounds">${top.join("")}</div>${bottom.length ? `<h2>Losers bracket</h2><div class="rounds">${bottom.join("")}</div>` : ""}`;
  const entrants = tournament.entrants.map((entrant) => `<li>${escape(entrant.name)}${entrant.ember_id ? "" : " (waiting for Discord to be connected in Ember)"}</li>`).join("");
  return `${head(tournament.title, "Bracket", tournament.state === "live" ? '\n<meta http-equiv="refresh" content="30">' : "", { name: viewerName, signIn, here: `/t/${tournament.id}` })}
<h1>${escape(tournament.title)}</h1>
<p>${double ? "Double" : "Single"} elimination, first to ${tournament.games_to_win}. ${STATES[tournament.state]}</p>
${signIn ? buttons(tournament, viewer) : ""}
${tournament.state === "live" || tournament.state === "finished" ? summary(tournament) : ""}
${beforeLive(tournament) ? `<h2>Entrants</h2><ol>${entrants}</ol>` : bracket}
<script>
for (const button of document.querySelectorAll("button[data-path]")) {
  button.addEventListener("click", async () => {
    const answer = await fetch(button.dataset.path, { method: button.dataset.method, headers: { "content-type": "application/json" }, body: "{}" });
    if (answer.ok) location.reload();
    else document.getElementById("said").textContent = (await answer.json()).error;
  });
}
</script>
${foot}`;
}

/** The after-report as a page to share: the podium first. */
export function reportPage(report: Report, id: string): string {
  const medal = ["", "1st", "2nd", "3rd"];
  const podium = report.podium.map((each) => `<li>${medal[each.place] ?? each.place} ${escape(each.name)}</li>`).join("");
  const players = report.players
    .map((player) => {
      const path = player.path.map((step) => `${escape(step.round)}: ${step.won ? "beat" : "lost to"} ${escape(step.opponent)} ${step.score[0]}-${step.score[1]}`).join("; ");
      const characters = player.characters ? Object.keys(player.characters).join(", ") : "not known";
      return `<tr><td>${player.place ?? ""}</td><td>${escape(player.name)}</td><td>${player.sets_won}-${player.sets_lost}</td><td>${player.games_won}-${player.games_lost}</td><td>${escape(characters)}</td><td>${path}</td></tr>`;
    })
    .join("");
  const upsets = report.upsets.map((upset) => `<li>${escape(upset.winner)} over ${escape(upset.loser)} (${upset.gap} seeds)</li>`).join("");
  return `${head(`${report.title}: results`, "Results", `
<meta property="og:title" content="${escape(report.title)}: results">
<meta property="og:description" content="${escape(report.podium.map((each) => `${medal[each.place] ?? each.place} ${each.name}`).join(" · "))}">`)}
<h1>${escape(report.title)}</h1>
<ol aria-label="Podium">${podium}</ol>
<p>${report.games} games${report.longest_set ? `, the longest set ${report.longest_set.games} games` : ""}${report.perfects === null ? "" : `, ${report.perfects} perfects, ${report.time_outs} time-outs`}.</p>
${upsets ? `<h2>Upsets</h2><ul>${upsets}</ul>` : ""}
<h2>Players</h2>
<div class="wide"><table><tr><th>Place</th><th>Player</th><th>Sets</th><th>Games</th><th>Characters</th><th>Path</th></tr>${players}</table></div>
<p><a href="/t/${encodeURIComponent(id)}">The bracket</a></p>
${foot}`;
}

/** The live numbers and the latest news, while it runs and once it is over. */
function summary(tournament: Tournament): string {
  const numbers = stats(tournament);
  const upsets = numbers.upsets.slice(0, 3).map((upset) => `${escape(upset.winner)} over ${escape(upset.loser)}`);
  const news = (tournament.feed ?? []).slice(-5).reverse().map((item) => `<li>${escape(item.text)}</li>`).join("");
  return `<p>${numbers.sets.live} live, ${numbers.sets.done} of ${numbers.sets.total} sets done.${upsets.length ? ` Upsets: ${upsets.join(", ")}.` : ""}</p>${news ? `<ul aria-label="Latest">${news}</ul>` : ""}`;
}

/** What the viewer can do now: sign in, sign up, leave or check in. */
function buttons(tournament: Tournament, viewer: string | null): string {
  if (!["sign_ups", "check_in"].includes(tournament.state)) return "";
  const path = `/tournaments/${encodeURIComponent(tournament.id)}`;
  if (!viewer) return `<p><a href="/signin?back=${encodeURIComponent(`${path}/bracket`)}">Sign in with Discord</a> to sign up.</p>`;
  const entrant = tournament.entrants.find((each) => each.discord === viewer);
  const button = (label: string, method: string, to: string) => `<button data-method="${method}" data-path="${to}">${label}</button>`;
  const shown = !entrant
    ? tournament.state === "sign_ups" ? button("Sign up", "POST", `${path}/entrants`) : ""
    : [
        tournament.state === "check_in" && !entrant.checked_in ? button("Check in", "POST", `${path}/check-in`) : "",
        entrant.checked_in ? "You are checked in." : "",
        button("Leave", "DELETE", `${path}/entrants/${viewer}`),
      ].join(" ");
  return `<p>${shown}</p><p id="said" role="status"></p>`;
}
