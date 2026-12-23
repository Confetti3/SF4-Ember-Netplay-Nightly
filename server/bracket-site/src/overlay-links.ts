// The overlay links and the OBS Browser Sources made of them, typed, in one
// place. The site builds the Scene Collection download and the sources Add to
// OBS writes from these (`obs-collection.ts`). The desk page carries
// streamLink, streamKinds and obsQuery as their own source text
// (Function.prototype.toString, in STREAM_LOGIC and OBS_DESK), so its Copy
// rows make the same links. Those functions therefore use only each other and
// the constants here, which the page gets as JSON (`pageCopy`).
import { OVERLAY_LOCALES } from "./overlay-text.ts";

/** Each overlay language in its own words, for the desk's Language list. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English", cs: "Čeština", de: "Deutsch", "es-ES": "Español (España)", "es-419": "Español (Latinoamérica)", fr: "Français", it: "Italiano",
  nl: "Nederlands", pl: "Polski", "pt-BR": "Português (Brasil)", ru: "Русский", ja: "日本語", ko: "한국어", "zh-Hans": "简体中文",
};

/** The overlay kinds as the desk lists them: [kind, title, note]. */
export const STREAM_KINDS: [string, string, string][] = [
  ["scoreboard", "Scoreboard", "Names, set score, round and the characters of the last game."],
  ["queue", "Up next", "The stream queue and the sets about to start."],
  ["bracket", "Bracket", "The elimination bracket, sized for 1080p."],
  ["standings", "Standings", "Swiss and round robin table."],
  ["podium", "Podium", "The top three once it is over."],
  ["ticker", "Ticker", "A lower third with the feed: results, upsets, streaks."],
];
/** The languages the overlay labels have, English first, as [code, name]. */
export const STREAM_LANGS: [string, string][] = [...OVERLAY_LOCALES].sort((a, b) => Number(b === "en") - Number(a === "en")).map((code) => [code, LANGUAGE_NAMES[code] ?? code]);
export const STREAM_THEMES: [string, string][] = [["ember", "Ember"], ["clean", "Clean"]];
export const STREAM_SCALES = ["0.5", "0.75", "1", "1.25", "1.5", "2"];
/** The OBS scenes the guide asks for: the overlay switches to the first when the set goes live, to the second when it ends. */
export const STREAM_SCENES = { live: "Game", break: "Intermission", end: "Podium" };

/** The link options a streamer picks; `set` and `stream` pick what the link shows. */
export interface LinkOptions {
  theme: string;
  lang: string;
  scale: string;
  motion: boolean;
  chroma: boolean;
  scenes: boolean;
  clip: boolean;
  safe: boolean;
  set?: string | null;
  stream?: number | string | null;
}
/** Defaults are left out of the links so they stay short. */
export const STREAM_DEFAULTS: LinkOptions = { theme: "ember", lang: "en", scale: "1", motion: false, chroma: false, scenes: false, clip: false, safe: false };
/** A tournament ID, or an overlay key's links that follow its organizer (`overlay-follow.ts`). */
export type LinkTarget = string | { follow: string };

/**
 * One overlay page's link: for tournament id, or with id { follow: key } the
 * organizer's own link, which follows their pinned or live event. Scene
 * switching and clips ride on the scoreboard only, so they fire once however
 * many sources there are; the dock takes only the language.
 */
export function streamLink(origin: string, id: LinkTarget, kind: string, options: Partial<LinkOptions>): string {
  const o = { ...STREAM_DEFAULTS, ...options };
  const q: string[] = [];
  const add = (key: string, value: string) => q.push(key + "=" + encodeURIComponent(value));
  if (o.set && o.set !== "stream") add("set", o.set);
  // Stream table 2 to 4; table 1 is the default.
  if (o.stream && [2, 3, 4].includes(Number(o.stream))) add("stream", String(o.stream));
  if (kind !== "dock") {
    if (o.theme !== STREAM_DEFAULTS.theme && STREAM_THEMES.some(([v]) => v === o.theme)) add("theme", o.theme);
  }
  if (o.lang !== STREAM_DEFAULTS.lang && STREAM_LANGS.some(([v]) => v === o.lang)) add("lang", o.lang);
  if (kind !== "dock") {
    if (String(o.scale) !== STREAM_DEFAULTS.scale && STREAM_SCALES.includes(String(o.scale))) add("scale", String(o.scale));
    if (o.motion) add("motion", "reduce");
    if (o.chroma) add("chroma", "1");
    if (o.safe) add("safe", "1");
  }
  if (kind === "scoreboard") {
    if (o.scenes) {
      add("scenes", "1");
      add("live_scene", STREAM_SCENES.live);
      add("break_scene", STREAM_SCENES.break);
      add("end_scene", STREAM_SCENES.end);
    }
    if (o.clip) add("clip", "1");
  }
  const page = typeof id === "object" ? "/overlay/o/" + encodeURIComponent(id.follow) : "/overlay/" + encodeURIComponent(id);
  return origin + page + "/" + kind + (q.length ? "?" + q.join("&") : "");
}

/** The kinds worth adding for this format: standings only for Swiss and round robin, the bracket for elimination and a cut. */
export function streamKinds(t: { format?: string }): [string, string, string][] {
  const table = t.format === "swiss" || t.format === "round_robin";
  return STREAM_KINDS.filter(([kind]) => kind !== "standings" || table);
}

/** The link options as a query, for the download link and the sources the desk asks for. */
export function obsQuery(o: Partial<LinkOptions>): string {
  const q = new URLSearchParams();
  for (const key of ["theme", "lang", "scale"] as const) if (o[key] !== undefined && String(o[key]) !== String(STREAM_DEFAULTS[key])) q.set(key, String(o[key]));
  for (const key of ["motion", "chroma", "safe", "scenes", "clip"] as const) if (o[key]) q.set(key, "1");
  if (o.stream && Number(o.stream) > 1) q.set("stream", String(o.stream));
  return q.toString();
}

/** The link options a request names (obsQuery's query read back), with the stream table 1 to 4. */
export function obsOptionsOf(get: (key: string) => string | null): LinkOptions {
  const flag = (key: string) => get(key) === "1";
  const table = Number(get("stream") || 1);
  return {
    theme: get("theme") || STREAM_DEFAULTS.theme,
    lang: get("lang") || STREAM_DEFAULTS.lang,
    scale: get("scale") || STREAM_DEFAULTS.scale,
    motion: flag("motion"),
    chroma: flag("chroma"),
    safe: flag("safe"),
    scenes: flag("scenes"),
    clip: flag("clip"),
    stream: Number.isInteger(table) && table >= 1 && table <= 4 ? table : 1,
  };
}

/**
 * Which of the director's scenes each overlay goes in, first scene first (it
 * is made there, then added to the others), in the order the sources are
 * made, so later ones sit on top. The same layout as the Stream Host's
 * $ObsSources (scripts/stream-host/EmberStreamHostObs.ps1); both are tested
 * against scripts/obs-layout.json.
 */
export const OBS_LAYOUT: Record<string, string[]> = {
  scoreboard: ["Game"],
  ticker: ["Game"],
  queue: ["Game", "Intermission"],
  bracket: ["Intermission"],
  standings: ["Intermission"],
  podium: ["Podium"],
};
/** Every Browser Source's size and frame rate (scripts/obs-layout.json too). */
export const OBS_SIZE = { width: 1920, height: 1080, fps: 30 };

export interface ObsSource {
  name: string;
  kind: string;
  scenes: string[];
  settings: { url: string; width: number; height: number; fps: number; webpage_control_level?: number };
}

/**
 * The Browser Sources for these kinds, in OBS_LAYOUT's order, with the links
 * streamLink makes for target. One event's sources leave out the kinds its
 * format does not use (streamKinds: no standings in elimination), which the
 * Stream Host does not. The scoreboard gets OBS's page permission its options
 * need: Advanced to switch scenes, Basic to save the replay buffer.
 */
export function obsSources(origin: string, target: LinkTarget, kinds: readonly string[], options: Partial<LinkOptions>): ObsSource[] {
  return Object.keys(OBS_LAYOUT)
    .filter((kind) => kinds.includes(kind))
    .map((kind) => {
      const settings: ObsSource["settings"] = { url: streamLink(origin, target, kind, options), ...OBS_SIZE };
      if (kind === "scoreboard" && (options.scenes || options.clip)) settings.webpage_control_level = options.scenes ? 4 : 3;
      return { name: "Ember " + kind, kind, scenes: OBS_LAYOUT[kind]!, settings };
    });
}

/** The director's scenes the sources need, in order. */
export function obsScenes(sources: { scenes: string[] }[]): string[] {
  return [...new Set(sources.flatMap((s) => s.scenes))];
}

/** The constants the page copies of these functions need, as page script. */
export const pageCopy = (names: Record<string, unknown>) =>
  Object.entries(names)
    .map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`)
    .join("\n");
