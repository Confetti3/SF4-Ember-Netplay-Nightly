// The public page's Swiss and round robin section: each pool's standings
// table, then every round's sets with their results.
import { status } from "./bracket.ts";
import { table } from "./group.ts";
import { escape } from "./page.ts";
import type { Tournament } from "./tournament.ts";

const SHORT = { no_show: "NS", dq: "DQ", withdrew: "WD", conceded: "FF" } as const;
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function groupSection(tournament: Tournament): string {
  const group = tournament.group!;
  const swiss = group.kind === "swiss";
  const name = (ember: string | null) => escape(tournament.entrants.find((each) => each.ember_id === ember)?.name ?? "?");
  const pools = group.pools.map((_, pool) => {
    const rows = table(tournament, pool)
      .map((row, rank) => {
        const out = row.out ? ` <span class="warn">${tournament.entrants.find((each) => each.ember_id === row.ember)?.out?.why === "dq" ? "DQ" : "Withdrew"}</span>` : "";
        return `<tr><td>${rank + 1}</td><td><b>${escape(row.name)}</b>${out}</td><td>${row.wins}-${row.losses}${row.byes ? ` <span class="faint">(${row.byes} bye${row.byes > 1 ? "s" : ""})</span>` : ""}</td><td>${swiss ? row.buchholz : row.head_to_head}</td><td>${signed(row.set_diff)}</td><td>${signed(row.game_diff)}</td></tr>`;
      })
      .join("");
    const title = group.pools.length > 1 ? `Pool ${String.fromCharCode(65 + pool)}` : swiss ? "Swiss standings" : "Standings";
    const rounds = Array.from({ length: group.made[pool]! }, (_, i) => {
      const sets = tournament.sets.filter((set) => set.pool === pool && set.round === i + 1);
      const bye = group.byes.find((each) => each.pool === pool && each.round === i + 1);
      const lines = sets.map((set) => {
        // A walkover has no games: W for the winner, why for the other.
        const walk = set.forfeit && (set.winner === set.entries[0] ? `W-${SHORT[set.forfeit]}` : `${SHORT[set.forfeit]}-W`);
        const result = set.scores ? set.scores.join("-") : walk || (set.underway ? "playing" : status(set) === "open" ? "vs" : "");
        return `<span class="${set.winner ? "w" : ""}"><b>${set.winner ? "✓" : "…"}</b>${name(set.entries[0])} ${result} ${name(set.entries[1])}</span>`;
      });
      if (bye) lines.push(`<span><b>–</b>${name(bye.entry)} sits out${swiss ? " (bye, counts as a win)" : ""}</span>`);
      return `<tr><td><b>Round ${i + 1}</b></td><td><div class="path">${lines.join("")}</div></td></tr>`;
    }).join("");
    return `<div class="group"><header><h2>${title}</h2><span class="faint">${swiss ? `Round ${group.made[pool]} of ${group.rounds[pool]}` : `${group.rounds[pool]} rounds`}</span></header>
<div class="table"><table><thead><tr><th>#</th><th>Player</th><th>W-L</th><th>${swiss ? "Buchholz" : "Head-to-head"}</th><th>Sets</th><th>Games</th></tr></thead><tbody>${rows}</tbody></table></div>
<div class="table"><table><tbody>${rounds}</tbody></table></div></div>`;
  });
  const cut = group.cut !== null ? `<p class="faint">The top ${group.cut} go on to a ${group.cut_double || (!group.cut_made && tournament.group_rule?.cut_format === "double") ? "double" : "single"} elimination bracket${group.cut_made ? "" : " once every round is played"}.</p>` : "";
  return pools.join("\n") + cut;
}
