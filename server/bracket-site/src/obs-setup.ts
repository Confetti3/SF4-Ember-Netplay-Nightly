// Add to OBS: the overlays written straight into OBS through obs-websocket 5
// (ws://127.0.0.1:4455) from the desk's Set up OBS card or a paired OBS's own
// dock. It makes the director's scenes (Game, Intermission, Podium) when they
// are missing and one Browser Source "Ember <kind>" per overlay, matched by
// name: a rerun only updates their links, and nothing the streamer made is
// changed or removed. Scripts only, put into the pages:
// - OBS_SOURCES (needs the desk's STREAM_LOGIC): the sources to add, which the
//   site also uses for the Scene Collection download (`obs-collection.ts`).
// - OBS_LOGIC: the auth string and the plan of requests, pure, so tests run them.
// - OBS_CLIENT: the socket, the run and the card block the pages share.
// The OBS password stays in the browser (localStorage on Remember), never sent to the site.

export const OBS_SOURCES = `
/** Which of the director's scenes each overlay goes in, first scene first: it is made there and added to the others. */
const OBS_LAYOUT = { scoreboard: ["Game"], ticker: ["Game"], queue: ["Intermission", "Game"], bracket: ["Intermission"], standings: ["Intermission"], podium: ["Podium"] };
/** The link options a request names: those of the links, and the stream table. */
function obsOptionsOf(get) {
  const flag = (key) => get(key) === "1";
  const table = Number(get("stream") || 1);
  return { theme: get("theme") || STREAM_DEFAULTS.theme, lang: get("lang") || STREAM_DEFAULTS.lang, scale: get("scale") || STREAM_DEFAULTS.scale,
    motion: flag("motion"), chroma: flag("chroma"), safe: flag("safe"), scenes: flag("scenes"), clip: flag("clip"), stream: table >= 1 && table <= 4 && Number.isInteger(table) ? table : 1 };
}
/** The same options as a query, for the download link. */
function obsQuery(o) {
  const q = new URLSearchParams();
  for (const key of ["theme", "lang", "scale"]) if (o[key] !== undefined && String(o[key]) !== String(STREAM_DEFAULTS[key])) q.set(key, String(o[key]));
  for (const key of ["motion", "chroma", "safe", "scenes", "clip"]) if (o[key]) q.set(key, "1");
  if (o.stream && Number(o.stream) > 1) q.set("stream", String(o.stream));
  return q.toString();
}
/**
 * The Browser Sources for these kinds ([kind, title, note] as STREAM_KINDS),
 * with the links streamLink makes for target (a tournament id or { follow: key }).
 * The scoreboard gets OBS's page permission its options need: Advanced to switch
 * scenes, Basic to save the replay buffer.
 */
function obsSources(origin, target, kinds, options) {
  return kinds.filter(([kind]) => OBS_LAYOUT[kind]).map(([kind]) => {
    const settings = { url: streamLink(origin, target, kind, options), width: 1920, height: 1080, fps: 30 };
    if (kind === "scoreboard" && (options.scenes || options.clip)) settings.webpage_control_level = options.scenes ? 4 : 3;
    return { name: "Ember " + kind, kind, scenes: OBS_LAYOUT[kind], settings };
  });
}`;

export const OBS_LOGIC = `
const OBS_URL = "ws://127.0.0.1:4455";
/** What OBS keeps for a browser source setting it does not list, as GetInputSettings leaves defaults out. */
const OBS_DEFAULTS = { width: 800, height: 600, fps: 30, webpage_control_level: 1 };
/** base64 of the SHA-256 of a string, by Web Crypto. */
async function obsSha(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let bin = "";
  for (const byte of digest) bin += String.fromCharCode(byte);
  return btoa(bin);
}
/** obs-websocket 5's Identify answer: base64(sha256(base64(sha256(password + salt)) + challenge)). */
async function obsAuth(password, salt, challenge) {
  return obsSha((await obsSha(password + salt)) + challenge);
}
/** The director's scenes the sources need, in order. */
const obsScenes = (sources) => [...new Set(sources.flatMap((s) => s.scenes))];
/** Whether a source's settings already hold every value wanted. */
function obsSame(have, want) {
  return Object.keys(want).every((key) => (have && key in have ? have[key] : OBS_DEFAULTS[key]) === want[key]);
}
/**
 * The steps that bring OBS from snapshot ({ scenes: [name], inputs: { name:
 * { kind, settings } }, items: { scene: [source name] } }) to the sources, one
 * per scene to make and one per source: "added", "updated", "right" (nothing
 * to send) or "failed" (a source of another kind holds the name). Only the
 * director's scenes get items; nothing is ever removed.
 */
function obsPlan(snapshot, sources) {
  const steps = obsScenes(sources).filter((scene) => !snapshot.scenes.includes(scene))
    .map((scene) => ({ name: scene, scene: true, did: "added", requests: [["CreateScene", { sceneName: scene }]] }));
  for (const s of sources) {
    const now = snapshot.inputs[s.name];
    if (now && now.kind !== "browser_source") { steps.push({ name: s.name, did: "failed", error: "A source of another kind is named " + s.name + ". Rename it in OBS, then press again.", requests: [] }); continue; }
    const requests = [];
    if (!now) requests.push(["CreateInput", { sceneName: s.scenes[0], inputName: s.name, inputKind: "browser_source", inputSettings: s.settings, sceneItemEnabled: true }]);
    else if (!obsSame(now.settings, s.settings)) requests.push(["SetInputSettings", { inputName: s.name, inputSettings: s.settings, overlay: true }]);
    for (const scene of now ? s.scenes : s.scenes.slice(1)) {
      if (!(snapshot.items[scene] || []).includes(s.name)) requests.push(["CreateSceneItem", { sceneName: scene, sourceName: s.name, sceneItemEnabled: true }]);
    }
    steps.push({ name: s.name, did: !now ? "added" : requests.length ? "updated" : "right", requests });
  }
  return steps;
}`;

export const OBS_CLIENT = `
const OBS_UNREACHABLE = "OBS did not answer at " + OBS_URL + ". Open OBS on this PC, then Tools, WebSocket Server Settings: Enable WebSocket server, port 4455.";
const OBS_WRONG_PASSWORD = "OBS refused the password. Copy it from Tools, WebSocket Server Settings, Show Connect Info.";
const OBS_BLOCKED = "This browser does not let the site reach apps on this PC. Allow it in the site settings (the icon left of the address: Apps on this device, or Local network access), then press again.";
/** Whether the browser lets the page reach this PC: granted, prompt (it asks on connect) or denied. A browser without the permission answers prompt. */
async function obsPermission() {
  try { return (await navigator.permissions.query({ name: "loopback-network" })).state; } catch { return "prompt"; }
}
/** Connects and identifies; resolves to { call(type, data), close() }. socket: makes the WebSocket (a fake in tests). */
function obsConnect(password, socket = (url) => new WebSocket(url), wait = 6000) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = socket(OBS_URL); } catch { reject(new Error(OBS_UNREACHABLE)); return; }
    const pending = new Map();
    let n = 0, ready = false;
    const timer = setTimeout(() => { if (!ready) { reject(new Error(OBS_UNREACHABLE)); try { ws.close(); } catch {} } }, wait);
    const client = {
      call(requestType, requestData) {
        const requestId = String(++n);
        return new Promise((ok, no) => { pending.set(requestId, { ok, no }); ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, ...(requestData ? { requestData } : {}) } })); });
      },
      close() { try { ws.close(); } catch {} },
    };
    ws.onmessage = async (event) => {
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (m.op === 0) {
        const auth = m.d && m.d.authentication;
        if (auth && !password) { clearTimeout(timer); reject(new Error("OBS asks for its websocket password: type it above. It is in Tools, WebSocket Server Settings, Show Connect Info.")); client.close(); return; }
        const identify = { rpcVersion: 1, eventSubscriptions: 0 };
        if (auth) identify.authentication = await obsAuth(password, auth.salt, auth.challenge);
        ws.send(JSON.stringify({ op: 1, d: identify }));
      } else if (m.op === 2) { ready = true; clearTimeout(timer); resolve(client); }
      else if (m.op === 7) {
        const p = pending.get(m.d.requestId);
        if (!p) return;
        pending.delete(m.d.requestId);
        const status = m.d.requestStatus || {};
        if (status.result) p.ok(m.d.responseData || {});
        else p.no(new Error((status.comment || "OBS refused " + m.d.requestType) + " (code " + status.code + ")"));
      }
    };
    ws.onerror = () => {};
    ws.onclose = (event) => {
      clearTimeout(timer);
      if (!ready) reject(new Error(event && event.code === 4009 ? OBS_WRONG_PASSWORD : event && event.code === 4010 ? "This OBS is too old: Add to OBS needs OBS 28 or newer." : OBS_UNREACHABLE));
      for (const p of pending.values()) p.no(new Error("OBS closed the connection."));
      pending.clear();
    };
  });
}
/** What OBS has now of what the sources touch. */
async function obsSnapshot(obs, sources) {
  const scenes = ((await obs.call("GetSceneList")).scenes || []).map((s) => s.sceneName);
  const listed = (await obs.call("GetInputList")).inputs || [];
  const inputs = {};
  for (const s of sources) {
    const found = listed.find((each) => each.inputName === s.name);
    if (!found) continue;
    const kind = found.unversionedInputKind || found.inputKind;
    inputs[s.name] = { kind, settings: kind === "browser_source" ? (await obs.call("GetInputSettings", { inputName: s.name })).inputSettings || {} : {} };
  }
  const items = {};
  for (const scene of obsScenes(sources)) if (scenes.includes(scene)) items[scene] = ((await obs.call("GetSceneItemList", { sceneName: scene })).sceneItems || []).map((each) => each.sourceName);
  return { scenes, inputs, items };
}
/** Runs the plan's steps in order; a step that fails says OBS's error and the rest still run. */
async function obsRun(obs, steps) {
  const results = [];
  for (const step of steps) {
    if (step.did === "failed") { results.push(step); continue; }
    try { for (const [type, data] of step.requests) await obs.call(type, data); results.push(step); }
    catch (error) { results.push({ ...step, did: "failed", error: error.message }); }
  }
  return results;
}
/** The whole button: permission, connect, look, plan, run. { results } or { error }. */
async function obsAdd(sources, password, socket) {
  if ((await obsPermission()) === "denied") return { error: OBS_BLOCKED };
  let obs;
  try { obs = await obsConnect(password, socket); } catch (error) { return { error: error.message }; }
  try { return { results: await obsRun(obs, obsPlan(await obsSnapshot(obs, sources), sources)) }; }
  catch (error) { return { error: error.message }; }
  finally { obs.close(); }
}
const OBS_SAID = { added: "Added", updated: "Updated", right: "Already right", failed: "Failed" };
/** The result list, then what is left to do by hand. */
function obsResultsHtml(out, sources) {
  if (out.error) return '<li class="error">' + esc(out.error) + '</li>';
  const scoreboard = sources.find((s) => s.kind === "scoreboard");
  return out.results.map((r) => '<li><b>' + OBS_SAID[r.did] + '</b> ' + (r.scene ? "scene " : "") + esc(r.name) + (r.error ? ': <span class="error">' + esc(r.error) + '</span>' : "") + '</li>').join("")
    + '<li class="note">Left to do: add a Game Capture of SSFIV.exe to the scene Game yourself.'
    + (scoreboard && scoreboard.settings.webpage_control_level ? " If the Scoreboard does not switch scenes, open its properties and check Page permissions reads " + (scoreboard.settings.webpage_control_level === 4 ? "Advanced access to OBS" : "Basic access to OBS") + "." : "") + '</li>';
}
/** The block both pages show: password, Remember, the button and its results. */
function obsAddHtml() {
  let saved = "";
  try { saved = localStorage.getItem("ember.obs.password") || ""; } catch {}
  return '<div id="obs-add"><p class="row"><label>OBS websocket password <input id="obs-password" type="password" autocomplete="off" value="' + esc(saved) + '" placeholder="Empty when OBS asks for none"></label>'
    + '<label><input type="checkbox" id="obs-remember"' + (saved ? " checked" : "") + '> Remember on this browser</label>'
    + '<button class="primary" id="obs-go">Add to OBS</button></p>'
    + '<p class="note">Connects to OBS on this PC only when you press it. The password stays in this browser. Your browser may ask to let the site reach apps on this device: allow it.</p>'
    + '<ul id="obs-results" role="status"></ul></div>';
}
/** Binds the block; sources() gives the sources (or a promise of them) at the press. */
function obsAddBind(sources) {
  const go = document.getElementById("obs-go");
  if (!go) return;
  go.onclick = async () => {
    const password = document.getElementById("obs-password").value;
    try {
      if (document.getElementById("obs-remember").checked) localStorage.setItem("ember.obs.password", password);
      else localStorage.removeItem("ember.obs.password");
    } catch {}
    const list = document.getElementById("obs-results");
    go.disabled = true;
    list.innerHTML = '<li class="note">Connecting to OBS…</li>';
    let wanted;
    try { wanted = await sources(); } catch (error) { list.innerHTML = '<li class="error">' + esc(error.message) + '</li>'; go.disabled = false; return; }
    list.innerHTML = obsResultsHtml(await obsAdd(wanted, password), wanted);
    go.disabled = false;
  };
}`;
