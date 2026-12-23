// The look every page shares: the bridge's web desk (server/ember/bridge/desk/desk.css),
// so colours follow src/ui/Theme.cxx. Dark only, as the desk and the game are.
// Inter and the emblem are the desk's own files, served by the site (/assets, server.ts).
import { emberWebsite } from "./ember-link.ts";
import { escape } from "./page.ts";

/** The bracket drawn on a tournament's page, and its after-report. */
const BRACKET = `.rounds { display: flex; overflow-x: auto; padding: 4px 0 10px; scrollbar-color: var(--border) transparent; }
.round { flex: 0 0 236px; display: flex; flex-direction: column; gap: 10px; padding: 0; background: none; border: 0; border-radius: 0; }
.round h2 { margin: 0; padding: 0 16px; font-size: .8125rem; font-weight: 600; color: var(--muted); white-space: nowrap; }
.slots { flex: 1; display: flex; flex-direction: column; }
.slot { flex: 1 0 96px; display: flex; align-items: center; padding: 8px 16px; position: relative; }
.slot::before, .slot::after { content: ""; position: absolute; border: 0 solid var(--border); }
.round:not(:first-child) .slot::before { left: 0; top: 50%; width: 16px; border-top-width: 2px; }
.round:not(:last-child) .slot::after { right: 0; width: 16px; height: 50%; border-right-width: 2px; }
.round:not(:last-child) .slot:nth-child(odd)::after { top: 50%; border-top-width: 2px; border-top-right-radius: 4px; }
.round:not(:last-child) .slot:nth-child(even)::after { bottom: 50%; border-bottom-width: 2px; border-bottom-right-radius: 4px; }
.round:not(:last-child) .slot:only-child::after, .round.straight:not(:last-child) .slot:nth-child(n)::after { top: 50%; bottom: auto; height: 0; border-right-width: 0; border-bottom-width: 0; border-top-width: 2px; border-radius: 0; }
.slot.bye::before, .slot.bye::after { display: none; }
.rounds table { background: var(--panel); border: 1px solid var(--border); border-radius: 4px; border-collapse: separate; border-spacing: 0; overflow: hidden; box-shadow: 0 2px 10px rgba(0, 0, 0, .25); }
.rounds td { padding: 8px 12px; font-size: 14px; border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.rounds table.live { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember), 0 0 18px var(--ember-glow); }
.rounds table.pending td { color: var(--faint); }
.rounds td + td { width: 2.6em; max-width: none; text-align: center; font-weight: 600; font-variant-numeric: tabular-nums; background: rgba(0, 0, 0, .22); color: var(--muted); }
.rounds tr:last-child td { border-bottom: 0; }
.rounds tr.won td:first-child { color: var(--ivory); font-weight: 600; box-shadow: inset 3px 0 0 var(--ember); }
.rounds tr.won td + td { color: var(--ink); background: var(--ember); }
.rounds tr.lost td:first-child { color: var(--faint); }
.champion p { width: 100%; padding: 14px 16px; border: 1px solid var(--ember); border-radius: 4px; background: linear-gradient(135deg, rgba(255, 135, 56, .22), rgba(255, 135, 56, .06)); color: var(--ember-light); font-size: 17px; font-weight: 600; box-shadow: 0 0 24px var(--ember-glow); }
.won td { color: var(--ember-light); font-weight: 600; }`;

/** The desk's dashboard language, for every page: cards with a titlebar, numbered groups, stat tiles, progress bars, labels above fields and 44 px touch targets. */
const PARTS = `.button, button, input, select { min-height: 44px; }
/* A row's own buttons and links: small beside a mouse, full height under a finger. */
:is(td, li, .line, .wk) :is(button, .button) { min-height: 36px; padding: 5px 11px; font-size: 13px; }
@media (pointer: coarse), (max-width: 640px) { :is(td, li, .line, .wk) :is(button, .button), .chips button { min-height: 44px; } }
input[type=checkbox], input[type=radio] { min-height: 0; } label:has(> input[type=checkbox]) { flex-wrap: nowrap; } input[type=checkbox], input[type=radio] { flex: none; }
label.stack { flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 6px; color: var(--muted); font-size: 13px; }
label.stack > input, label.stack > select, label.stack > textarea { font-size: 15px; }
label.check { min-height: 44px; color: var(--ivory); font-size: 14px; }
.panel { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.panel > h2, .panel .bar > h2, .card-head h2 { margin: 0; font-size: 15px; display: flex; align-items: center; gap: 8px; }
.card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.card-head h2 { flex: 1 1 auto; } .card-head .faint { font-size: 13px; }
.boxed { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px 20px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 14px; }
.tile { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px 18px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.tile b { font-size: 26px; line-height: 1.2; font-weight: 600; font-variant-numeric: tabular-nums; } .tile b small { font-size: 15px; color: var(--faint); font-weight: 400; }
.tile > span { color: var(--muted); font-size: 13px; } .tile.hot { border-color: var(--ember); } .tile.hot b { color: var(--ember-light); }
.tile .track { display: block; height: 6px; margin-top: 6px; background: var(--line); border-radius: 3px; overflow: hidden; } .tile .track i { display: block; height: 100%; background: var(--ember); border-radius: 3px; }
.step { width: 22px; height: 22px; flex: none; border-radius: 50%; background: var(--button); color: var(--ember-light); font-size: 12px; display: inline-grid; place-items: center; }
.event-dash form.inline.panel { flex-direction: row; flex-wrap: wrap; align-items: flex-end; } .event-dash .panel h2.full { flex: 1 0 100%; }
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
.group:not(:has(> .cards, > .players)):not(#team-box), .rules { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px 20px; }
.group:not(:has(> .cards, > .players)):not(#team-box) > header, .rules h2 { padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.group > header h2 { font-size: 16px; } .group:has(> .cards, > .players) > header h2 { font-size: 18px; }
.group:not(:has(> .cards, > .players)) .bracket-wrap { background: none; border: 0; border-radius: 0; padding: 4px 0 0; margin: 0 -8px; }
.group:not(:has(> .cards, > .players)) .bracket-wrap + .bracket-wrap { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 6px; }
.group:not(:has(> .cards, > .players)) > .table { background: none; border: 0; border-radius: 0; }
.rules h2 { margin: 0 0 12px; } .group .rounds table { background: var(--deep); }
.join { border-color: var(--button-border); }
.facts { gap: 0; background: var(--panel); } .facts div { box-shadow: 1px 1px 0 var(--line); }
@media (max-width: 720px) { .group:not(:has(> .cards, > .players)):not(#team-box), .rules, .panel { padding: 14px; } }
.columns { display: flex; gap: 20px; flex-wrap: wrap; align-items: flex-start; } .columns > .main { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
.columns > .aside { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.aside .facts { grid-template-columns: 1fr; border: 0; background: none; } .aside .facts div { flex-basis: 100%; padding: 10px 0; background: none; box-shadow: none; border-bottom: 1px solid var(--line); } .aside .facts div:last-child { border-bottom: 0; }
tr.in td:first-child { box-shadow: inset 3px 0 0 var(--ember); color: var(--ember-light); } tr.cut td { border-top: 2px dashed var(--button-border); }
td .path { min-width: 220px; }
.event-dash #enter-team { align-items: center; }
.back { align-self: flex-start; }
/* The way on a card shows: the whole card is the link, this only looks like its button. "now" marks what waits for the reader. */
:is(.card, .tcard) .go { display: inline-flex; align-items: center; align-self: flex-end; min-height: 36px; padding: 5px 14px; border: 1px solid var(--border); border-radius: 4px; color: var(--ivory); font-size: .875rem; font-weight: 600; white-space: nowrap; }
:is(.card, .tcard) .go.now { background: var(--button); border-color: var(--button-border); } :is(.card, .tcard):hover .go { border-color: var(--ember); }
/* A row's lesser actions, opened in place under its main one. */
.more { display: inline-block; } .more[open] { display: block; flex: 1 0 100%; } .more > .actions { padding-top: 8px; }
.more > summary::after { content: "▾"; color: var(--muted); } .more[open] > summary::after { content: "▴"; }
/* What went wrong or was done, in view wherever the page is scrolled. */
.toast { position: fixed; z-index: 20; left: 50%; bottom: 16px; transform: translateX(-50%); width: max-content; max-width: min(calc(100% - 32px), 34rem); padding: 12px 18px; border: 1px solid var(--button-border); border-radius: var(--radius); background: var(--panel-2); box-shadow: 0 10px 30px rgba(0, 0, 0, .5); font-weight: 600; }
.toast.error { border-color: #7a3a33; }
.event-dash [role=tabpanel] table.stack { display: table; } table.stack td:last-child { white-space: normal; } table.stack td:last-child > :is(button, .button) { margin: 2px 0; }
@media (max-width: 640px) {
  .event-dash [role=tabpanel] table.stack, table.stack tbody { display: block; min-width: 0; } table.stack thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  table.stack tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 12px 14px; border-bottom: 1px solid var(--line); } table.stack tr:last-child { border-bottom: 0; }
  table.stack td { padding: 0; border: 0; } table.stack td:empty { display: none; }
  table.stack td:first-child { grid-column: 1 / -1; color: var(--muted); font-size: .875rem; } table.stack td:nth-child(2) { font-weight: 600; } table.stack td:nth-child(3) { font-weight: 600; font-variant-numeric: tabular-nums; align-self: center; }
  table.stack td:nth-child(n+4) { grid-column: 1 / -1; } table.stack td:last-child { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; } table.stack td:last-child > div { flex: 1 0 100%; } table.stack td:last-child > div:empty { display: none; }
}
h3.numbered { display: flex; align-items: center; gap: 8px; font-size: 15px; }
#section form > h2, #section section > h2 { font-size: 15px; }
`;

/** The website's shell (server/ember-short/deploy/site/assets/site.css): the header with the site's places, the page's measure, the type and the footer. */
const SHELL = `@font-face { font-family: "Inter"; font-weight: 400; font-display: swap; src: url("/assets/inter-latin-400.woff2") format("woff2"); }
@font-face { font-family: "Inter"; font-weight: 600; font-display: swap; src: url("/assets/inter-latin-600.woff2") format("woff2"); }
:root { --ink: #141312; --deep: #100f0e; --panel: #211e1b; --panel-2: #2a2622; --line: #2f2924; --border: #443a31; --ivory: #f3ebdd; --muted: #b5a99b; --faint: #9e9386; --strong: #fff; --chip: #38332e;
  --ember: #ff8738; --ember-light: #ffb16f; --ember-glow: rgba(255, 135, 56, .14); --button: #382d24; --button-border: #76502f; --button-hover: #59402b;
  --success: #a4cea0; --pending: #f1c477; --error: #ffaaa0; --radius: 6px; --max: 76rem; --gutter: clamp(16px, 4vw, 40px); --width: calc(var(--max) + 2 * var(--gutter)); --header: 60px; color-scheme: dark; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html { margin: 0; background: var(--ink); scroll-padding-top: calc(var(--header) + 16px); -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; color: var(--ivory); font: 1rem/1.6 "Inter", system-ui, -apple-system, "Segoe UI", sans-serif; display: flex; flex-direction: column; min-height: 100vh;
  background: radial-gradient(1200px 420px at 50% -160px, rgba(255, 135, 56, .08), transparent 70%), var(--ink); }
a { color: var(--ember); text-decoration-thickness: 1px; text-underline-offset: 3px; } a:hover { color: var(--ember-light); }
a:is(.button, .card, .tcard, .brand), .site-nav a, .crumbs a, .site-footer .columns a, .tabs a { text-decoration: none; }
:is(a, button, input, select, textarea, summary, [tabindex]):focus-visible { outline: 2px solid var(--ivory); outline-offset: 3px; }
.skip { position: absolute; left: -9999px; z-index: 20; padding: 10px 16px; color: var(--ink); background: var(--ember); font-weight: 600; } .skip:focus { left: 8px; top: 8px; }
.site-header { position: sticky; top: 0; z-index: 10; background: rgba(20, 19, 18, .94); border-bottom: 1px solid var(--line); }
.site-bar { display: flex; align-items: center; gap: 8px 28px; max-width: var(--width); min-height: var(--header); margin: 0 auto; padding: 0 var(--gutter); }
.brand, .brand:hover { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; color: var(--ivory); }
.brand img { display: block; width: 36px; height: 36px; }
.brand-text { display: flex; flex-direction: column; line-height: 1.1; }
.brand-name { font-weight: 600; font-size: 1.3rem; letter-spacing: .05em; }
.brand-sub { margin-top: 2px; color: var(--ember); font-size: .7rem; font-weight: 600; letter-spacing: .04em; white-space: nowrap; }
.site-nav { display: flex; flex: 1 1 auto; gap: 2px; min-width: 0; }
.site-nav a { display: inline-flex; align-items: center; height: var(--header); padding: 0 12px; color: var(--muted); font-size: .95rem; font-weight: 600; white-space: nowrap; }
.site-nav a:hover { color: var(--ivory); }
.site-nav a[aria-current] { color: var(--ivory); box-shadow: inset 0 -3px 0 var(--ember); }
.site-nav a:focus-visible { outline-offset: -4px; }
.site-nav .out { margin-left: auto; font-weight: 400; }
main { width: 100%; max-width: var(--width); margin: 0 auto; padding: 32px var(--gutter) 48px; display: flex; flex-direction: column; gap: 22px; flex: 1; }
.site-footer { width: 100%; max-width: var(--width); margin: 0 auto; padding: 28px var(--gutter) 32px; border-top: 1px solid var(--line); color: var(--faint); font-size: .85rem; }
.site-footer p { max-width: 60rem; margin: 0 0 6px; }
.site-footer a { color: var(--muted); } .site-footer a:hover { color: var(--ivory); }
.site-footer .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: 20px 32px; margin-bottom: 24px; }
.site-footer .columns div { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.site-footer h2 { margin: 0 0 2px; color: var(--ivory); font-size: .9rem; } .site-footer .columns a { font-size: .9rem; }
h1, h2, h3 { text-wrap: balance; overflow-wrap: break-word; }
h1 { margin: 0; font-size: 2.125rem; line-height: 1.15; font-weight: 600; letter-spacing: -.015em; }
h1::after { content: ""; display: block; width: 72px; height: 3px; margin-top: 14px; background: var(--ember); }
h2, h3 { margin: 6px 0 0; font-size: 1.125rem; line-height: 1.25; font-weight: 600; color: var(--ivory); letter-spacing: 0; }
strong, b { font-weight: 600; }
@media (max-width: 860px) {
  :root { --header: 0px; } .site-header { position: static; }
  .site-bar { flex-wrap: wrap; justify-content: space-between; gap: 0 16px; padding-top: 8px; }
  .site-nav { order: 3; flex: 1 0 100%; margin: 0 -9px; overflow-x: auto; scrollbar-width: none; } .site-nav::-webkit-scrollbar { display: none; }
  .site-nav a { height: 44px; padding: 0 9px; font-size: .9rem; }
  .site-header .me .name { max-width: 8rem; } .wide-only { display: none; }
  main { padding-top: 24px; } h1 { font-size: 1.75rem; }
}
@media (max-width: 420px) { .site-header .avatar { display: none; } }`;

/** After the 44 px rule of PARTS: the header's own button is the website's small one, and what a finger presses is 44 px. */
const HEADER_BUTTON = `.site-bar > .button, .me button { min-height: 36px; padding: 6px 14px; font-size: .9rem; }
@media (pointer: coarse) {
  .site-bar > .button, .me button, main .dash .chip { min-height: 44px; } main button, main select { min-width: 44px; }
  label:has(> input[type=checkbox]), label:has(> input[type=radio]), summary { min-height: 44px; align-content: center; } summary { padding: 10px 0; }
  .site-footer .columns div { gap: 0; } .site-footer .columns a { display: inline-flex; align-items: center; min-height: 44px; }
}`;

const STYLE = `${SHELL}
h2 .count { color: var(--faint); font-weight: 400; margin-left: 6px; }
.eyebrow { color: var(--ember); font-size: .8125rem; font-weight: 600; }
p { margin: 0; } .note, i { color: var(--muted); font-style: normal; } .faint { color: var(--faint); } .error { color: var(--error); } .error:empty, #said:empty { display: none; }
ul, ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
li { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 16px; }
form, section { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
form h3 { margin: 0; } label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); }
input, select, textarea { font: inherit; color: var(--ivory); background: var(--deep); border: 1px solid var(--border); border-radius: 4px; padding: 9px 12px; min-width: 0; }
input:focus, select:focus, textarea:focus { border-color: var(--ember); }
input[type=checkbox], input[type=radio] { width: 18px; height: 18px; accent-color: var(--ember); }
textarea { width: 100%; resize: vertical; }
/* One "primary" a screen, for the thing to do now; a plain button for the other things to do; "ghost" for going somewhere else or a lesser choice; "danger" for what takes something away. A link that does one of these is an <a class="button">. */
.button, button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 9px 18px; border: 1px solid var(--button-border); border-radius: 4px; background: var(--button); color: var(--ivory);
  font: inherit; font-size: .9375rem; font-weight: 600; line-height: 1.2; text-align: center; cursor: pointer; white-space: nowrap; }
.button:hover, button:hover { background: var(--button-hover); border-color: var(--ember); color: var(--ivory); }
button:disabled { opacity: .5; cursor: default; }
.button.primary, button.primary { background: var(--ember); border-color: var(--ember); color: var(--ink); }
.button.primary:hover, button.primary:hover { background: var(--ember-light); border-color: var(--ember-light); color: var(--ink); }
.ghost, .button.ghost { background: none; border-color: var(--border); color: var(--ivory); }
.ghost:hover, .button.ghost:hover { background: var(--panel-2); color: var(--ivory); }
.danger { border-color: #7a3a33; color: var(--error); background: none; } .danger:hover { background: #3a201c; color: var(--error); }
.big { min-height: 52px; font-size: 1.0625rem; padding: 12px 26px; }
form > button, form p > button { align-self: flex-start; } form.inline > button { align-self: flex-end; }
.wide, .sets { overflow-x: auto; }
.scroll:focus-visible { outline-offset: -2px; }
table { border-collapse: collapse; width: 100%; } .table > table { min-width: 520px; } .table > table:has(th:nth-child(6)) { min-width: 820px; } .table td:first-child:has(a) { min-width: 10rem; } a.line { text-decoration: none; } td a { text-decoration: none; font-weight: 600; } td, th { padding: 10px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { color: var(--muted); font-size: .8125rem; font-weight: 600; white-space: nowrap; }
tbody tr:hover td { background: rgba(255, 255, 255, .015); }
.table { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); overflow-x: auto; }
.table tr:last-child td { border-bottom: 0; }
#desk, .hero { width: 100%; } #desk { display: flex; flex-direction: column; gap: 16px; }
.hero { padding: 32px; gap: 14px; align-items: flex-start; }
.hero p { color: var(--muted); max-width: 62ch; }
[role=tabpanel] { display: flex; flex-direction: column; gap: 14px; }
[role=tabpanel] table { display: block; overflow-x: auto; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); }
.me { display: flex; align-items: center; gap: 10px; min-width: 0; }
.me form { all: unset; } .me .name { font-weight: 600; font-size: .95rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.avatar { width: 32px; height: 32px; flex: none; border-radius: 50%; display: grid; place-items: center; background: linear-gradient(135deg, var(--ember-light), var(--ember)); color: #1b120b; font-weight: 600; font-size: 14px; }
.avatar.small { width: 26px; height: 26px; font-size: 12px; background: var(--panel-2); color: var(--muted); border: 1px solid var(--border); }
form.inline { flex-direction: row; flex-wrap: wrap; align-items: flex-end; }
fieldset.choice { border: 0; padding: 0; margin: 0; display: flex; gap: 8px; flex-wrap: wrap; }
fieldset.choice legend { color: var(--muted); margin-bottom: 6px; }
fieldset.choice label { border: 1px solid var(--border); border-radius: 4px; padding: 10px 14px; color: var(--ivory); cursor: pointer; }
fieldset.choice label:has(input:checked) { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember); }
.titlebar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .titlebar h1, .titlebar > div { flex: 1 1 auto; }
.tag { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 999px; font-size: .8125rem; font-weight: 600; line-height: 1.5; border: 1px solid var(--border); color: var(--muted); background: rgba(0, 0, 0, .15); white-space: nowrap; }
.tag.live, .tag.sign_ups, .tag.check_in { color: var(--success); border-color: #4f6b4c; }
.tag.live::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #e8594a; box-shadow: 0 0 0 0 rgba(232, 89, 74, .6); animation: pulse 1.8s infinite; }
.tag.live { color: #ffb4a8; border-color: #7a3a33; }
@keyframes pulse { 70% { box-shadow: 0 0 0 7px rgba(232, 89, 74, 0); } 100% { box-shadow: 0 0 0 0 rgba(232, 89, 74, 0); } }
@media (prefers-reduced-motion: reduce) { .tag.live::before { animation: none; } }
.tag.planned, .tag.draft { color: var(--pending); border-color: #6e5a35; }
.tag.cancelled, .tag.bad { color: var(--error); border-color: #7a3a33; }
.tag.official, .tag.admin { color: var(--ember-light); border-color: var(--button-border); }
.tabs { display: flex; flex-wrap: wrap; gap: 0 4px; border-bottom: 1px solid var(--line); }
.tabs :is(button, a) { display: inline-flex; align-items: center; min-height: 44px; background: none; border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 10px 14px; color: var(--muted); font-size: .9375rem; font-weight: 600; }
.tabs :is(button, a):hover { background: none; color: var(--ivory); }
.tabs :is([aria-selected=true], [aria-current]) { color: var(--ivory); border-bottom-color: var(--ember); }
.tabs :is(button, a):focus-visible { outline-offset: -4px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 14px; }
a.card[style*="column"] { justify-content: flex-start; }
.card { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 10px; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px 18px; color: var(--ivory); }
.card:hover, .card:focus-visible { border-color: var(--ember); background: var(--panel-2); color: var(--ivory); }
.stats { display: flex; flex-wrap: wrap; gap: 12px; }
.stats div { flex: 1 1 150px; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px 18px; color: var(--muted); font-size: 13px; }
.stats b { display: block; font-size: 26px; line-height: 1.2; font-weight: 600; color: var(--ivory); font-variant-numeric: tabular-nums; margin-bottom: 2px; }
.stats div.hot { border-color: var(--ember); } .stats div.hot b { color: var(--ember-light); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .row > .grow { flex: 1 1 320px; }
.banner { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border: 1px solid var(--button-border); border-radius: var(--radius); background: linear-gradient(90deg, var(--ember-glow), transparent 60%), var(--panel); }
/* One frame: inside a framed box a row, an empty note or an inner form is set off by a line, not framed again. The Create form and a plain section are layout, not frames. */
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) :where(ul, ol) { gap: 0; }
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) li { background: none; border: 0; border-radius: 0; padding: 10px 0; }
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) li + li { border-top: 1px solid var(--line); }
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) :is(form, section) { background: none; border: 0; border-top: 1px solid var(--line); border-radius: 0; padding: 14px 0 0; }
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) .table { background: none; border: 0; border-radius: 0; }
:where(section:not(.plain), form:not(.create), .panel, .boxed, .rules, .group:not(:has(> .cards, > .players))) > p.empty { border: 0; background: none; padding: 4px 0; text-align: left; }
@media (max-width: 640px) {
  /* A list table on a phone: each row is two lines, the name with its action, then its state and numbers; the name is the way in. */
  main .table > table.brief, table.brief tbody { display: block; min-width: 0; } table.brief thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  table.brief tr { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; padding: 4px 12px 10px; border-bottom: 1px solid var(--line); } table.brief tr:last-child { border-bottom: 0; }
  table.brief tr::after { content: ""; order: 2; flex-basis: 100%; }
  table.brief td { order: 4; padding: 0; border: 0; min-width: 0; color: var(--muted); font-size: .875rem; } table.brief td:has(> .note:only-child) { display: none; }
  table.brief td:first-child { order: 0; flex: 1 1 0; min-width: 50%; display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; } table.brief td:first-child br { display: none; }
  table.brief td:first-child > a { display: inline-flex; align-items: center; min-height: 44px; font-size: 1rem; }
  table.brief td:nth-child(3) { order: 3; } table.brief td[data-unit]::after { content: " " attr(data-unit); }
  table.brief td:last-child { order: 1; } table.brief td:last-child:not(:has(button)) { display: none; }
}
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border: 1px solid var(--border); border-radius: 4px; background: var(--deep); }
.seg button { min-height: 36px; padding: 6px 14px; border: 0; border-radius: 3px; background: none; color: var(--muted); font-size: .875rem; }
.seg button:hover { background: none; color: var(--ivory); } .seg button[aria-pressed=true] { background: var(--button); color: var(--ivory); }
.seg button:focus-visible { outline-offset: -2px; }
@media (pointer: coarse), (max-width: 640px) { .seg button { min-height: 44px; } }
.chips { display: flex; flex-wrap: wrap; gap: 6px; } .chips button { border-radius: 999px; background: none; border-color: var(--border); color: var(--muted); font-size: .875rem; padding: 6px 14px; }
.chips button[aria-pressed=true] { border-color: var(--ember); background: var(--button); color: var(--ivory); }
.code { font-size: 18px; letter-spacing: .06em; color: var(--success); word-break: break-all; }
dialog { background: var(--panel); color: var(--ivory); border: 1px solid var(--border); border-radius: var(--radius); padding: 22px; max-width: 480px; width: calc(100% - 32px); box-shadow: 0 24px 60px rgba(0, 0, 0, .55); }
dialog::backdrop { background: rgba(0, 0, 0, .6); backdrop-filter: blur(2px); } dialog form { padding: 0; border: 0; background: none; }
.crumbs { display: flex; gap: 8px; align-items: center; min-width: 0; margin: -11px 0; font-size: .875rem; color: var(--faint); } .crumbs a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted); } .crumbs a:hover { color: var(--ivory); } .crumbs > * { flex: none; } .crumbs > :last-child { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.empty { border: 1px dashed var(--border); border-radius: var(--radius); padding: 28px; text-align: center; color: var(--muted); background: rgba(0, 0, 0, .12); }
.empty b { display: block; color: var(--ivory); font-size: 16px; margin-bottom: 4px; }
${BRACKET}
${PARTS}
${HEADER_BUTTON}`;

/** Who is signed in, for the top bar: `here` is the page's path, to come back to after signing in. */
export interface Nav {
  name: string | null;
  signIn: boolean;
  here: string;
  /** An admin: the bar links the admin desk too. */
  admin?: boolean;
}

/**
 * The page's head and top bar, up to the opening of its main column. One
 * subtitle on every page, so the menu never moves; the menu shows where the
 * reader is, on a league's or series' own page too.
 */
export const head = (title: string, extra = "", nav?: Nav) => {
  const at = nav && /^\/[ls](\/|$)/.test(nav.here) ? "/l" : nav?.here;
  const link = (path: string, label: string) => `<a href="${path}"${at === path ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="color-scheme" content="dark"><meta name="theme-color" content="#141312"><link rel="icon" href="/assets/ember-emblem.png">
<link rel="preload" href="/assets/inter-latin-400.woff2" as="font" type="font/woff2" crossorigin>${extra}
<style>${STYLE}</style></head><body>
<a class="skip" href="#main">Skip to the page</a>
<header class="site-header"><div class="site-bar"><a class="brand" href="/" aria-label="Ember Tournaments home"><img src="/assets/ember-emblem.png" alt="" width="36" height="36"><span class="brand-text"><span class="brand-name">EMBER</span><span class="brand-sub">Tournaments</span></span></a>
<nav class="site-nav" aria-label="Site">${link("/", "Brackets")}${link("/l", "Leagues")}${link("/desk", "Desk")}${nav?.admin ? link("/admin", "Admin") : ""}<a class="out" href="${emberWebsite()}/" rel="noopener">Ember site</a></nav>
${me(nav)}</div></header>
<main id="main">`;
};

function me(nav: Nav | undefined): string {
  if (!nav?.signIn) return "";
  if (!nav.name) return `<a class="button" href="/signin?back=${encodeURIComponent(nav.here)}" style="gap: 0">Sign in<span class="wide-only">&nbsp;with Discord</span></a>`;
  return `<div class="me"><span class="avatar" aria-hidden="true">${escape([...nav.name][0]!.toUpperCase())}</span><span class="name">${escape(nav.name)}</span><form method="post" action="/signout"><button class="ghost">Sign out</button></form></div>`;
}

/** Times written as UTC on the server, shown in the reader's own zone and language once the page runs. */
const LOCAL_TIMES = `<script>for (const t of document.querySelectorAll("time[data-local]")) { const d = new Date(t.dateTime); if (!isNaN(d)) t.textContent = d.toLocaleString(undefined, t.dataset.local === "date" ? { dateStyle: "medium" } : t.dataset.local === "clock" ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }</script>`;

/** The end of every page: the footer, whose Play, Learn and licence links go to the website (`EMBER_WEBSITE`). */
export const foot = (): string => {
  const site = emberWebsite();
  return `</main>
<footer class="site-footer"><div class="columns">
<div><h2>Tournaments</h2><a href="/">Brackets</a><a href="/l">Leagues and series</a><a href="/desk">Run a tournament</a></div>
<div><h2>Play</h2><a href="${site}/rooms" rel="noopener">Public rooms</a><a href="${site}/rankings" rel="noopener">Rankings</a><a href="https://github.com/Confetti3/SF4-Ember-Netplay/releases/latest" rel="noopener">Download</a></div>
<div><h2>Learn</h2><a href="${site}/docs/install" rel="noopener">Install</a><a href="${site}/docs/player-guide" rel="noopener">Player guide</a><a href="${site}/docs/troubleshooting" rel="noopener">Troubleshooting</a></div>
<div><h2>Community</h2><a href="https://discord.gg/uPNqF5A5uq" rel="noopener">Discord</a><a href="${site}/docs/code-of-conduct" rel="noopener">Code of conduct</a><a href="https://github.com/Confetti3/SF4-Ember-Netplay/issues" rel="noopener">Report a bug</a></div>
</div>
<p>Ember Netplay tournaments for Ultra Street Fighter IV. Ember is an unofficial port of <a href="https://codeberg.org/adanducci/sf4e" rel="noopener">sf4e</a> by Anthony Danducci and contributors. It is not affiliated with Capcom or Valve; Street Fighter and its characters belong to Capcom.</p>
<p>Text set in Inter by the Inter Project Authors, under the <a href="${site}/assets/fonts/OFL.txt" rel="noopener">SIL Open Font License</a>.</p>
</footer>
${LOCAL_TIMES}</body></html>
`;
};
