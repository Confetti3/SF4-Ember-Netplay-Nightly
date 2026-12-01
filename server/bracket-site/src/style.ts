// The look every page shares: the bridge's web desk (server/ember/bridge/desk/desk.css),
// so colours follow src/ui/Theme.cxx. Dark only, as the desk and the game are.
// ponytail: Inter only when the PC has it; serve the desk's woff2 files if that matters.
import { escape } from "./page.ts";

const STYLE = `:root { --ink: #141312; --panel: #211e1b; --line: #2e2924; --border: #443a31; --ivory: #f3ebdd; --muted: #b5a99b;
  --ember: #ff8738; --ember-light: #ffb16f; --button: #382d24; --button-border: #76502f; --button-hover: #59402b;
  --success: #a4cea0; --pending: #f1c477; --error: #ffaaa0; color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; background: var(--ink); }
body { color: var(--ivory); font: 16px/1.5 "Inter", system-ui, -apple-system, "Segoe UI", sans-serif; }
a { color: var(--ember); } a:hover { color: var(--ember-light); }
:focus-visible { outline: 2px solid var(--ivory); outline-offset: 2px; }
.top { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--ink); z-index: 2; }
.top .home { color: inherit; text-decoration: none; display: flex; flex-direction: column; line-height: 1.1; }
.brand { font-size: 20px; font-weight: 600; letter-spacing: .04em; }
.sub { margin-top: 3px; color: var(--ember); font-size: 11px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; }
main { padding: 16px; max-width: 1600px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
h1 { margin: 0; font-size: 28px; font-weight: 600; } h2, h3 { margin: 8px 0 0; font-size: 13px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase; color: var(--ember); }
p { margin: 0; } .note, i { color: var(--muted); font-style: normal; } .error { color: var(--error); } .error:empty, #said:empty { display: none; }
ul, ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
li { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 10px 14px; }
form, section { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
form h3 { margin: 0; } label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); }
input, select { font: inherit; color: var(--ivory); background: var(--ink); border: 1px solid var(--border); border-radius: 4px; padding: 8px 10px; min-width: 0; }
input[type=checkbox] { width: 18px; height: 18px; accent-color: var(--ember); }
.button, button { display: inline-block; padding: 8px 14px; border: 1px solid var(--button-border); border-radius: 4px; background: var(--button); color: var(--ivory); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
.button:hover, button:hover { background: var(--button-hover); color: var(--ivory); }
form > button, form p > button { align-self: flex-start; }
.wide, .sets { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; } td, th { padding: 8px 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { color: var(--muted); font-size: 13px; font-weight: 600; }
.rounds { display: flex; overflow-x: auto; padding-bottom: 8px; }
.round { flex: 0 0 230px; display: flex; flex-direction: column; gap: 8px; padding: 0; background: none; border: 0; }
.round h2 { padding: 0 16px; }
.slots { flex: 1; display: flex; flex-direction: column; }
.slot { flex: 1 0 100px; display: flex; align-items: center; padding: 8px 16px; position: relative; }
.slot::before, .slot::after { content: ""; position: absolute; border: 0 solid var(--border); }
.round:not(:first-child) .slot::before { left: 0; top: 50%; width: 16px; border-top-width: 2px; }
.round:not(:last-child) .slot::after { right: 0; width: 16px; height: 50%; border-right-width: 2px; }
.round:not(:last-child) .slot:nth-child(odd)::after { top: 50%; border-top-width: 2px; }
.round:not(:last-child) .slot:nth-child(even)::after { bottom: 50%; border-bottom-width: 2px; }
.round:not(:last-child) .slot:only-child::after, .round.straight:not(:last-child) .slot:nth-child(n)::after { top: 50%; bottom: auto; height: 0; border-right-width: 0; border-bottom-width: 0; border-top-width: 2px; }
.slot.bye::before, .slot.bye::after { display: none; }
.rounds table { background: var(--panel); border: 1px solid var(--border); border-radius: 4px; border-collapse: separate; border-spacing: 0; overflow: hidden; }
.rounds table.live { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember); }
.rounds table.pending td { color: var(--muted); }
.rounds td + td { width: 2.5em; text-align: right; font-variant-numeric: tabular-nums; }
.rounds tr:last-child td { border-bottom: 0; }
.champion p { width: 100%; padding: 12px 14px; border: 2px solid var(--ember); border-radius: 4px; background: var(--panel); color: var(--ember-light); font-size: 18px; font-weight: 600; }
.won td { color: var(--ember-light); font-weight: 600; }
td button, li button { padding: 4px 10px; font-size: 14px; }
#desk, .hero { max-width: 1100px; width: 100%; margin: 0 auto; } #desk { display: flex; flex-direction: column; gap: 14px; }
[role=tabpanel] table { display: block; overflow-x: auto; background: var(--panel); border: 1px solid var(--line); }
.top nav { display: flex; gap: 4px; margin-left: 16px; flex: 1; }
.top nav a { color: var(--muted); text-decoration: none; padding: 8px 12px; border-radius: 4px; font-weight: 600; }
.top nav a:hover, .top nav a[aria-current] { color: var(--ivory); background: var(--button); }
.me { display: flex; align-items: center; gap: 10px; }
.me form { all: unset; } .me .name { font-weight: 600; }
.avatar { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: var(--ember); color: var(--ink); font-weight: 600; }
.ghost { white-space: nowrap; background: none; border-color: var(--border); padding: 6px 12px; font-size: 14px; }
.button.primary, button.primary { background: var(--ember); border-color: var(--ember); color: var(--ink); }
.button.primary:hover, button.primary:hover { background: var(--ember-light); color: var(--ink); }
.danger { border-color: #7a3a33; color: var(--error); background: none; }
.big { font-size: 18px; padding: 14px 22px; }
.hero { padding: 28px; gap: 14px; align-items: flex-start; }
.hero p { color: var(--muted); max-width: 60ch; }
form.inline { flex-direction: row; flex-wrap: wrap; align-items: flex-end; }
fieldset.choice { border: 0; padding: 0; margin: 0; display: flex; gap: 8px; flex-wrap: wrap; }
fieldset.choice legend { color: var(--muted); margin-bottom: 6px; }
fieldset.choice label { border: 1px solid var(--border); border-radius: 6px; padding: 10px 14px; color: var(--ivory); cursor: pointer; }
fieldset.choice label:has(input:checked) { border-color: var(--ember); box-shadow: 0 0 0 1px var(--ember); }
.titlebar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .titlebar h1 { flex: 1 1 auto; }
.tag { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; letter-spacing: .04em; border: 1px solid var(--border); color: var(--muted); }
.tag.live, .tag.sign_ups, .tag.check_in { color: var(--success); border-color: #4f6b4c; }
.tag.planned, .tag.draft { color: var(--pending); border-color: #6e5a35; }
.tag.cancelled { color: var(--error); border-color: #7a3a33; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--border); overflow-x: auto; }
.tabs button { white-space: nowrap; background: none; border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 12px 18px; color: var(--muted); }
.tabs button[aria-selected=true] { color: var(--ivory); border-bottom-color: var(--ember); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.card { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 16px; color: var(--ivory); text-decoration: none; }
.card:hover, .card:focus-visible { border-color: var(--ember); color: var(--ivory); }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
.stats div { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 14px; color: var(--muted); }
.stats b { display: block; font-size: 26px; color: var(--ivory); }
@media (max-width: 600px) {
  .top { gap: 8px; padding: 10px 12px; } .top nav { margin-left: 0; } .top nav a { padding: 6px 8px; }
  .sub, .me .name, .wide { display: none; } .top .button { padding: 6px 10px; white-space: nowrap; }
}
.actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.tag.official, .tag.admin { color: var(--ember-light); border-color: var(--button-border); }
.tag.bad { color: var(--error); border-color: #7a3a33; }
.stats div.hot { border-color: var(--ember); } .stats div.hot b { color: var(--ember-light); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; } .row > .grow { flex: 1 1 320px; }
.banner { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 14px; border: 1px solid var(--button-border); border-radius: 6px; background: var(--panel); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; } .chips button { border-radius: 999px; background: none; border-color: var(--border); color: var(--muted); font-size: 14px; }
.chips button[aria-pressed=true] { border-color: var(--ember); background: var(--button); color: var(--ivory); }
.code { font-size: 18px; letter-spacing: .06em; color: var(--success); word-break: break-all; }
dialog { background: var(--panel); color: var(--ivory); border: 1px solid var(--ember); border-radius: 8px; padding: 18px; max-width: 480px; width: calc(100% - 32px); }
dialog::backdrop { background: rgba(0, 0, 0, .6); } dialog form { padding: 0; border: 0; }
textarea { font: inherit; color: var(--ivory); background: var(--ink); border: 1px solid var(--border); border-radius: 4px; padding: 8px 10px; width: 100%; resize: vertical; }`;

/** Who is signed in, for the top bar: `here` is the page's path, to come back to after signing in. */
export interface Nav {
  name: string | null;
  signIn: boolean;
  here: string;
  /** An admin: the bar links the admin desk too. */
  admin?: boolean;
}

/** The page's head and top bar, up to the opening of its main column. */
export const head = (title: string, sub: string, extra = "", nav?: Nav) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>${extra}
<style>${STYLE}</style></head><body>
<header class="top"><a class="home" href="/"><span class="brand">EMBER</span><span class="sub">${escape(sub)}</span></a>
<nav><a href="/"${nav?.here === "/" ? ' aria-current="page"' : ""}>Brackets</a><a href="/desk"${nav?.here === "/desk" ? ' aria-current="page"' : ""}>Desk</a>${nav?.admin ? `<a href="/admin"${nav.here === "/admin" ? ' aria-current="page"' : ""}>Admin</a>` : ""}</nav>
${me(nav)}</header>
<main>`;

function me(nav: Nav | undefined): string {
  if (!nav?.signIn) return "";
  if (!nav.name) return `<a class="button primary" href="/signin?back=${encodeURIComponent(nav.here)}">Sign in<span class="wide"> with Discord</span></a>`;
  return `<div class="me"><span class="avatar" aria-hidden="true">${escape([...nav.name][0]!.toUpperCase())}</span><span class="name">${escape(nav.name)}</span><form method="post" action="/signout"><button class="ghost">Sign out</button></form></div>`;
}

export const foot = `</main></body></html>
`;
