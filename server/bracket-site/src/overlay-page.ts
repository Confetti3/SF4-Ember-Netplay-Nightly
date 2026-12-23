// The OBS overlay pages (GET /overlay/{id}/{kind}): public, no sign-in, each a
// transparent 1920x1080 browser source (the dock a fluid page for an OBS custom
// browser dock). The page polls the overlay JSON every 2.5 s with If-None-Match
// and keeps the last data it had when the site cannot be reached. Everything is
// inline but the site's own font, so OBS loads nothing from elsewhere.
import { FIGHTERS } from "./fighters.ts";
import { SLUG } from "./http.ts";
import { OVERLAY_TEXT, textFor } from "./overlay-text.ts";
import { OVERLAY_STYLE } from "./overlay-style.ts";
import { RENDER } from "./overlay-render.ts";
import { PHASE } from "./overlay-phase.ts";
import { dockSetup } from "./overlay-pair-page.ts";

export const OVERLAY_KINDS = ["scoreboard", "queue", "bracket", "standings", "podium", "ticker", "dock"] as const;
export type OverlayKind = (typeof OVERLAY_KINDS)[number];
export const isOverlayKind = (value: string): value is OverlayKind => (OVERLAY_KINDS as readonly string[]).includes(value);

/** Sent with every overlay page: the page may reach the site alone, and is fetched fresh. */
export const OVERLAY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-cache",
  "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
  "x-robots-tag": "noindex",
};
/** The dock pages that set up OBS (`overlay-pair-page.ts`): as every overlay's, and OBS's websocket on this PC. */
export const DOCK_SETUP_HEADERS = {
  ...OVERLAY_HEADERS,
  "content-security-policy": OVERLAY_HEADERS["content-security-policy"].replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:4455 ws://localhost:4455"),
};

export interface OverlayOptions {
  kind: OverlayKind;
  /** "stream" (table 1: the organizer's set, else the first live one), "stream2" to "stream4" (tables 2 to 4) or a set ID. */
  set: string;
  theme: "ember" | "clean";
  lang: string;
  /** How big the plates are, 0.5 to 2. */
  scale: number;
  /** No animation (motion=reduce); the viewer's prefers-reduced-motion is honoured as well. */
  still: boolean;
  /** A solid green background, for a capture without alpha. */
  chroma: boolean;
  /** OBS: switch scenes by phase (overlay-phase.ts): live_scene in a game, break_scene between sets, end_scene once the event is over. */
  scenes: boolean;
  live_scene: string | null;
  break_scene: string | null;
  end_scene: string | null;
  /** OBS: save the replay buffer on an upset. */
  clip: boolean;
  /** The scoreboard's strips 2.5% in from the top and bottom edges, for a TV or capture that crops them. */
  safe: boolean;
}

/** An OBS scene name: up to 64 characters on one line. */
const SCENE = /^[^\p{Cc}]{1,64}$/u;

export function overlayOptions(kind: OverlayKind, query: URLSearchParams): OverlayOptions {
  // ?stream=N picks stream table N (1 to 4); ?set= a table key or a set ID.
  const table = query.get("stream");
  const set = table !== null ? (/^[1-4]$/.test(table) ? (table === "1" ? "stream" : `stream${table}`) : "stream") : (query.get("set") ?? "stream");
  const scale = Number(query.get("scale") ?? "1");
  const scene = (name: string) => {
    const value = query.get(name);
    return value !== null && SCENE.test(value) ? value : null;
  };
  const lang = query.get("lang") ?? "en";
  return {
    kind,
    set: set === "stream" || SLUG.test(set) ? set : "stream",
    theme: query.get("theme") === "clean" ? "clean" : "ember",
    // The labels say which languages there are; any other code is English.
    lang: Object.hasOwn(OVERLAY_TEXT, lang) ? lang : "en",
    scale: Number.isFinite(scale) ? Math.min(2, Math.max(0.5, scale)) : 1,
    still: query.get("motion") === "reduce",
    chroma: query.get("chroma") === "1",
    scenes: query.get("scenes") === "1",
    live_scene: scene("live_scene"),
    break_scene: scene("break_scene"),
    end_scene: scene("end_scene"),
    clip: query.get("clip") === "1",
    safe: query.get("safe") === "1",
  };
}

/** Data put into an inline script: no "</script>" can end it early. */
const inline = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/**
 * Shrinks each name that does not fit, to 60% at least; then the names of a
 * pair (an ".even" box: the scoreboard's, a queued set's) share the smaller
 * size, so neither player looks less important.
 */
export const FIT = `function fitText(root) {
  for (const el of root.querySelectorAll(".fit")) {
    el.style.fontSize = "";
    let size = parseFloat(getComputedStyle(el).fontSize);
    const least = size * 0.6;
    while (el.scrollWidth > el.clientWidth + 1 && size > least) { size -= 1; el.style.fontSize = size + "px"; }
  }
  for (const pair of root.querySelectorAll(".even")) {
    const names = [...pair.querySelectorAll(".fit")];
    if (names.length < 2) continue;
    const least = Math.min(...names.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    for (const el of names) el.style.fontSize = least + "px";
  }
}`;

/** The page's own loop: fetch, draw what the phase shows (overlay-phase.ts), fit names, cycle the ticker, and the OBS cues. */
const LOOP = `const stage = document.getElementById("stage");
let etag = null, data = null, memo = null, seen = null, shownKey = null, failing = false, last = null;
function obs(name, arg) {
  try {
    const studio = window.obsstudio;
    if (studio && typeof studio[name] === "function") studio[name](arg);
  } catch (e) { /* a source without the permission: nothing happens */ }
}
/** Reduced motion, asked for in the link or by the viewer: the ticker's items then swap less often. */
function still() {
  return O.still || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function size() {
  if (O.kind === "dock") return;
  stage.style.transform = "scale(" + Math.min(innerWidth / 1920, innerHeight / 1080) + ")";
}
function status() {
  const el = document.getElementById("state");
  if (!el) return;
  el.className = "state" + (failing ? " stale" : "");
  el.textContent = (failing ? "\\u26a0 " : "") + (last ? last.toLocaleTimeString(O.lang) : "");
}
/** Draws the page for the phase now, only when what it shows changed: a plate going off fades out, one coming on fades in. */
function draw(force) {
  if (!data) return;
  const now = Date.now();
  const phase = phaseOf(seen, data, now);
  const on = O.kind === "dock" || platesOf(phase, data, now).includes(O.kind);
  const key = phase + "|" + on + "|" + (data.version || "") + "|" + Math.floor(now / TURN_MS);
  if (key === shownKey && !force) return;
  shownKey = key;
  if (data.idle) {
    // Nothing live: a transparent page, and the dock says why.
    // A removed or rotated key: the dock offers to pair again (overlay-pair.ts).
    if (data.gone && O.kind === "dock") { try { localStorage.removeItem("ember.obs.key"); } catch {} stage.innerHTML = '<p class="state">This dock is no longer paired or its link was renewed. <a href="/overlay/dock">Pair it again</a>.</p>'; return; }
    stage.innerHTML = O.kind === "dock" ? '<p class="state">No live event. This dock follows your next one.</p>' : "";
    return;
  }
  // A plate going off keeps what it showed while it fades out.
  if (!on) { stage.classList.add("off"); if (stage.innerHTML) return; }
  const html = drawn(O.kind, phase, seen, data, T) + (O.kind === "dock" ? '<p class="state">' + esc(directing(phase, data, T)) + '</p><p id="state" class="state"></p>' : "");
  stage.innerHTML = html;
  fitText(stage);
  if (on) stage.classList.remove("off");
  status();
}
/** The phase's scene and the clip, once per change. */
function cue() {
  const c = cues(memo, data, O, phaseOf(seen, data, Date.now()));
  memo = c.memo;
  if (c.scene) obs("setCurrentScene", c.scene);
  if (c.clip) obs("saveReplayBuffer");
}
async function poll() {
  try {
    // A following link (O.follow) asks for its organizer's event of the moment, which may change between polls.
    const from = O.follow ? "/overlays/" + encodeURIComponent(O.follow) + "/overlay" : "/tournaments/" + encodeURIComponent(O.id) + "/overlay";
    const r = await fetch(from + "?set=" + encodeURIComponent(O.set), { headers: etag ? { "if-none-match": etag } : {}, cache: "no-store" });
    // A rotated key: the link is gone, so show nothing rather than the last event.
    if (r.status === 404 && O.follow) { etag = null; data = { idle: true, gone: true }; memo = null; seen = null; draw(true); }
    else if (r.status === 200) {
      const next = await r.json();
      etag = r.headers.get("etag");
      // Another event: its scene and clip cues, and the set it followed, start over.
      if (data && data.event !== next.event) { memo = null; seen = null; }
      seen = follow(seen, next, Date.now());
      data = next;
      if (!next.idle) cue();
      draw();
    } else if (r.status !== 304) throw new Error("overlay " + r.status);
    failing = false;
    last = new Date();
  } catch (e) {
    failing = true;
  }
  status();
  setTimeout(poll, 2500);
}
setInterval(() => {
  const items = stage.querySelectorAll(".ticker .item");
  if (items.length < 2) return;
  const at = [...items].findIndex((item) => item.classList.contains("on"));
  items[at].classList.remove("on");
  items[(at + 1) % items.length].classList.add("on");
}, still() ? 12000 : 7000);
// The result card's end and the cards' turns come with time, not with new data.
setInterval(() => { if (data && !data.idle) { cue(); draw(); } }, 1000);
addEventListener("resize", size);
size();
poll();`;

/**
 * The page for one tournament and kind (`id` a tournament the site has), or
 * with `{ follow: key }` for whatever event the key's organizer shows now.
 */
export function overlayPage(id: string | { follow: string }, options: OverlayOptions): string {
  const classes = [options.theme === "clean" ? "clean" : "", options.still ? "still" : "", options.chroma ? "chroma" : "", options.safe ? "safe" : "", options.kind === "dock" ? "dock" : ""].filter(Boolean).join(" ");
  const settings = { ...options, ...(typeof id === "string" ? { id } : { id: null, follow: id.follow }) };
  return `<!doctype html>
<html lang="${options.lang}" class="${classes}" style="--scale: ${options.scale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Ember ${options.kind}</title>
<style>${OVERLAY_STYLE}</style></head>
<body><div id="stage"></div>
<script>const O = ${inline(settings)};
const T = ${inline(textFor(options.lang))};
const FIGHTERS = ${inline(FIGHTERS)};
${RENDER}
${PHASE}
${FIT}
${LOOP}</script>
${/* After the main script: Set up OBS uses its esc at once. */ typeof id !== "string" && options.kind === "dock" ? dockSetup(id.follow, options.lang) : ""}
</body></html>`;
}
