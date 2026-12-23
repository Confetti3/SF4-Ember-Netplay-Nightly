// The overlay pages' look (overlay-page.ts): plates readable over any game
// picture, laid out on a 1920x1080 stage that keeps clear of USF4's own HUD.
// USF4's HUD at 1080p (src/ui/MatchHud.cxx, measured on the 720p frame x1.5):
// portraits in the top corners to x 219 and from x 1701, the K.O. sign from y 60,
// names and life bars from y 111, gauges down to y 1008. So the scoreboard's
// names sit in the top band (y 0 to 58) between the portraits, its round line
// in the bottom band under the gauges, the queue under the left life bar, and
// the bracket, standings and podium (which cover the timer) are for break scenes.

/** The two themes: the site's Ember palette (style.ts), and a plain black and white one. */
const THEMES = `:root { --plate: rgba(15, 14, 13, .92); --plate-2: rgba(38, 34, 32, .96); --edge: #ff8738; --text: #f3ebdd; --muted: #d2c6b8; --accent: #ff8738; --accent-ink: #1b120b; --live: #ff5a48; --line: rgba(255, 135, 56, .35); }
:root.clean { --plate: rgba(0, 0, 0, .86); --plate-2: rgba(30, 30, 30, .94); --edge: #ffffff; --text: #ffffff; --muted: #dddddd; --accent: #ffffff; --accent-ink: #000000; --live: #ff4b4b; --line: rgba(255, 255, 255, .35); }`;

// A plate's small labels never draw below about 14px: under scale < 1 they grow
// against the plate's scale (max(size, least / scale)).
const BASE = `@font-face { font-family: "Inter"; font-weight: 400; src: url("/assets/inter-latin-400.woff2") format("woff2"); }
@font-face { font-family: "Inter"; font-weight: 600; src: url("/assets/inter-latin-600.woff2") format("woff2"); }
* { box-sizing: border-box; }
html, body { margin: 0; background: transparent; overflow: hidden; }
:root.chroma, :root.chroma body { background: #00ff00; }
body { color: var(--text); font: 600 24px/1.2 "Inter", "Segoe UI", "Noto Sans", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei", "Noto Sans CJK JP", sans-serif; -webkit-font-smoothing: antialiased;
  text-shadow: 0 2px 0 #000, 0 0 4px rgba(0, 0, 0, .9); font-variant-numeric: tabular-nums; }
#stage { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; }
.panel { position: absolute; background: var(--plate); border: 2px solid var(--edge); border-radius: 10px; box-shadow: 0 4px 18px rgba(0, 0, 0, .55); transform: scale(var(--scale, 1)); }
.fit { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.eyebrow { color: var(--accent); font-size: 22px; letter-spacing: .14em; text-transform: uppercase; }
.muted { color: var(--muted); font-weight: 400; }
.chip { display: inline-flex; align-items: center; gap: 8px; padding: 2px 12px; border: 2px solid currentColor; border-radius: 999px; font-size: 18px; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; }
.chip.live { color: #fff; border-color: var(--live); background: rgba(0, 0, 0, .35); }
.chip.live::before { content: ""; width: 10px; height: 10px; border-radius: 50%; background: var(--live); animation: beat 1.6s ease-in-out infinite; }
.chip.review { color: var(--accent-ink); background: #ffd166; border-color: #ffd166; text-shadow: none; }
.chip.review::before { content: "?"; font-weight: 600; }
.chip.stream { color: var(--accent-ink); background: var(--accent); border-color: var(--accent); text-shadow: none; }
.won-mark::before { content: "\\25B6"; font-size: .6em; margin-right: 8px; vertical-align: .15em; }
.fade { animation: fade .35s ease-out; }
@keyframes fade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes beat { 50% { opacity: .35; } }
:root.still *, :root.still *::before { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }`;

/**
 * Scoreboard: names and scores in the top band, the round and characters under the gauges.
 * With safe=1 both strips sit 27px (2.5%) in from the edge, over the top of the K.O. sign
 * and the bottom of the gauges, for a TV or capture that crops the edges.
 */
const SCOREBOARD = `.sb { top: 3px; left: 50%; width: 1260px; margin-left: -630px; height: 56px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: stretch; transform-origin: 50% 0; overflow: hidden; }
.sb .side { display: flex; align-items: center; gap: 12px; padding: 0 0 0 14px; min-width: 0; }
.sb .p2 { flex-direction: row-reverse; padding: 0 14px 0 0; }
.sb .name { flex: 1; font-size: 36px; }
.sb .p2 .name { text-align: right; }
.sb .seed { flex: none; min-width: 34px; padding: 0 6px; height: 30px; display: grid; place-items: center; border: 2px solid var(--muted); border-radius: 6px; color: var(--muted); font-size: 18px; text-shadow: none; }
.sb .score { flex: none; width: 66px; height: 100%; display: grid; place-items: center; font-size: 42px; background: var(--plate-2); border-left: 2px solid var(--line); }
.sb .p2 .score { border-left: 0; border-right: 2px solid var(--line); }
.sb .won .score { background: var(--accent); color: var(--accent-ink); text-shadow: none; }
.sb .mid { display: grid; place-items: center; padding: 0 16px; color: var(--muted); font-size: 22px; text-transform: uppercase; }
.sb-line { bottom: 3px; left: 50%; width: 1260px; margin-left: -630px; height: 60px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; padding: 0 18px; transform-origin: 50% 100%; }
.sb-line .round { font-size: 26px; text-align: center; display: flex; align-items: center; gap: 14px; }
.sb-line .chars { font-size: 24px; color: var(--muted); }
.sb-line .chars b { color: var(--text); }
.sb-line .c2 { text-align: right; }
:root.safe .sb { top: 27px; }
:root.safe .sb-line { bottom: 27px; }`;

/** Up next: the stream set and the sets after it, a column from under the life bars (y 201) down to the ticker's band (y 856). */
const QUEUE = `.queue { left: 80px; top: 230px; width: 820px; padding: 22px 26px 26px; display: flex; flex-direction: column; gap: 14px; transform-origin: 0 0; }
.queue .row { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; background: var(--plate-2); border-left: 6px solid var(--line); border-radius: 6px; }
.queue .row.on { border-left-color: var(--accent); }
.queue .what { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 20px; color: var(--muted); font-weight: 400; }
.queue .what > span:last-child, .card .tag, .dock h2 > span:last-child { display: flex; gap: 8px; }
.queue .who { display: flex; align-items: baseline; gap: 14px; font-size: 32px; }
.queue .who .fit { flex: 1 1 0; }
.queue .who .vs { flex: none; color: var(--muted); font-size: 22px; text-transform: uppercase; }
.queue .who .n { flex: none; width: 40px; text-align: center; }
.queue .who .p2 { text-align: right; }`;

/** The bracket on a break scene: winners above, losers below, the grand final on the right. */
const BRACKET = `.bracket { left: 60px; top: 50px; width: 1800px; height: 980px; padding: 20px 24px; display: flex; flex-direction: column; gap: 12px; transform-origin: 50% 50%; }
.bracket header { display: flex; align-items: baseline; gap: 18px; }
.bracket header h1 { margin: 0; font-size: 34px; }
.bracket .halves { flex: 1; display: flex; gap: 18px; min-height: 0; }
.bracket .sides { flex: 1; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.bracket .side { flex: 1; display: flex; gap: 14px; min-height: 0; }
.bracket .side.losers { border-top: 2px dashed var(--line); padding-top: 12px; }
.bracket .col { flex: 1 1 0; display: flex; flex-direction: column; min-width: 0; }
.bracket .col h2 { margin: 0 0 6px; font-size: max(20px, calc(15px / var(--scale, 1))); color: var(--accent); letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bracket .sets { flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: 6px; }
.bracket .final { flex: 0 0 300px; display: flex; flex-direction: column; justify-content: center; gap: 18px; }
.bracket .final .col { flex: none; }
.card { background: var(--plate-2); border: 2px solid var(--line); border-radius: 6px; overflow: hidden; }
.card.live { border-color: var(--live); }
.card.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
.card .tag { display: flex; gap: 6px; padding: 2px 6px; background: rgba(0, 0, 0, .35); }
.card .tag .chip { font-size: max(16px, calc(14px / var(--scale, 1))); padding: 0 8px; border-width: 1px; }
.card .p { display: flex; align-items: center; height: 34px; font-size: 21px; }
.card .p + .p { border-top: 1px solid var(--line); }
.card .p .fit { flex: 1; padding: 0 10px; }
.card .p .s { flex: none; width: 40px; height: 100%; display: grid; place-items: center; background: rgba(0, 0, 0, .35); }
.card .p.won .s { background: var(--accent); color: var(--accent-ink); text-shadow: none; }
.card .p.lost .fit { color: var(--muted); font-weight: 400; }
.card .seed { color: var(--muted); font-size: max(17px, calc(14px / var(--scale, 1))); margin-right: 6px; }
.tp { display: inline-block; margin-left: 6px; padding: 0 4px; border: 1px solid currentColor; border-radius: 4px; font-size: 0.55em; line-height: 1.4; vertical-align: middle; opacity: 0.75; text-transform: uppercase; letter-spacing: 0.04em; }
.bracket .more { font-size: 18px; color: var(--muted); font-weight: 400; }`;

/** Swiss and round robin standings: one table, two columns past 16 players; a table per pool. */
const STANDINGS = `.standings { left: 50%; top: 70px; width: 1240px; margin-left: -620px; padding: 22px 28px 26px; transform-origin: 50% 0; }
.standings header { display: flex; align-items: baseline; gap: 18px; margin-bottom: 12px; }
.standings header h1 { margin: 0; font-size: 34px; }
.standings .tables { display: flex; gap: 24px; }
.standings table { flex: 1; border-collapse: collapse; }
.standings .tables.pools { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 24px; }
.standings caption { text-align: left; padding: 0 10px 4px; font-size: 22px; color: var(--accent); letter-spacing: .1em; text-transform: uppercase; }
.standings th { font-size: max(20px, calc(15px / var(--scale, 1))); color: var(--accent); text-transform: uppercase; letter-spacing: .08em; text-align: right; padding: 4px 10px; }
.standings th:nth-child(2) { text-align: left; }
.standings td { font-size: 28px; padding: 7px 10px; text-align: right; border-top: 1px solid var(--line); }
.standings td:nth-child(2) { text-align: left; max-width: 420px; }
.standings td:first-child { color: var(--muted); width: 64px; }
.standings tr.cut td { border-top: 3px solid var(--accent); }`;

/** The podium: second, champion and third side by side, the champion's plate highest. */
const PODIUM = `.podium { left: 50%; top: 140px; width: 1500px; margin-left: -750px; padding: 26px 30px 34px; text-align: center; transform-origin: 50% 0; }
.podium h1 { margin: 0 0 6px; font-size: 40px; }
.podium .steps { display: flex; align-items: flex-end; justify-content: center; gap: 24px; margin-top: 28px; }
.podium .step { flex: 1 1 0; max-width: 460px; display: flex; flex-direction: column; gap: 10px; padding: 18px; background: var(--plate-2); border: 2px solid var(--line); border-radius: 8px; }
.podium .step .place { font-size: 24px; color: var(--accent); text-transform: uppercase; letter-spacing: .1em; }
.podium .step .who { font-size: 40px; }
.podium .step.p1 { min-height: 300px; justify-content: flex-end; border-color: var(--accent); }
.podium .step.p1 .who { font-size: 54px; }
.podium .step.p2 { min-height: 230px; justify-content: flex-end; }
.podium .step.p3 { min-height: 180px; justify-content: flex-end; }`;

/** The ticker: a lower third for a break scene, one feed item at a time. */
const TICKER = `.ticker { left: 120px; right: 120px; bottom: 140px; height: 84px; display: flex; align-items: center; gap: 22px; padding: 0 26px; transform-origin: 50% 100%; overflow: hidden; }
.ticker .label { flex: none; max-width: 420px; }
.ticker .items { position: relative; flex: 1; height: 100%; min-width: 0; }
.ticker .item { position: absolute; inset: 0; display: flex; align-items: center; font-size: 32px; opacity: 0; transition: opacity .4s; }
.ticker .item.on { opacity: 1; }
.ticker .item .fit { width: 100%; }`;

/** The dock: a caster's or producer's panel in an OBS custom browser dock, from 300px wide. */
const DOCK = `:root.dock, :root.dock body { background: #141312; overflow: auto; }
:root.dock.clean, :root.dock.clean body { background: #000; }
.dock #stage { position: static; width: auto; height: auto; transform: none; }
.dock body { font-size: calc(16px * var(--scale, 1)); text-shadow: none; padding: 10px; }
.dock section { background: var(--plate-2); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; }
.dock h2 { margin: 0 0 6px; font-size: .8em; color: var(--accent); text-transform: uppercase; letter-spacing: .1em; display: flex; justify-content: space-between; gap: 8px; }
.dock .chip { font-size: .7em; padding: 0 8px; border-width: 1px; }
.dock .p { display: flex; align-items: center; gap: 8px; font-size: 1.15em; padding: 3px 0; }
.dock .p .cut { flex: 1; }
.dock .cut { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.dock .vs { color: var(--muted); font-weight: 400; margin: 0 6px; }
.dock .p .s { flex: none; min-width: 1.8em; text-align: center; padding: 1px 6px; background: rgba(0, 0, 0, .35); border-radius: 4px; }
.dock .p.won .s { background: var(--accent); color: var(--accent-ink); }
.dock .sub { color: var(--muted); font-weight: 400; font-size: .85em; }
.dock ol { margin: 0; padding: 0; list-style: none; }
.dock li { padding: 6px 0; border-top: 1px solid var(--line); }
.dock li:first-child { border-top: 0; }
.dock .state { font-size: max(14px, .9em); color: var(--muted); font-weight: 400; }
.dock .state.stale { color: #ffd166; }`;

/**
 * Auto mode (overlay-phase.ts): the page fades its plate in and out as the
 * phase changes; the player cards before a set (on Up next), the games so far
 * between games and the result card when the set ends (on the scoreboard).
 */
const PHASES = `#stage { transition: opacity .35s ease-out; }
#stage.off { opacity: 0; transition-duration: .25s; }
.vs-head { left: 300px; top: 150px; width: 1320px; padding: 10px; text-align: center; }
.panel.vs { left: 300px; top: 230px; width: 1320px; height: 300px; display: grid; grid-template-columns: 1fr 140px 1fr; overflow: hidden; }
.panel.vs .vcard { padding: 40px 38px; display: flex; flex-direction: column; justify-content: center; gap: 12px; min-width: 0; }
.panel.vs .vcard.p2 { align-items: flex-end; text-align: right; }
.panel.vs .seed { color: var(--accent); font-size: 26px; letter-spacing: .1em; }
.panel.vs .big { font-size: 58px; line-height: 1.1; max-width: 100%; }
.panel.vs .mid { display: grid; place-items: center; background: var(--plate-2); border-left: 2px solid var(--line); border-right: 2px solid var(--line); }
.panel.vs .mid b { font-size: 64px; color: var(--accent); }
.games { left: 50%; top: 700px; width: 800px; margin-left: -400px; padding: 18px 26px; display: flex; flex-direction: column; gap: 10px; transform-origin: 50% 0; }
.games .row { display: grid; grid-template-columns: 110px 1fr 60px 1fr; align-items: center; gap: 10px; font-size: 26px; }
.games .g { color: var(--muted); font-size: max(14px, calc(20px / var(--scale, 1))); letter-spacing: .1em; text-transform: uppercase; }
.games .r { text-align: right; }
.games .w { color: var(--accent); }
.result { left: 50%; top: 280px; width: 1000px; margin-left: -500px; padding: 34px 40px; display: flex; flex-direction: column; align-items: center; gap: 16px; text-align: center; }
.result .win { font-size: 64px; max-width: 100%; }
.result .score { font-size: 96px; line-height: 1; color: var(--accent); }
.result .chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.result .chips span { padding: 4px 14px; border: 2px solid var(--line); border-radius: 8px; font-size: 22px; }
.result .chips span.w { border-color: var(--accent); color: var(--accent); }`;

export const OVERLAY_STYLE = [THEMES, BASE, SCOREBOARD, QUEUE, BRACKET, STANDINGS, PODIUM, TICKER, DOCK, PHASES].join("\n");
