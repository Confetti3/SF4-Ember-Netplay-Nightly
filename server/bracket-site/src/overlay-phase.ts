// Overlays through a set (the desk's Auto mode): each overlay page shows its
// plate only in the phases it belongs to, so the same browser sources in OBS
// need no switching by hand. Browser code, kept as text and put into the page
// after RENDER (overlay-render.ts); tests run it in Node.
//
//   before the set   player cards (Up next) and the bracket or standings, taking turns, with the ticker
//   in a game        the scoreboard alone, clear of the life bars
//   between games    the scoreboard with the games so far
//   set over         a result card on the scoreboard for RESULT_MS, then the bracket or standings and the ticker
//   event over       the podium
//
// A desk pin shows one plate alone until its set ends; Manual shows every
// plate always, as before Auto. OBS scene switching (scenes=1) follows the
// same phases: Game in a game and between games, Intermission before and
// after a set, the end scene (else Intermission) once the event is over.

/** How long the result card stays up once the set on stream ends. */
export const RESULT_MS = 12_000;
/** Before a set, the player cards and the bracket take turns this long each. */
export const TURN_MS = 20_000;

export const PHASE = String.raw`const RESULT_MS = ${RESULT_MS}, TURN_MS = ${TURN_MS};

/**
 * What the page remembers between polls: the set it last saw on stream and,
 * once that set ended, its result and when the page noticed. The first data
 * only sets what is on, so reloading a source shows no old result.
 */
function follow(seen, d, now) {
  const next = seen ? { ...seen } : { shown: null, ended: null, at: 0 };
  if (!d || d.idle) return { shown: null, ended: null, at: 0 };
  const s = d.set;
  const on = s && s.phase !== "done" ? s.id : null;
  if (seen && seen.shown && seen.shown !== on) {
    const done = s && s.id === seen.shown && s.phase === "done" ? s : d.last_done && d.last_done.id === seen.shown ? d.last_done : null;
    if (done) { next.ended = done; next.at = now; }
  }
  next.shown = on;
  return next;
}

/** The phase the overlays are in: before, game, between, result, after, idle, end (or none when there is no event). */
function phaseOf(seen, d, now) {
  if (!d || d.idle) return "none";
  const state = d.tournament && d.tournament.state;
  if (state === "finished" || state === "archived") return "end";
  if (seen && seen.ended && now - seen.at < RESULT_MS) return "result";
  const s = d.set;
  if (!s) return "idle";
  if (s.phase === "done") return "after";
  return s.phase === "game" || s.phase === "between" ? s.phase : "before";
}

/** The big plate between sets: the bracket, or the standings while there is no bracket (Swiss or round robin before a cut). */
const big = (d) => (d.bracket && d.bracket.rounds && d.bracket.rounds.length ? "bracket" : "standings");

/** The plates on now, by the desk's director (d.director) and the phase. */
function platesOf(phase, d, now) {
  const all = ["scoreboard", "queue", "bracket", "standings", "podium", "ticker"];
  if (phase === "none") return [];
  const dir = d.director || { mode: "auto", pin: null, hidden: [] };
  if (dir.mode === "manual") return all;
  if (dir.pin) return [dir.pin];
  let on;
  if (phase === "before") on = [Math.floor(now / TURN_MS) % 2 ? big(d) : "queue", "ticker"];
  else if (phase === "game" || phase === "between" || phase === "result") on = ["scoreboard"];
  else if (phase === "end") on = ["podium"];
  else on = [big(d), "ticker"];
  return on.filter((p) => !(dir.hidden || []).includes(p));
}

/** Before the set: both players big, with their seeds, the round and how many games win it. */
function cards(d, T) {
  const s = d.set;
  if (!s) return "";
  const side = (i) => {
    const p = player(s, i, T);
    return '<div class="vcard p' + (i + 1) + '">' + (p.seed == null ? "" : '<span class="seed">' + esc(p.seed) + "</span>") + '<b class="big fit" title="' + esc(p.name) + '">' + esc(p.name) + testTag(p) + "</b></div>";
  };
  return '<div class="panel vs-head"><span class="eyebrow">' + esc(T["overlay.up_next"]) + DOT + esc(word(s.round_label, T)) + DOT + esc(firstTo(s, d, T)) + "</span></div>" +
    '<div class="panel vs even">' + side(0) + '<div class="mid"><b>' + esc(T["overlay.vs"]) + "</b></div>" + side(1) + "</div>";
}

/** Between games: each game so far and who won it (with the fighters once the bridge reports them). */
function gameList(d, T) {
  const s = d.set;
  const games = ((s && s.games) || []).filter((g) => g && !g.review);
  if (!games.length) return "";
  const name = (i) => player(s, i, T).name;
  const row = (g, n) => {
    const who = (i) => '<span class="' + (g.winner === i ? "w" : "") + (i ? " r" : "") + ' fit">' + esc(fighter(g.characters && g.characters[i]) || name(i)) + "</span>";
    return '<div class="row"><span class="g">' + esc(fill(T["overlay.game"], n + 1)) + "</span>" + who(0) + '<span class="g r">' + esc(T["overlay.vs"]) + "</span>" + who(1) + "</div>";
  };
  return '<div class="panel games"><span class="eyebrow">' + esc(T["overlay.between"]) + DOT + esc(player(s, 0, T).score || 0) + " - " + esc(player(s, 1, T).score || 0) + "</span>" + games.map(row).join("") + "</div>";
}

/** The set on stream just ended: who won, the score (FF for a forfeit) and each game. */
function resultCard(s, d, T) {
  if (!s) return "";
  const won = s.players[0] && s.players[0].winner ? 0 : 1;
  const w = player(s, won, T), l = player(s, 1 - won, T);
  const games = (s.games || []).filter((g) => g && !g.review);
  const score = games.length || w.score || l.score ? esc(w.score || 0) + " - " + esc(l.score || 0) : "FF";
  const chip = (g, n) => '<span class="' + (g.winner === won ? "w" : "") + '">' + esc(fill(T["overlay.game"], n + 1)) + (g.characters && g.characters[g.winner] ? " " + esc(fighter(g.characters[g.winner])) : "") + "</span>";
  return '<div class="panel result"><span class="eyebrow">' + esc(word(s.round_label, T)) + DOT + esc(T["overlay.set_over"]) + '</span><b class="win fit">' + esc(fill(T["overlay.wins_set"], w.name)) + "</b>" +
    '<span class="score">' + score + '</span><span class="muted fit">' + esc(T["overlay.vs"]) + " " + esc(l.name) + "</span>" + (games.length ? '<div class="chips">' + games.map(chip).join("") + "</div>" : "") + "</div>";
}

/** What a page of this kind draws in this phase: the new plates in Auto, else the kind's own. */
function drawn(kind, phase, seen, d, T) {
  const auto = !d.director || d.director.mode !== "manual";
  if (auto && kind === "scoreboard" && phase === "result") return resultCard(seen && seen.ended, d, T);
  if (auto && kind === "scoreboard" && phase === "between") return render(kind, d, T) + gameList(d, T);
  if (auto && kind === "queue" && phase === "before" && !(d.director && d.director.pin)) return cards(d, T);
  return render(kind, d, T);
}

/** The dock's line: what the overlays do now. */
function directing(phase, d, T) {
  const dir = d.director || {};
  if (dir.mode === "manual") return T["overlay.manual"];
  const shown = { game: T["overlay.live"], between: T["overlay.between"], result: T["overlay.set_over"], before: T["overlay.up_next"], end: T["overlay.podium"] };
  if (dir.pin) return T["overlay.pinned"] + ": " + T[dir.pin === "queue" ? "overlay.up_next" : "overlay." + dir.pin];
  return shown[phase] || T[big(d) === "bracket" ? "overlay.bracket" : "overlay.standings"];
}

/**
 * The OBS scene for this phase (scenes=1): live_scene in a game, between games
 * and on the result card, end_scene (else break_scene) once the event is over,
 * break_scene otherwise. Only a change of phase switches: the first phase a
 * page sees sets the memo only. A new upset saves the replay buffer (clip=1).
 */
function cues(memo, d, O, phase) {
  const scene = phase === "game" || phase === "between" || phase === "result" ? O.live_scene : phase === "end" ? O.end_scene || O.break_scene : phase === "none" ? null : O.break_scene;
  const top = ((d && d.feed) || []).reduce((n, f) => Math.max(n, f.n || 0), 0);
  const next = { scene: scene, feed: top };
  if (!memo) return { memo: next, scene: null, clip: false };
  const to = O.scenes && scene && scene !== memo.scene ? scene : null;
  const clip = !!O.clip && ((d && d.feed) || []).some((f) => f.kind === "upset" && (f.n || 0) > memo.feed);
  return { memo: { scene: scene || memo.scene, feed: Math.max(top, memo.feed) }, scene: to, clip: clip };
}`;
