// The look every page shares: the bridge's web desk (server/ember/bridge/desk/desk.css),
// so colours follow src/ui/Theme.cxx. Dark only, as the desk and the game are.
// Inter and the emblem are the desk's own files, served by the site (/assets, server.ts).
import { escape } from "./page.ts";

/** The bracket drawn on a tournament's page, and its after-report. */
const BRACKET = `.rounds { display: flex; overflow-x: auto; padding: 4px 0 10px; scrollbar-color: var(--border) transparent; }
.round { flex: 0 0 236px; display: flex; flex-direction: column; gap: 10px; padding: 0; background: none; border: 0; border-radius: 0; }
.round h2 { margin: 0; padding: 0 16px; font-size: 11.5px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--faint); }
.slots { flex: 1; display: flex; flex-direction: column; }
.slot { flex: 1 0 96px; display: flex; align-items: center; padding: 8px 16px; position: relative; }
.slot::before, .slot::after { content: ""; position: absolute; border: 0 solid var(--border); }
.round:not(:first-child) .slot::before { left: 0; top: 50%; width: 16px; border-top-width: 2px; }
.round:not(:last-child) .slot::after { right: 0; width: 16px; height: 50%; border-right-width: 2px; }
.round:not(:last-child) .slot:nth-child(odd)::after { top: 50%; border-top-width: 2px; border-top-right-radius: 6px; }
.round:not(:last-child) .slot:nth-child(even)::after { bottom: 50%; border-bottom-width: 2px; border-bottom-right-radius: 6px; }
.round:not(:last-child) .slot:only-child::after, .round.straight:not(:last-child) .slot:nth-child(n)::after { top: 50%; bottom: auto; height: 0; border-right-width: 0; border-bottom-width: 0; border-top-width: 2px; border-radius: 0; }
.slot.bye::before, .slot.bye::after { display: none; }
.rounds table { background: var(--panel); border: 1px solid var(--border); border-radius: 8px; border-collapse: separate; border-spacing: 0; overflow: hidden; box-shadow: 0 2px 10px rgba(0, 0, 0, .25); }
.rounds td { padding: 8px 12px; font-size: 14px; border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.rounds table.live { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember), 0 0 18px var(--ember-glow); }
.rounds table.pending td { color: var(--faint); }
.rounds td + td { width: 2.6em; max-width: none; text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; background: rgba(0, 0, 0, .22); color: var(--muted); }
.rounds tr:last-child td { border-bottom: 0; }
.rounds tr.won td:first-child { color: var(--ivory); font-weight: 600; box-shadow: inset 3px 0 0 var(--ember); }
.rounds tr.won td + td { color: #1b120b; background: var(--ember); }
.rounds tr.lost td:first-child { color: var(--faint); }
.champion p { width: 100%; padding: 14px 16px; border: 1px solid var(--ember); border-radius: 8px; background: linear-gradient(135deg, rgba(255, 135, 56, .22), rgba(255, 135, 56, .06)); color: var(--ember-light); font-size: 17px; font-weight: 600; box-shadow: 0 0 24px var(--ember-glow); }
.won td { color: var(--ember-light); font-weight: 600; }`;

/** The desk's dashboard language, for every page: cards with a titlebar, numbered groups, stat tiles, progress bars, labels above fields and 44 px touch targets. */
const PARTS = `.button, button, input, select { min-height: 44px; }
td button, li button { min-height: 36px; }
@media (pointer: coarse) { td button, li button, .chips button { min-height: 44px; } }
input[type=checkbox], input[type=radio] { min-height: 0; }
label.stack { flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 6px; color: var(--muted); font-size: 13px; }
label.stack > input, label.stack > select, label.stack > textarea { font-size: 15px; }
label.check { min-height: 44px; color: var(--ivory); font-size: 14px; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.panel > h2, .panel .bar > h2, .card-head h2 { margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px; }
.card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.card-head h2 { flex: 1 1 auto; } .card-head .faint { font-size: 13px; }
.boxed { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; }
.boxed > ul > li, .boxed > ol > li { background: var(--deep); }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 14px; }
.tile { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px 18px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.tile b { font-size: 26px; line-height: 1.2; font-weight: 600; font-variant-numeric: tabular-nums; } .tile b small { font-size: 15px; color: var(--faint); font-weight: 400; }
.tile > span { color: var(--muted); font-size: 13px; } .tile.hot { border-color: var(--ember); } .tile.hot b { color: var(--ember-light); }
.tile .track { display: block; height: 6px; margin-top: 6px; background: var(--line); border-radius: 3px; overflow: hidden; } .tile .track i { display: block; height: 100%; background: var(--ember); border-radius: 3px; }
.step { width: 22px; height: 22px; flex: none; border-radius: 50%; background: var(--button); color: var(--ember-light); font-size: 12px; display: inline-grid; place-items: center; }
.event-dash form.inline.panel { flex-direction: row; flex-wrap: wrap; align-items: flex-end; } .event-dash .panel h2.full { flex: 1 0 100%; }
.event-dash ul { gap: 8px; } .event-dash .panel li, .panel > ul:not(.plain) > li { background: var(--deep); }
.event-dash .entrants li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; padding: 10px 12px; }
.event-dash .needs li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.event-dash .create .side { position: static; }
.event-dash .cols > .wide { display: flex; flex-direction: column; gap: 16px; } #attention:empty { display: none; }
.event-dash [role=tabpanel] table { border: 0; }
.create .part > label:not(.check):not(.stack) { flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 6px; font-size: 13px; }
.create .part > label > .note { font-size: 12px; color: var(--faint); }
.create .part fieldset.choice { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.create .part fieldset.choice > legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.create .part fieldset.choice label { min-height: 44px; padding: 9px 12px; font-size: 14px; flex-wrap: nowrap; }
.create .part fieldset.choice label:has(input:checked) { background: var(--ember-glow); }
.create .part:has(input[name=format][value=single]:checked) label:has([name^=group_]), .create .part:has(input[name=format][value=double]:checked) label:has([name^=group_]),
.create .part:has(input[name=format][value=swiss]:checked) label:has([name=group_pools]), .create .part:has(input[name=format][value=round_robin]:checked) label:has([name=group_rounds]) { display: none; }
.summary { list-style: disc; }
.group:not(:has(> .cards)):not(#team-box), .rules { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 20px; }
.group:not(:has(> .cards)):not(#team-box) > header, .rules h2 { padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.group > header h2 { font-size: 16px; } .group:has(> .cards) > header h2 { font-size: 18px; }
.group:not(:has(> .cards)):not(#team-box) li { background: var(--deep); }
.group:not(:has(> .cards)) .bracket-wrap { background: none; border: 0; border-radius: 0; padding: 4px 0 0; margin: 0 -8px; }
.group:not(:has(> .cards)) .bracket-wrap + .bracket-wrap { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 6px; }
.group:not(:has(> .cards)) > .table { background: none; border: 0; border-radius: 0; }
.group:not(:has(> .cards)) > p.empty { background: var(--deep); }
.rules h2 { margin: 0 0 12px; } .group .rounds table { background: var(--deep); }
.join { border-color: var(--button-border); }
.facts { gap: 0; background: var(--panel); } .facts div { box-shadow: 1px 1px 0 var(--line); }
@media (max-width: 720px) { .group:not(:has(> .cards)):not(#team-box), .rules, .panel { padding: 14px; } }
.columns { display: flex; gap: 20px; flex-wrap: wrap; align-items: flex-start; } .columns > .main { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
.columns > .aside { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.aside .facts { grid-template-columns: 1fr; border: 0; background: none; } .aside .facts div { padding: 10px 0; background: none; box-shadow: none; border-bottom: 1px solid var(--line); } .aside .facts div:last-child { border-bottom: 0; }
tr.in td:first-child { box-shadow: inset 3px 0 0 var(--ember); color: var(--ember-light); } tr.cut td { border-top: 2px dashed var(--button-border); }
td .path { min-width: 220px; }
.event-dash #enter-team { align-items: center; }
h3.numbered { display: flex; align-items: center; gap: 8px; font-size: 15px; }
#section form > h2, #section section > h2 { font-size: 15px; }
@media (max-width: 420px) { .top .bar { gap: 6px; } .top nav a { padding: 6px; } .me .avatar { display: none; } }`;

const STYLE = `@font-face { font-family: "Inter"; font-weight: 400; font-display: swap; src: url("/assets/inter-latin-400.woff2") format("woff2"); }
@font-face { font-family: "Inter"; font-weight: 600; font-display: swap; src: url("/assets/inter-latin-600.woff2") format("woff2"); }
:root { --ink: #141312; --deep: #0f0e0d; --panel: #1e1b19; --panel-2: #262220; --line: #2e2924; --border: #443a31; --ivory: #f3ebdd; --muted: #b5a99b; --faint: #8a7f73;
  --ember: #ff8738; --ember-light: #ffb16f; --ember-glow: rgba(255, 135, 56, .14); --button: #382d24; --button-border: #76502f; --button-hover: #59402b;
  --success: #a4cea0; --pending: #f1c477; --error: #ffaaa0; --radius: 10px; --width: 1180px; color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; background: var(--ink); }
body { color: var(--ivory); font: 15px/1.55 "Inter", system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; display: flex; flex-direction: column; min-height: 100vh;
  background: radial-gradient(1200px 420px at 50% -160px, rgba(255, 135, 56, .10), transparent 70%), var(--ink); }
a { color: var(--ember); text-decoration: none; } a:hover { color: var(--ember-light); }
main a:not(.button):not(.card):not(.tcard):hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--ember-light); outline-offset: 2px; border-radius: 4px; }
.top { position: sticky; top: 0; z-index: 5; background: rgba(20, 19, 18, .82); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.top .bar { max-width: var(--width); margin: 0 auto; display: flex; align-items: center; gap: 14px; padding: 10px 24px; }
.top .home { color: inherit; display: flex; align-items: center; gap: 10px; line-height: 1.1; }
.top .home img { width: 34px; height: 34px; }
.brand { font-size: 17px; font-weight: 600; letter-spacing: .14em; }
.sub { display: block; margin-top: 3px; color: var(--ember); font-size: 10.5px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; }
.top nav { display: flex; gap: 2px; margin-left: 18px; flex: 1; }
.top nav a { color: var(--muted); padding: 7px 12px; border-radius: 8px; font-weight: 600; font-size: 14px; }
.top nav a:hover { color: var(--ivory); background: var(--panel); }
.top nav a[aria-current] { color: var(--ivory); background: var(--panel-2); box-shadow: inset 0 -2px 0 var(--ember); }
main { width: 100%; max-width: var(--width); margin: 0 auto; padding: 32px 24px 56px; display: flex; flex-direction: column; gap: 22px; flex: 1; }
footer.foot { border-top: 1px solid var(--line); color: var(--faint); font-size: 13px; }
footer.foot div { max-width: var(--width); margin: 0 auto; padding: 18px 24px; display: flex; flex-wrap: wrap; gap: 8px 20px; justify-content: space-between; }
footer.foot a { color: var(--muted); } footer.foot a:hover { color: var(--ivory); }
h1 { margin: 0; font-size: 30px; line-height: 1.2; font-weight: 600; letter-spacing: -.01em; }
h2, h3 { margin: 6px 0 0; font-size: 18px; font-weight: 600; color: var(--ivory); letter-spacing: 0; }
h2 .count { color: var(--faint); font-weight: 400; margin-left: 6px; }
.eyebrow { color: var(--ember); font-size: 11.5px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; }
p { margin: 0; } .note, i { color: var(--muted); font-style: normal; } .faint { color: var(--faint); } .error { color: var(--error); } .error:empty, #said:empty { display: none; }
ul, ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
li { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 16px; }
form, section { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
form h3 { margin: 0; } label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); }
input, select, textarea { font: inherit; color: var(--ivory); background: var(--deep); border: 1px solid var(--border); border-radius: 8px; padding: 9px 12px; min-width: 0; transition: border-color .15s, box-shadow .15s; }
input:focus, select:focus, textarea:focus { outline: none; border-color: var(--ember); box-shadow: 0 0 0 3px var(--ember-glow); }
input[type=checkbox], input[type=radio] { width: 18px; height: 18px; accent-color: var(--ember); }
textarea { width: 100%; resize: vertical; }
.button, button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 9px 16px; border: 1px solid var(--button-border); border-radius: 8px; background: var(--button); color: var(--ivory);
  font: inherit; font-size: 14px; font-weight: 600; line-height: 1.3; cursor: pointer; transition: background .15s, border-color .15s, transform .05s; white-space: nowrap; }
.button:hover, button:hover { background: var(--button-hover); color: var(--ivory); }
.button:active, button:active { transform: translateY(1px); }
button:disabled { opacity: .5; cursor: default; }
.button.primary, button.primary { background: var(--ember); border-color: var(--ember); color: #1b120b; }
.button.primary:hover, button.primary:hover { background: var(--ember-light); border-color: var(--ember-light); color: #1b120b; }
.ghost, .button.ghost { background: none; border-color: var(--border); color: var(--muted); }
.ghost:hover, .button.ghost:hover { background: var(--panel-2); color: var(--ivory); }
.danger { border-color: #7a3a33; color: var(--error); background: none; } .danger:hover { background: #3a201c; color: var(--error); }
.big { font-size: 16px; padding: 13px 24px; border-radius: 10px; }
form > button, form p > button { align-self: flex-start; }
.wide, .sets { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; } td, th { padding: 10px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { color: var(--faint); font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
tbody tr:hover td { background: rgba(255, 255, 255, .015); }
.table { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); overflow-x: auto; }
.table tr:last-child td { border-bottom: 0; }
td button, li button { padding: 5px 11px; font-size: 13px; }
#desk, .hero { max-width: 1100px; width: 100%; margin: 0 auto; } #desk { display: flex; flex-direction: column; gap: 16px; }
.hero { padding: 32px; gap: 14px; align-items: flex-start; }
.hero p { color: var(--muted); max-width: 62ch; }
[role=tabpanel] { display: flex; flex-direction: column; gap: 14px; }
[role=tabpanel] table { display: block; overflow-x: auto; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); }
.me { display: flex; align-items: center; gap: 10px; }
.me form { all: unset; } .me .name { font-weight: 600; font-size: 14px; }
.avatar { width: 32px; height: 32px; flex: none; border-radius: 50%; display: grid; place-items: center; background: linear-gradient(135deg, var(--ember-light), var(--ember)); color: #1b120b; font-weight: 600; font-size: 14px; }
.avatar.small { width: 26px; height: 26px; font-size: 12px; background: var(--panel-2); color: var(--muted); border: 1px solid var(--border); }
form.inline { flex-direction: row; flex-wrap: wrap; align-items: flex-end; }
fieldset.choice { border: 0; padding: 0; margin: 0; display: flex; gap: 8px; flex-wrap: wrap; }
fieldset.choice legend { color: var(--muted); margin-bottom: 6px; }
fieldset.choice label { border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; color: var(--ivory); cursor: pointer; }
fieldset.choice label:has(input:checked) { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember); }
.titlebar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .titlebar h1, .titlebar > div { flex: 1 1 auto; }
.tag { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; letter-spacing: .02em; border: 1px solid var(--border); color: var(--muted); background: rgba(0, 0, 0, .15); white-space: nowrap; }
.tag.live, .tag.sign_ups, .tag.check_in { color: var(--success); border-color: #4f6b4c; }
.tag.live::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #e8594a; box-shadow: 0 0 0 0 rgba(232, 89, 74, .6); animation: pulse 1.8s infinite; }
.tag.live { color: #ffb4a8; border-color: #7a3a33; }
@keyframes pulse { 70% { box-shadow: 0 0 0 7px rgba(232, 89, 74, 0); } 100% { box-shadow: 0 0 0 0 rgba(232, 89, 74, 0); } }
@media (prefers-reduced-motion: reduce) { .tag.live::before { animation: none; } * { transition: none !important; } }
.tag.planned, .tag.draft { color: var(--pending); border-color: #6e5a35; }
.tag.cancelled, .tag.bad { color: var(--error); border-color: #7a3a33; }
.tag.official, .tag.admin { color: var(--ember-light); border-color: var(--button-border); }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); overflow-x: auto; }
.tabs button { background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 12px 16px; color: var(--muted); }
.tabs button:hover { background: none; color: var(--ivory); }
.tabs button[aria-selected=true] { color: var(--ivory); border-bottom-color: var(--ember); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
.card { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 10px; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px 18px; color: var(--ivory); transition: border-color .15s, transform .15s, background .15s; }
.card:hover, .card:focus-visible { border-color: var(--button-border); background: var(--panel-2); color: var(--ivory); transform: translateY(-1px); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.stats div { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px 18px; color: var(--muted); font-size: 13px; }
.stats b { display: block; font-size: 26px; line-height: 1.2; font-weight: 600; color: var(--ivory); font-variant-numeric: tabular-nums; margin-bottom: 2px; }
.stats div.hot { border-color: var(--ember); } .stats div.hot b { color: var(--ember-light); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .row > .grow { flex: 1 1 320px; }
.banner { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--button-border); border-radius: var(--radius); background: linear-gradient(90deg, var(--ember-glow), transparent 60%), var(--panel); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; } .chips button { border-radius: 999px; background: none; border-color: var(--border); color: var(--muted); font-size: 13px; padding: 6px 12px; }
.chips button[aria-pressed=true] { border-color: var(--ember); background: var(--button); color: var(--ivory); }
.code { font-size: 18px; letter-spacing: .06em; color: var(--success); word-break: break-all; }
dialog { background: var(--panel); color: var(--ivory); border: 1px solid var(--border); border-radius: 14px; padding: 22px; max-width: 480px; width: calc(100% - 32px); box-shadow: 0 24px 60px rgba(0, 0, 0, .55); }
dialog::backdrop { background: rgba(0, 0, 0, .6); backdrop-filter: blur(2px); } dialog form { padding: 0; border: 0; background: none; }
.crumbs { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--faint); } .crumbs a { color: var(--muted); }
.empty { border: 1px dashed var(--border); border-radius: var(--radius); padding: 28px; text-align: center; color: var(--muted); background: rgba(0, 0, 0, .12); }
.empty b { display: block; color: var(--ivory); font-size: 16px; margin-bottom: 4px; }
${BRACKET}
${PARTS}
@media (max-width: 720px) {
  .top .bar { gap: 8px; padding: 10px 14px; } .top nav { margin-left: 0; } .top nav a { padding: 6px 8px; }
  .sub, .brand, .me .name, .wide-only { display: none; } .top .button, .me .ghost { padding: 6px 10px; }
  main { padding: 22px 14px 40px; } h1 { font-size: 24px; }
}`;

/** Who is signed in, for the top bar: `here` is the page's path, to come back to after signing in. */
export interface Nav {
  name: string | null;
  signIn: boolean;
  here: string;
  /** An admin: the bar links the admin desk too. */
  admin?: boolean;
}

/** The page's head and top bar, up to the opening of its main column. */
/** One subtitle on every page, so the menu never moves; the menu shows where the reader is. */
export const head = (title: string, extra = "", nav?: Nav) => {
  const link = (path: string, label: string) => `<a href="${path}"${nav?.here === path ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="theme-color" content="#141312"><link rel="icon" href="/assets/ember-emblem.png">
<link rel="preload" href="/assets/inter-latin-400.woff2" as="font" type="font/woff2" crossorigin>${extra}
<style>${STYLE}</style></head><body>
<header class="top"><div class="bar"><a class="home" href="/"><img src="/assets/ember-emblem.png" alt="" width="34" height="34"><span><span class="brand">EMBER</span><span class="sub">Tournaments</span></span></a>
<nav>${link("/", "Brackets")}${link("/desk", "Desk")}${nav?.admin ? link("/admin", "Admin") : ""}</nav>
${me(nav)}</div></header>
<main>`;
};

function me(nav: Nav | undefined): string {
  if (!nav?.signIn) return "";
  if (!nav.name) return `<a class="button primary" href="/signin?back=${encodeURIComponent(nav.here)}" style="gap: 0">Sign in<span class="wide-only">&nbsp;with Discord</span></a>`;
  return `<div class="me"><span class="avatar" aria-hidden="true">${escape([...nav.name][0]!.toUpperCase())}</span><span class="name">${escape(nav.name)}</span><form method="post" action="/signout"><button class="ghost">Sign out</button></form></div>`;
}

/** Times written as UTC on the server, shown in the reader's own zone and language once the page runs. */
const LOCAL_TIMES = `<script>for (const t of document.querySelectorAll("time[data-local]")) { const d = new Date(t.dateTime); if (!isNaN(d)) t.textContent = d.toLocaleString(undefined, t.dataset.local === "date" ? { dateStyle: "medium" } : t.dataset.local === "clock" ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }</script>`;

export const foot = `</main>
<footer class="foot"><div><span>Ember Netplay tournaments for Ultra Street Fighter IV</span><span><a href="/">Brackets</a> · <a href="/desk">Run a tournament</a></span></div></footer>
${LOCAL_TIMES}</body></html>
`;
