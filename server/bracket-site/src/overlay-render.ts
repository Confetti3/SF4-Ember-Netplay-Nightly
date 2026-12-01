// What each overlay page draws from the overlay JSON (GET /tournaments/{id}/overlay):
// browser code, kept as text and put into the page (overlay-page.ts). It only
// builds HTML strings, so tests run it in Node. `T` is the page's labels
// (overlay-text.ts), `O` its options, `FIGHTERS` the fighter names (fighters.ts).
// Every value from the JSON goes through esc().

export const RENDER = String.raw`const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const fill = (s, n) => String(s).split("{n}").join(String(n));
const DOT = " · ";

/** A round label in the page's language. The JSON names rounds in English as the site does; a label key is taken as it is. */
function word(label, T) {
  const l = String(label == null ? "" : label);
  if (Object.prototype.hasOwnProperty.call(T, l)) return T[l];
  let m = /^(winners |losers )?(final|semifinals?|quarterfinals?|round (\d+))$/i.exec(l);
  if (m) {
    const side = m[1] ? T[/^w/i.test(m[1]) ? "overlay.winners" : "overlay.losers"] + " " : "";
    const what = m[3] ? fill(T["overlay.round"], m[3]) : /^semi/i.test(m[2]) ? T["overlay.semifinal"] : /^quarter/i.test(m[2]) ? T["overlay.quarterfinal"] : T["overlay.final"];
    return side + what;
  }
  if (/^grand final reset$/i.test(l)) return T["overlay.grand_final"] + DOT + T["overlay.reset"];
  if (/^grand final$/i.test(l)) return T["overlay.grand_final"];
  m = /^(?:swiss|round robin,) round (\d+)$/i.exec(l);
  if (m) return fill(T["overlay.round"], m[1]);
  m = /^pool ([a-z]), round (\d+)$/i.exec(l);
  if (m) return fill(T["overlay.pool"], m[1].toUpperCase()) + DOT + fill(T["overlay.round"], m[2]);
  return l;
}

const fighter = (code) => (code && Object.prototype.hasOwnProperty.call(FIGHTERS, code) ? FIGHTERS[code] : code || "");
const player = (s, i, T) => (s && s.players && s.players[i]) || { name: T["overlay.tbd"], seed: null, score: 0, characters: [], winner: false };
const inReview = (s) => !!s && (s.state === "review" || (s.games || []).some((g) => g && g.review));
const scored = (s) => !!s && s.state !== "waiting";
const latest = (p) => (p.characters && p.characters.length ? fighter(p.characters[p.characters.length - 1]) : "");
const firstTo = (s, d, T) => fill(T["overlay.first_to"], (s && s.games_to_win) || (d.tournament && d.tournament.games_to_win) || 1);

function chips(s, d, T) {
  let out = "";
  if (d.set && s.id === d.set.id) out += '<span class="chip stream">' + esc(T["overlay.on_stream"]) + "</span>";
  if (s.state === "live" || s.state === "review") out += '<span class="chip live">' + esc(T["overlay.live"]) + "</span>";
  if (inReview(s)) out += '<span class="chip review">' + esc(T["overlay.in_review"]) + "</span>";
  return out;
}

/** A test player's small tag (staging). */
const testTag = (p) => (p.test ? '<span class="tp">Test</span>' : "");
function scoreboard(d, T) {
  const s = d.set;
  if (!s) return "";
  const side = (i) => {
    const p = player(s, i, T);
    const seed = p.seed == null ? "" : '<span class="seed">' + esc(p.seed) + "</span>";
    return '<div class="side p' + (i + 1) + (p.winner ? " won" : "") + '">' + seed + '<span class="name fit' + (p.winner ? " won-mark" : "") + '" title="' + esc(p.name) + '">' + esc(p.name) + testTag(p) + '</span><span class="score">' + esc(p.score || 0) + "</span></div>";
  };
  const chars = (i) => {
    const name = latest(player(s, i, T));
    return '<span class="chars c' + (i + 1) + ' fit">' + (name ? "<b>" + esc(name) + "</b>" : "") + "</span>";
  };
  const review = inReview(s) ? '<span class="chip review">' + esc(T["overlay.in_review"]) + "</span>" : "";
  return '<div class="panel sb even" data-set="' + esc(s.id) + '">' + side(0) + '<div class="mid">' + esc(T["overlay.vs"]) + "</div>" + side(1) + "</div>" +
    '<div class="panel sb-line">' + chars(0) + '<span class="round"><span>' + esc(word(s.round_label, T)) + DOT + esc(firstTo(s, d, T)) + "</span>" + review + "</span>" + chars(1) + "</div>";
}

function versus(s, T, cls) {
  const a = player(s, 0, T), b = player(s, 1, T);
  const n = (p) => (scored(s) ? '<span class="n">' + esc(p.score || 0) + "</span>" : "");
  const name = (p, i) => '<span class="fit p' + i + (p.winner ? " won-mark" : "") + '" title="' + esc(p.name) + '">' + esc(p.name) + "</span>";
  return '<div class="' + cls + '">' + name(a, 1) + n(a) + '<span class="vs">' + esc(T["overlay.vs"]) + "</span>" + n(b) + name(b, 2) + "</div>";
}

function queue(d, T) {
  // Six rows fit between the life bars and the ticker.
  const rows = (d.set ? [d.set] : []).concat(d.queue || []).slice(0, 6);
  if (!rows.length) return "";
  const row = (s) => '<div class="row' + (d.set && s.id === d.set.id ? " on" : "") + '"><div class="what"><span class="fit">' + esc(word(s.round_label, T)) + "</span><span>" + chips(s, d, T) + "</span></div>" + versus(s, T, "who even") + "</div>";
  return '<div class="panel queue"><span class="eyebrow">' + esc(T["overlay.up_next"]) + "</span>" + rows.map(row).join("") + "</div>";
}

function card(s, d, T) {
  const on = d.set && s.id === d.set.id;
  const live = s.state === "live" || s.state === "review";
  const tag = on || live || inReview(s) ? '<div class="tag">' + chips(s, d, T) + "</div>" : "";
  const row = (i) => {
    const p = player(s, i, T);
    const state = s.state === "done" ? (p.winner ? " won" : " lost") : "";
    const seed = p.seed == null ? "" : '<span class="seed">' + esc(p.seed) + "</span>";
    return '<div class="p' + state + '"><span class="fit' + (p.winner ? " won-mark" : "") + '">' + seed + esc(p.name) + testTag(p) + '</span><span class="s">' + (scored(s) ? esc(p.score || 0) : "") + "</span></div>";
  };
  return '<div class="card' + (live ? " live" : "") + (on ? " on" : "") + '" data-set="' + esc(s.id) + '">' + tag + row(0) + row(1) + "</div>";
}

/** A reset nobody plays yet is left out until it is needed. */
const unplayed = (r) => r.sets.every((s) => s.state === "waiting" && s.players.every((p) => !p || p.name === "TBD" || !p.name));

function bracket(d, T) {
  const b = d.bracket;
  if (!b || !b.rounds || !b.rounds.length) return "";
  const W = [], L = [], F = [];
  b.rounds.forEach((r) => {
    const l = String(r.label || "");
    if (/^grand final/i.test(l) || l === "overlay.grand_final" || l === "overlay.reset") F.push(r);
    else if (/^losers/i.test(l) || l === "overlay.losers") L.push(r);
    else W.push(r);
  });
  // Readable at 1080p: a column holds 8 sets, 4 when losers share the height. Earlier rounds stay on the site.
  const cap = L.length ? 4 : 8;
  const shownW = W.filter((r) => r.sets.length <= cap), shownL = L.filter((r) => r.sets.length <= cap);
  const shownF = F.filter((r, i) => i === 0 || !unplayed(r));
  const col = (r) => '<div class="col"><h2>' + esc(word(r.label, T)) + '</h2><div class="sets">' + r.sets.map((s) => card(s, d, T)).join("") + "</div></div>";
  const side = (rounds, cls) => (rounds.length ? '<div class="side ' + cls + '">' + rounds.map(col).join("") + "</div>" : "");
  const hidden = W.length - shownW.length + L.length - shownL.length;
  return '<div class="panel bracket"><header><span class="eyebrow">' + esc(T["overlay.bracket"]) + '</span><h1 class="fit">' + esc(d.tournament.title) + "</h1>" +
    (hidden ? '<span class="more">+' + hidden + "</span>" : "") + '</header><div class="halves"><div class="sides">' + side(shownW, "winners") + side(shownL, "losers") + "</div>" +
    (shownF.length ? '<div class="final">' + shownF.map(col).join("") + "</div>" : "") + "</div></div>";
}

function standings(d, T) {
  const rows = d.standings;
  if (!rows || !rows.length) return "";
  const bh = rows.some((r) => r.buchholz != null);
  const head = "<tr><th>" + esc(T["overlay.rank"]) + "</th><th></th><th>" + esc(T["overlay.wins"]) + "</th><th>" + esc(T["overlay.losses"]) + "</th><th>" + esc(T["overlay.points"]) + "</th>" + (bh ? "<th>" + esc(T["overlay.buchholz"]) + "</th>" : "") + "</tr>";
  const line = (r) => "<tr><td>" + esc(r.rank) + '</td><td class="fit">' + esc(r.name) + "</td><td>" + esc(r.wins) + "</td><td>" + esc(r.losses) + "</td><td>" + esc(r.points) + "</td>" + (bh ? "<td>" + esc(r.buchholz == null ? "" : r.buchholz) + "</td>" : "") + "</tr>";
  // Several pools: a table each, in two columns of 16 rows; one pool's past 16 rows is split in two.
  const pools = [];
  rows.forEach((r) => {
    const last = pools[pools.length - 1];
    if (last && last.pool === r.pool) last.rows.push(r);
    else pools.push({ pool: r.pool, rows: [r] });
  });
  let tables;
  if (pools.length > 1) {
    const each = Math.max(2, Math.floor(16 / Math.ceil(pools.length / 2)));
    tables = pools.map((p) => ({ caption: p.pool == null ? "" : fill(T["overlay.pool"], p.pool), rows: p.rows.slice(0, each) }));
  } else {
    const shown = rows.slice(0, 32);
    tables = (shown.length > 16 ? [shown.slice(0, Math.ceil(shown.length / 2)), shown.slice(Math.ceil(shown.length / 2))] : [shown]).map((part) => ({ caption: "", rows: part }));
  }
  const table = (t) => "<table>" + (t.caption ? "<caption>" + esc(t.caption) + "</caption>" : "") + "<thead>" + head + "</thead><tbody>" + t.rows.map(line).join("") + "</tbody></table>";
  return '<div class="panel standings"><header><span class="eyebrow">' + esc(T["overlay.standings"]) + '</span><h1 class="fit">' + esc(d.tournament.title) + '</h1></header><div class="tables' + (pools.length > 1 ? " pools" : "") + '">' +
    tables.map(table).join("") + "</div></div>";
}

function podium(d, T) {
  const all = d.podium;
  if (!all || !all.length) return "";
  const name = { 1: T["overlay.champion"], 2: T["overlay.second"], 3: T["overlay.third"] };
  const at = (n) => all.filter((p) => p.place === n);
  const step = (p) => '<div class="step p' + Math.min(p.place, 3) + '"><span class="place">' + esc(name[p.place] || p.place + ".") + '</span><span class="who fit">' + esc(p.name) + "</span></div>";
  return '<div class="panel podium"><span class="eyebrow">' + esc(T["overlay.podium"]) + '</span><h1 class="fit">' + esc(d.tournament.title) + '</h1><div class="steps">' +
    at(2).concat(at(1), at(3), all.filter((p) => p.place > 3)).map(step).join("") + "</div></div>";
}

/** The ticker's lines: the newest feed item first, then the casters. */
function tickerLines(d, T) {
  const lines = (d.feed || []).slice().reverse().map((f) => f.text).filter(Boolean);
  if (d.casters && d.casters.length) lines.push(T["overlay.casters"] + ": " + d.casters.join(" & "));
  return lines;
}

function ticker(d, T) {
  const lines = tickerLines(d, T);
  if (!lines.length) return "";
  return '<div class="panel ticker"><span class="label eyebrow fit">' + esc(d.tournament.title) + '</span><div class="items">' +
    lines.map((t, i) => '<div class="item' + (i === 0 ? " on" : "") + '"><span class="fit">' + esc(t) + "</span></div>").join("") + "</div></div>";
}

function dock(d, T) {
  const s = d.set;
  // A narrow panel: names keep their size and end in an ellipsis instead of shrinking.
  const p = (i) => {
    const x = player(s, i, T);
    return '<div class="p' + (x.winner ? " won" : "") + '"><span class="cut' + (x.winner ? " won-mark" : "") + '" title="' + esc(x.name) + '">' + (x.seed == null ? "" : '<span class="sub">' + esc(x.seed) + "</span> ") + esc(x.name) + testTag(x) + '</span><span class="s">' + esc(x.score || 0) + "</span></div>";
  };
  const chars = s ? [latest(player(s, 0, T)), latest(player(s, 1, T))] : [];
  const now = s
    ? '<div class="sub">' + esc(word(s.round_label, T)) + DOT + esc(firstTo(s, d, T)) + "</div>" + p(0) + p(1) +
      (chars[0] || chars[1] ? '<div class="sub">' + esc(chars[0] || "?") + '<span class="vs">' + esc(T["overlay.vs"]) + "</span>" + esc(chars[1] || "?") + "</div>" : "") +
      (inReview(s) ? '<span class="chip review">' + esc(T["overlay.in_review"]) + "</span>" : "")
    : '<div class="sub">' + esc(T["overlay.tbd"]) + "</div>";
  const live = s && (s.state === "live" || s.state === "review") ? '<span class="chip live">' + esc(T["overlay.live"]) + "</span>" : "";
  const line = (q) => {
    const a = player(q, 0, T), b = player(q, 1, T);
    const n = (x) => (scored(q) ? " " + esc(x.score || 0) : "");
    return '<li><div class="sub">' + esc(word(q.round_label, T)) + " " + chips(q, d, T) + "</div><div>" + esc(a.name) + n(a) + '<span class="vs">' + esc(T["overlay.vs"]) + "</span>" + n(b).trim() + (n(b) ? " " : "") + esc(b.name) + "</div></li>";
  };
  const next = (d.queue || []).map(line).join("");
  return '<section><h2><span class="cut">' + esc(d.tournament.title) + "</span></h2></section>" +
    "<section><h2><span>" + esc(T["overlay.on_stream"]) + "</span>" + live + "</h2>" + now + "</section>" +
    (next ? "<section><h2><span>" + esc(T["overlay.up_next"]) + "</span></h2><ol>" + next + "</ol></section>" : "") +
    (d.casters && d.casters.length ? "<section><h2><span>" + esc(T["overlay.casters"]) + "</span></h2>" + d.casters.map(esc).join("<br>") + "</section>" : "");
}

const KINDS = { scoreboard, queue, bracket, standings, podium, ticker, dock };

function render(kind, d, T) {
  return d && KINDS[kind] ? KINDS[kind](d, T) : "";
}

/**
 * What OBS should do now that the JSON changed, for a page given ?scenes=1 or ?clip=1:
 * the scene when the shown set goes live or ends, the replay buffer on a new upset.
 * The first JSON a page sees sets the memo only, so reloading a source switches nothing.
 */
function cues(memo, d, O) {
  const s = d.set;
  const on = !!s && (s.state === "live" || s.state === "review");
  const top = (d.feed || []).reduce((n, f) => Math.max(n, f.n || 0), 0);
  const next = { set: s ? s.id : null, on: on, feed: top };
  if (!memo) return { memo: next, scene: null, clip: false };
  let scene = null;
  if (O.scenes && on && !memo.on && O.live_scene) scene = O.live_scene;
  if (O.scenes && !on && memo.on && O.break_scene) scene = O.break_scene;
  const clip = !!O.clip && (d.feed || []).some((f) => f.kind === "upset" && (f.n || 0) > memo.feed);
  return { memo: next, scene: scene, clip: clip };
}`;
