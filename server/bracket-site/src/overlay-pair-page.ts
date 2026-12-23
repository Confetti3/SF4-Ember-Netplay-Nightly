// The OBS side of pairing (`overlay-pair.ts`). `/overlay/dock`, added once as
// an OBS Custom Browser Dock on the streaming PC, shows a pairing code and
// waits; once an organizer pairs it on the desk it keeps the OBS's own key in
// its localStorage and turns into that key's dock (`/overlay/o/{key}/dock`).
// A paired dock carries Add to OBS (`obs-setup.ts`), so OBS gets its sources
// with nothing copied. Only these pages may reach OBS's websocket on this PC.
import { OBS_CLIENT, OBS_LOGIC } from "./obs-setup.ts";
import type { OverlayOptions } from "./overlay-page.ts";
import { ESC } from "./overlay-render.ts";
import { OVERLAY_STYLE } from "./overlay-style.ts";

/** Where the dock keeps its key. */
const KEPT = "ember.obs.key";

const SETUP_STYLE = `#obs-setup { margin-top: 10px; font-size: max(14px, .9em); }
#obs-setup summary { cursor: pointer; color: var(--accent); }
#obs-setup .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
#obs-setup input[type=password] { max-width: 14em; }
#obs-setup .note, .pair .note { color: var(--muted); font-weight: 400; }
#obs-setup .error { color: #ffd166; }
#obs-setup button, .pair button { font: inherit; padding: 4px 12px; cursor: pointer; }
#obs-setup ul { padding-left: 1.2em; margin: 4px 0; }
#obs-setup li { border: 0; padding: 2px 0; }
.pair .code { letter-spacing: .12em; font-weight: 800; color: var(--accent); margin: 8px 0; white-space: nowrap; font-size: clamp(1.1em, 11vw, 2.4em); }`;

/** Put into a key's dock page after its main script, whose `esc` it uses: Add to OBS with the key's sources, and pairing again once the key is gone. */
export function dockSetup(key: string, lang: string): string {
  return `<style>${SETUP_STYLE}</style><details id="obs-setup"><summary>Set up OBS on this PC</summary><div id="obs-setup-body"></div></details>
<script>${OBS_LOGIC}
${OBS_CLIENT}
try { localStorage.setItem(${JSON.stringify(KEPT)}, ${JSON.stringify(key)}); } catch {}
document.getElementById("obs-setup-body").innerHTML = '<p class="note">Adds the scenes Game, Intermission and Podium and the Ember overlays to this OBS, or brings their links up to date. Your own scenes stay as they are.</p>' + obsAddHtml();
obsAddBind(async () => {
  const r = await fetch("/overlays/" + encodeURIComponent(${JSON.stringify(key)}) + "/obs-sources?scenes=1&lang=" + encodeURIComponent(${JSON.stringify(lang)}), { cache: "no-store" });
  if (!r.ok) throw new Error(r.status === 404 ? "This OBS is no longer paired. Open " + location.origin + "/overlay/dock to pair it again." : "The site did not answer (" + r.status + ").");
  return (await r.json()).sources;
});</script>`;
}

/** The page that pairs an OBS: a code, then the key's own dock. */
export function pairPage(options: OverlayOptions): string {
  return `<!doctype html>
<html lang="en" class="dock${options.theme === "clean" ? " clean" : ""}" style="--scale: ${options.scale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Ember dock: pair OBS</title>
<style>${OVERLAY_STYLE}${SETUP_STYLE}</style></head>
<body><div id="stage"><section class="pair" aria-live="polite"><h2>Pair this OBS with Ember</h2><div id="pair"><p class="note">Asking the site for a code…</p></div></section></div>
<script>const KEPT = ${JSON.stringify(KEPT)};
${ESC}
const box = document.getElementById("pair");
const dock = (key) => location.replace("/overlay/o/" + encodeURIComponent(key) + "/dock" + location.search);
async function kept() {
  let key = null;
  try { key = localStorage.getItem(KEPT); } catch {}
  if (!key) return false;
  const r = await fetch("/overlays/" + encodeURIComponent(key) + "/overlay", { cache: "no-store" }).catch(() => null);
  if (r && r.status === 404) { try { localStorage.removeItem(KEPT); } catch {} return false; }
  dock(key);
  return true;
}
async function pair() {
  let p;
  try {
    const r = await fetch("/overlay/pair", { method: "POST" });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "the site answered " + r.status);
    p = await r.json();
  } catch (e) { box.innerHTML = '<p class="note">No code: ' + esc(e.message) + '. Trying again in 30 s.</p>'; setTimeout(pair, 30000); return; }
  box.innerHTML = '<p class="code">' + esc(p.code) + '</p><p>On the tournament desk, open your event, then <b>Stream</b>, <b>OBS setup</b>, <b>OBS on another PC</b>. Type this code, pick the stream table and press <b>Pair</b>.</p>'
    + '<p class="note">The code works once, for 10 minutes; then a new one shows. Once paired, this dock follows the organizer\\'s next events by itself.</p>';
  poll(p.token);
}
async function poll(token) {
  const r = await fetch("/overlay/pair/" + encodeURIComponent(token), { cache: "no-store" }).catch(() => null);
  if (r && r.status === 200) {
    const answer = await r.json();
    if (answer.state === "paired") { try { localStorage.setItem(KEPT, answer.key); } catch {} dock(answer.key); return; }
  } else if (r && (r.status === 410 || r.status === 404)) { pair(); return; }
  setTimeout(() => poll(token), 3000);
}
kept().then((done) => { if (!done) pair(); });</script>
</body></html>`;
}
