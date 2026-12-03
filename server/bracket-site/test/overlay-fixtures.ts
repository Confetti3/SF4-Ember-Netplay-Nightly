// Overlay JSON as GET /tournaments/{id}/overlay gives it, for the overlay page
// tests and a local screenshot check: single and double elimination (with the
// reset played), Swiss with a top cut, a team event and a finished one.

type State = "waiting" | "live" | "review" | "done";
type Game = { winner: 0 | 1 | null; characters: [string | null, string | null]; review: boolean };

function set(id: string, round_label: string, state: State, a: [string, number | null] | null, b: [string, number | null] | null, games: Game[] = [], games_to_win = 2) {
  const score = (slot: 0 | 1) => games.filter((game) => !game.review && game.winner === slot).length;
  const done = state === "done";
  const winner = done ? (score(0) > score(1) ? 0 : 1) : null;
  const player = (entry: [string, number | null] | null, slot: 0 | 1) => ({
    name: entry?.[0] ?? "TBD",
    seed: entry?.[1] ?? null,
    score: score(slot),
    characters: games.map((game) => game.characters[slot]).filter((code): code is string => !!code),
    winner: winner === slot,
  });
  const phase = state === "done" ? "done" : state === "waiting" ? "before" : state === "review" ? "between" : "game";
  return { id, round_label, state, phase, games_to_win, players: [player(a, 0), player(b, 1)], games };
}
const g = (winner: 0 | 1 | null, a: string, b: string, review = false): Game => ({ winner, characters: [a, b], review });

const base = (id: string, title: string, format: string, extra: object = {}) => ({
  version: `${id}-1`,
  tournament: { id, title, format, state: "live", games_to_win: 2, team: null },
  casters: ["Ultra Dave", "Mika Commentary"],
  set: null as unknown,
  queue: [] as unknown[],
  standings: null as unknown,
  bracket: null as unknown,
  podium: null as unknown,
  feed: [
    { n: 11, kind: "set_live", text: "Winners semifinals: Daigo Fan vs Infiltration is live.", at: "2026-12-01T18:00:00Z" },
    { n: 12, kind: "upset", text: "Upset: seed 6 Gamerbee knocks out seed 3 Momochi Jr.", at: "2026-12-01T18:04:00Z" },
    { n: 13, kind: "streak", text: "Tokido Lite has won 3 sets in a row.", at: "2026-12-01T18:06:00Z" },
  ],
  ...extra,
});

const stream = () => set("w2-1", "Winners semifinals", "live", ["Daigo Fan", 1], ["Infiltration with a Very Long Sponsor Name", 8], [g(0, "RYU", "AGL"), g(1, "RYU", "JHA"), g(0, "KEN", "JHA", true)]);

export function singleFixture() {
  const r1 = [
    set("1-1", "Quarterfinals", "done", ["Daigo Fan", 1], ["Kazunoko", 8], [g(0, "RYU", "YUN"), g(0, "RYU", "YUN")]),
    set("1-2", "Quarterfinals", "done", ["Infiltration", 4], ["Bonchan", 5], [g(0, "AGL", "SGT"), g(1, "AGL", "SGT"), g(0, "AGL", "SGT")]),
    set("1-3", "Quarterfinals", "done", ["Tokido Lite", 2], ["Fuudo", 7], [g(1, "GKI", "RIC"), g(0, "GKI", "RIC"), g(0, "GKI", "RIC")]),
    set("1-4", "Quarterfinals", "live", ["Momochi Jr", 3], ["Gamerbee", 6], [g(1, "KEN", "JHA")]),
  ];
  const semis = [{ ...stream(), round_label: "Semifinals" }, set("2-2", "Semifinals", "waiting", ["Tokido Lite", 2], null)];
  const final = [set("3-1", "Final", "waiting", null, null)];
  return {
    ...base("single", "Ember Winter Cup", "single"),
    set: semis[0]!,
    queue: [r1[3], semis[1]],
    bracket: { rounds: [{ label: "Quarterfinals", sets: r1 }, { label: "Semifinals", sets: semis }, { label: "Final", sets: final }] },
  };
}

export function doubleFixture() {
  const w = (n: number, sets: ReturnType<typeof set>[]) => ({ label: n === 3 ? "Winners final" : n === 2 ? "Winners semifinals" : "Winners round 1", sets });
  const l = (label: string, sets: ReturnType<typeof set>[]) => ({ label, sets });
  const players = ["Daigo Fan", "Tokido Lite", "Momochi Jr", "Infiltration", "Gamerbee", "Bonchan", "Poongko", "Haitani"];
  const done = (id: string, label: string, a: number, b: number) => set(id, label, "done", [players[a]!, a + 1], [players[b]!, b + 1], [g(0, "RYU", "KEN"), g(0, "RYU", "KEN")]);
  const grand = set("gf", "Grand final", "done", ["Daigo Fan", 1], ["Tokido Lite", 2], [g(0, "RYU", "GKI"), g(1, "RYU", "GKI"), g(1, "RYU", "GKI"), g(1, "RYU", "GKI")]);
  const reset = set("gf2", "Grand final reset", "live", ["Daigo Fan", 1], ["Tokido Lite", 2], [g(0, "RYU", "GKI"), g(null, "RYU", "GKI", true)]);
  return {
    ...base("double", "Ultra Weekly #41", "double"),
    set: reset,
    queue: [],
    bracket: {
      rounds: [
        w(1, [done("w1-1", "Winners round 1", 0, 7), done("w1-2", "Winners round 1", 3, 4), done("w1-3", "Winners round 1", 1, 6), done("w1-4", "Winners round 1", 2, 5)]),
        w(2, [done("w2-1", "Winners semifinals", 0, 3), done("w2-2", "Winners semifinals", 1, 2)]),
        w(3, [done("w3-1", "Winners final", 1, 0)]),
        l("Losers round 1", [done("l1-1", "Losers round 1", 4, 7), done("l1-2", "Losers round 1", 5, 6)]),
        l("Losers round 2", [done("l2-1", "Losers round 2", 2, 4), done("l2-2", "Losers round 2", 3, 5)]),
        l("Losers semifinal", [done("l3-1", "Losers semifinal", 2, 3)]),
        l("Losers final", [done("l4-1", "Losers final", 0, 2)]),
        { label: "Grand final", sets: [grand] },
        { label: "Grand final reset", sets: [reset] },
      ],
    },
  };
}

export function swissFixture() {
  const names = ["Daigo Fan", "Tokido Lite", "Momochi Jr", "Xian Cosplay", "Infiltration", "Gamerbee", "Bonchan", "Poongko", "Haitani", "Fuudo", "Sako", "Kazunoko"];
  const cut = [set("c1-1", "Semifinals", "live", ["Tokido Lite", 1], ["Sako", 4], [g(1, "GKI", "ELN")]), set("c1-2", "Semifinals", "waiting", ["Daigo Fan", 2], ["Xian Cosplay", 3])];
  return {
    ...base("swiss", "Belgian Ladder Open", "swiss"),
    set: cut[0],
    queue: [cut[1]],
    standings: names.map((name, i) => ({ rank: i + 1, name, wins: 4 - Math.floor(i / 3), losses: Math.floor(i / 3), points: 3 * (4 - Math.floor(i / 3)), buchholz: 12 - i * 0.5 })),
    bracket: { rounds: [{ label: "Semifinals", sets: cut }, { label: "Final", sets: [set("c2-1", "Final", "waiting", null, null)] }] },
  };
}

export function teamFixture() {
  const tie = set("t1", "Round robin, round 2", "live", ["Team Ember", null], ["Brussels Beatdown", null], [g(0, "CMY", "DJY"), g(1, "HUG", "DJY")], 3);
  return {
    ...base("teams", "Crew Battle League", "round_robin", { casters: [] }),
    tournament: { id: "teams", title: "Crew Battle League", format: "round_robin", state: "live", games_to_win: 3, team: { size: 3, mode: "crew" } },
    set: tie,
    queue: [set("t2", "Round robin, round 2", "waiting", ["Antwerp Anti-Airs", null], ["Ghent Grapplers", null])],
    standings: [
      { rank: 1, name: "Team Ember", wins: 2, losses: 0, points: 6, buchholz: null },
      { rank: 2, name: "Brussels Beatdown", wins: 1, losses: 1, points: 3, buchholz: null },
      { rank: 3, name: "Antwerp Anti-Airs", wins: 1, losses: 1, points: 3, buchholz: null },
      { rank: 4, name: "Ghent Grapplers", wins: 0, losses: 2, points: 0, buchholz: null },
    ],
  };
}

export function finishedFixture() {
  const final = set("3-1", "Final", "done", ["Daigo Fan", 1], ["Tokido Lite", 2], [g(0, "RYU", "GKI"), g(1, "RYU", "GKI"), g(0, "RYU", "GKI")]);
  return {
    ...base("finished", "Friday Night Fights #12", "single"),
    tournament: { id: "finished", title: "Friday Night Fights #12", format: "single", state: "finished", games_to_win: 2, team: null },
    set: final,
    bracket: { rounds: [{ label: "Final", sets: [final] }] },
    podium: [{ place: 1, name: "Daigo Fan" }, { place: 2, name: "Tokido Lite" }, { place: 3, name: "Momochi Jr" }, { place: 3, name: "Infiltration" }],
  };
}

export const FIXTURES: Record<string, () => object> = { single: singleFixture, double: doubleFixture, swiss: swissFixture, teams: teamFixture, finished: finishedFixture };
