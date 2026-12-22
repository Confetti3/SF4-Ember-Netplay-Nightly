// Add to OBS (obs-setup.ts): the obs-websocket 5 auth string, the plan of
// requests from what OBS has, the client against a fake OBS, and the Scene
// Collection file built from the same sources.
import assert from "node:assert/strict";
import { test } from "node:test";

import { STREAM_LOGIC } from "../src/desk-stream.ts";
import { obsCollection, obsSourcesFor } from "../src/obs-collection.ts";
import { OBS_CLIENT, OBS_LOGIC, OBS_SOURCES } from "../src/obs-setup.ts";

const ORIGIN = "https://brackets.example";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const obs = (navigator: object = { permissions: { query: async () => ({ state: "granted" }) } }) =>
  new Function("esc", "navigator", "WebSocket", `${STREAM_LOGIC}\n${OBS_SOURCES}\n${OBS_LOGIC}\n${OBS_CLIENT}
return { STREAM_KINDS, streamKinds, obsSources, obsQuery, obsOptionsOf, obsAuth, obsPlan, obsConnect, obsAdd, obsResultsHtml };`)(esc, navigator, undefined);

/** A fake OBS behind obs-websocket 5: scenes with their items, inputs with their kind and settings. */
function fakeObs(password: string | null, state = { scenes: {} as Record<string, string[]>, inputs: {} as Record<string, { kind: string; settings: Record<string, unknown> }> }) {
  const { obsAuth } = obs();
  const sent: string[] = [];
  const salt = "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=";
  const challenge = "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=";
  const answer = (type: string, data: any): [boolean, any, string?] => {
    const { scenes, inputs } = state;
    switch (type) {
      case "GetSceneList": return [true, { scenes: Object.keys(scenes).map((sceneName) => ({ sceneName })) }];
      case "GetInputList": return [true, { inputs: Object.entries(inputs).map(([inputName, each]) => ({ inputName, inputKind: each.kind, unversionedInputKind: each.kind })) }];
      case "GetInputSettings": return [true, { inputSettings: { ...inputs[data.inputName]!.settings } }];
      case "GetSceneItemList": return [true, { sceneItems: scenes[data.sceneName]!.map((sourceName) => ({ sourceName })) }];
      case "CreateScene": if (scenes[data.sceneName] || inputs[data.sceneName]) return [false, null, "A source already exists by that name."]; scenes[data.sceneName] = []; return [true, {}];
      case "CreateInput": if (!scenes[data.sceneName]) return [false, null, "No source was found by the name of sceneName."]; inputs[data.inputName] = { kind: data.inputKind, settings: { ...data.inputSettings } }; scenes[data.sceneName]!.push(data.inputName); return [true, {}];
      case "CreateSceneItem": if (!scenes[data.sceneName]) return [false, null, "No source was found by the name of sceneName."]; scenes[data.sceneName]!.push(data.sourceName); return [true, {}];
      case "SetInputSettings": Object.assign(inputs[data.inputName]!.settings, data.inputSettings); return [true, {}];
      default: return [false, null, "unknown request"];
    }
  };
  const socket = () => {
    const ws: any = {
      send(raw: string) {
        const m = JSON.parse(raw);
        sent.push(m.op === 6 ? m.d.requestType : `op${m.op}`);
        queueMicrotask(async () => {
          if (m.op === 1) {
            if (password !== null && m.d.authentication !== (await obsAuth(password, salt, challenge))) return ws.onclose({ code: 4009 });
            return ws.onmessage({ data: JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }) });
          }
          const [result, responseData, comment] = answer(m.d.requestType, m.d.requestData);
          ws.onmessage({ data: JSON.stringify({ op: 7, d: { requestType: m.d.requestType, requestId: m.d.requestId, requestStatus: { result, code: result ? 100 : 601, ...(comment ? { comment } : {}) }, ...(responseData ? { responseData } : {}) } }) });
        });
      },
      close() {},
    };
    queueMicrotask(() => ws.onmessage({ data: JSON.stringify({ op: 0, d: { obsWebSocketVersion: "5.5.2", rpcVersion: 1, ...(password !== null ? { authentication: { challenge, salt } } : {}) } }) }));
    return ws;
  };
  return { state, sent, socket };
}

test("the auth string is the protocol doc's: base64(sha256(base64(sha256(password + salt)) + challenge))", async () => {
  const { obsAuth } = obs();
  // The example values of obs-websocket's protocol.md (Creating an authentication string).
  assert.equal(await obsAuth("supersecretpassword", "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=", "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY="), "1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=");
});

test("the sources: one per kind in the director's scenes, the scoreboard with the page permission its options need", () => {
  const { STREAM_KINDS, obsSources } = obs();
  const sources = obsSources(ORIGIN, { follow: "k".repeat(24) }, STREAM_KINDS, { scenes: true, stream: 2 });
  assert.deepEqual(sources.map((s: any) => [s.name, s.scenes]), [
    ["Ember scoreboard", ["Game"]], ["Ember queue", ["Intermission", "Game"]], ["Ember bracket", ["Intermission"]],
    ["Ember standings", ["Intermission"]], ["Ember podium", ["Podium"]], ["Ember ticker", ["Game"]],
  ]);
  assert.deepEqual(sources[0].settings, { url: `${ORIGIN}/overlay/o/${"k".repeat(24)}/scoreboard?stream=2&scenes=1&live_scene=Game&break_scene=Intermission&end_scene=Podium`, width: 1920, height: 1080, fps: 30, webpage_control_level: 4 });
  assert.equal(sources[1].settings.webpage_control_level, undefined);
  assert.equal(obsSources(ORIGIN, "cup", STREAM_KINDS, { clip: true })[0].settings.webpage_control_level, 3, "Basic access saves the replay buffer");
  assert.equal(obsSources(ORIGIN, "cup", STREAM_KINDS, {})[0].settings.webpage_control_level, undefined, "no permission asked when nothing needs it");
});

test("the plan: empty OBS gets the scenes and every source, all present gives no request, the streamer's scenes are never touched", () => {
  const { STREAM_KINDS, obsSources, obsPlan } = obs();
  const sources = obsSources(ORIGIN, "cup", STREAM_KINDS, {});
  const empty = obsPlan({ scenes: ["My scene"], inputs: {}, items: {} }, sources);
  assert.deepEqual(empty.filter((s: any) => s.scene).map((s: any) => s.requests[0]), [["CreateScene", { sceneName: "Game" }], ["CreateScene", { sceneName: "Intermission" }], ["CreateScene", { sceneName: "Podium" }]]);
  const queue = empty.find((s: any) => s.name === "Ember queue");
  assert.deepEqual([queue.did, queue.requests.map((r: any) => [r[0], r[1].sceneName])], ["added", [["CreateInput", "Intermission"], ["CreateSceneItem", "Game"]]]);
  const touched = empty.flatMap((s: any) => s.requests.map((r: any) => r[1].sceneName)).filter(Boolean);
  assert.ok(!touched.includes("My scene"));
  assert.ok(empty.every((s: any) => s.requests.every((r: any) => !/^Remove|^Delete/.test(r[0]))));

  // All present and right: nothing to send.
  const inputs = Object.fromEntries(sources.map((s: any) => [s.name, { kind: "browser_source", settings: { url: s.settings.url, width: 1920, height: 1080 } }]));
  const items = { Game: ["Game capture", "Ember scoreboard", "Ember ticker", "Ember queue"], Intermission: ["Ember queue", "Ember bracket", "Ember standings"], Podium: ["Ember podium"] };
  const right = obsPlan({ scenes: ["Game", "Intermission", "Podium"], inputs, items }, sources);
  assert.ok(right.every((s: any) => s.did === "right" && s.requests.length === 0), "fps 30 is OBS's default, which GetInputSettings leaves out");

  // Partial: an old link is updated, a missing item is added back to the director's scene, a same name of another kind is left alone.
  const partial = obsPlan({
    scenes: ["Game", "Intermission"],
    inputs: { ...inputs, "Ember scoreboard": { kind: "browser_source", settings: { url: "https://old/x", width: 1920, height: 1080 } }, "Ember ticker": { kind: "text_gdiplus", settings: {} } },
    items: { Game: ["Ember scoreboard"], Intermission: ["Ember queue", "Ember bracket", "Ember standings"] },
  }, sources);
  const by = (name: string) => partial.find((s: any) => s.name === name);
  assert.deepEqual(by("Podium").requests, [["CreateScene", { sceneName: "Podium" }]]);
  assert.deepEqual([by("Ember scoreboard").did, by("Ember scoreboard").requests.map((r: any) => r[0])], ["updated", ["SetInputSettings"]]);
  assert.deepEqual(by("Ember queue").requests, [["CreateSceneItem", { sceneName: "Game", sourceName: "Ember queue", sceneItemEnabled: true }]]);
  assert.deepEqual([by("Ember ticker").did, by("Ember ticker").requests], ["failed", []]);
  assert.deepEqual(by("Ember podium").requests, [["CreateSceneItem", { sceneName: "Podium", sourceName: "Ember podium", sceneItemEnabled: true }]]);
});

test("Add to OBS against a fake OBS: it identifies with the password, adds, and a second press finds everything right", async () => {
  const { STREAM_KINDS, obsSources, obsAdd, obsResultsHtml } = obs();
  const sources = obsSources(ORIGIN, "cup", STREAM_KINDS, { scenes: true });
  const fake = fakeObs("supersecretpassword", { scenes: { "My scene": ["Webcam"] }, inputs: { Webcam: { kind: "dshow_input", settings: {} } } });
  const first = await obsAdd(sources, "supersecretpassword", fake.socket);
  assert.equal(first.error, undefined);
  assert.deepEqual(first.results.map((r: any) => r.did), Array(9).fill("added"));
  assert.deepEqual(fake.state.scenes["My scene"], ["Webcam"], "the streamer's scene is as it was");
  assert.deepEqual(fake.state.scenes.Game, ["Ember scoreboard", "Ember queue", "Ember ticker"]);
  assert.equal(fake.state.inputs["Ember scoreboard"]!.settings.webpage_control_level, 4);
  const second = await obsAdd(sources, "supersecretpassword", fake.socket);
  assert.deepEqual(second.results.map((r: any) => r.did), Array(6).fill("right"));
  assert.match(obsResultsHtml(second, sources), /Already right<\/b> Ember scoreboard.*Game Capture of SSFIV\.exe/);
  // A newer link (another table) updates the sources and adds nothing.
  const again = await obsAdd(obsSources(ORIGIN, "cup", STREAM_KINDS, { scenes: true, stream: 3 }), "supersecretpassword", fake.socket);
  assert.deepEqual(again.results.map((r: any) => r.did), Array(6).fill("updated"));
  assert.equal(Object.keys(fake.state.inputs).length, 7);
});

test("Add to OBS says what went wrong: a wrong or missing password, OBS's own error, a blocked browser", async () => {
  const { STREAM_KINDS, obsSources, obsAdd, obsResultsHtml } = obs();
  const sources = obsSources(ORIGIN, "cup", STREAM_KINDS, {});
  assert.match((await obsAdd(sources, "wrong", fakeObs("right").socket)).error, /refused the password/);
  assert.match((await obsAdd(sources, "", fakeObs("right").socket)).error, /asks for its websocket password/);
  // No auth in OBS: an empty password works.
  const open = fakeObs(null, { scenes: {}, inputs: { Game: { kind: "color_source_v3", settings: {} } } });
  const out = await obsAdd(sources, "", open.socket);
  const game = out.results.find((r: any) => r.name === "Game");
  assert.deepEqual([game.did, game.error], ["failed", "A source already exists by that name. (code 601)"]);
  assert.match(obsResultsHtml(out, sources), /Failed<\/b> scene Game: <span class="error">A source already exists/);
  const blocked = obs({ permissions: { query: async () => ({ state: "denied" }) } });
  assert.match((await blocked.obsAdd(sources, "", fakeObs(null).socket)).error, /does not let the site reach apps on this PC/);
  // A browser that does not know the permission connects (it asks then, if at all).
  const unknown = obs({ permissions: { query: async () => { throw new TypeError("bad name"); } } });
  assert.equal((await unknown.obsAdd(sources, "", fakeObs(null).socket)).error, undefined);
});

test("the download link's options read back as picked", () => {
  const { obsQuery, obsOptionsOf } = obs();
  const picked = { theme: "clean", lang: "ja", scale: "1.5", motion: false, chroma: true, safe: false, scenes: true, clip: false, stream: 3 };
  const query = obsQuery(picked);
  assert.equal(query, "theme=clean&lang=ja&scale=1.5&chroma=1&scenes=1&stream=3");
  const params = new URLSearchParams(query);
  assert.deepEqual(obsOptionsOf((key: string) => params.get(key)), picked);
  assert.equal(obsOptionsOf(() => null).stream, 1);
  assert.equal(obsOptionsOf((key: string) => (key === "stream" ? "9" : null)).stream, 1);
});

test("the Scene Collection has the three scenes with their sources as items and the same links as Add to OBS", () => {
  const sources = obsSourcesFor(ORIGIN, "cup", { format: "double" }, new URLSearchParams("scenes=1"), null);
  const file = obsCollection("Ember overlays", sources) as any;
  assert.equal(file.current_scene, "Game");
  const scenes = file.sources.filter((s: any) => s.id === "scene");
  assert.deepEqual(scenes.map((s: any) => [s.name, s.settings.items.map((i: any) => i.name)]), [
    ["Game", ["Ember scoreboard", "Ember queue", "Ember ticker"]], ["Intermission", ["Ember queue", "Ember bracket"]], ["Podium", ["Ember podium"]],
  ]);
  const inputs = file.sources.filter((s: any) => s.id === "browser_source");
  assert.deepEqual(inputs.map((s: any) => s.settings), sources.map((s) => s.settings));
  // Each item names its source's UUID, and the same file comes out every time.
  for (const scene of scenes) for (const item of scene.settings.items) assert.equal(item.source_uuid, inputs.find((s: any) => s.name === item.name).uuid);
  assert.deepEqual(obsCollection("Ember overlays", sources), file);
  // A paired OBS's links name no table: the key holds it.
  const paired = obsSourcesFor(ORIGIN, { follow: "k".repeat(24) }, null, new URLSearchParams("stream=3"), { stream: 3 });
  assert.ok(paired.every((s) => !String(s.settings.url).includes("stream=")));
});
