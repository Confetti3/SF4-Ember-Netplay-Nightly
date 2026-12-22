// The desk's Organizers panel: who runs an event by name, and a change to the
// list that leaves the settings above it as they were typed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { deskPage } from "../src/desk.ts";

const ME = "300000000000000001", ANN = "300000000000000002", BO = "300000000000000003";
const script = /<script>(const ME[\s\S]*?)\nonhashchange = route;/.exec(deskPage({ name: "Me", organizer: true, discord: ME }))![1]!;

/** The panel with its handlers bound, on a page of plain objects; `calls` are the site's. */
function panel(t: { id: string; organizers: string[] }) {
  const els: Record<string, any> = { error: {}, said: {}, organizers: { outerHTML: "" } };
  const calls: [string, string, unknown][] = [];
  let removes: { dataset: { orgRemove: string }; onclick?: () => Promise<void> }[] = [];
  const document = {
    getElementById: (id: string) => (id === "organizer-add" && !els[id] ? null : els[id]),
    querySelectorAll: (which: string) => (which === "[data-org-remove]" ? removes : []),
  };
  const fetch = async (path: string, options: { method: string; body?: string }) => {
    const body = options.body && JSON.parse(options.body);
    calls.push([options.method, path, body]);
    const answer = path === "/me/people" ? { people: [{ discord: ANN, name: "Ann", organizer: true }, { discord: BO, name: "Bo", organizer: true }] } : { ...t, ...body };
    return { ok: true, status: 200, text: async () => JSON.stringify(answer) };
  };
  const desk = new Function("document", "fetch", "confirm", "setTimeout", `${script}\nreturn { organizersPanel, organizerHandlers };`)(document, fetch, () => true, () => 0);
  const pick = { value: BO, selectedOptions: [{ text: "Bo" }], disabled: false };
  els["organizer-add"] = { discord: { value: BO }, elements: { pick, discord: { value: BO } }, querySelector: () => ({ contains: () => false }), addEventListener() {} };
  removes = t.organizers.filter((each) => each !== ME).map((orgRemove) => ({ dataset: { orgRemove } }));
  return { desk, els, calls, removes: () => removes };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("adding or removing an organizer draws the Organizers panel again and nothing else", async () => {
  const t = { id: "cup", state: "planned", organizers: [ME, ANN] };
  const { desk, els, calls, removes } = panel(t);
  desk.organizerHandlers(t);
  await els["organizer-add"].onsubmit({ preventDefault() {} });
  await settled();
  assert.deepEqual(calls.filter(([method]) => method !== "GET"), [["PATCH", "/tournaments/cup", { organizers: [ME, ANN, BO] }]]);
  assert.ok(!calls.some(([method, path]) => method === "GET" && path === "/tournaments/cup"), "the event is not drawn again");
  assert.match(els.organizers.outerHTML, /^<section class="panel" id="organizers">.*<b>You<\/b>.*<b>Ann<\/b>.*<b>Bo<\/b>/);
  assert.equal(els.said.textContent, "Bo added.");
  await removes()[0]!.onclick!();
  await settled();
  assert.deepEqual(calls.at(-2), ["PATCH", "/tournaments/cup", { organizers: [ME, BO] }], "from the list as it is now");
  assert.doesNotMatch(els.organizers.outerHTML, /<b>Ann</);
});

test("a live event's organizers can be added to, not removed", () => {
  const { desk } = panel({ id: "cup", organizers: [ME, ANN] });
  const shown = (state: string) => desk.organizersPanel({ id: "cup", state, organizers: [ME, ANN] }, []) as string;
  assert.match(shown("planned"), /data-org-remove.*id="organizer-add"/);
  assert.match(shown("live"), /nobody can be removed.*id="organizer-add"/);
  assert.doesNotMatch(shown("live"), /data-org-remove/);
  assert.doesNotMatch(shown("finished"), /data-org-remove|organizer-add/);
});
