// The guide pages' script: loads the signed-in tester's results (GET /qa/mine)
// and saves a pass, fail or blocked mark with its note (PUT/DELETE /qa/results/<id>).
// `QA` (build, signedIn, role, tests) is written in front of it by shared.ts.
export const QA_SCRIPT = `const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const mine = {};
async function call(method, path, body) {
  const response = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const text = await response.text();
  const value = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(value.error || "Failed (" + response.status + ")");
  return value;
}
const LETTER = { admin: "A", organizer: "O", streamer: "S", player: "P", spectator: "V" };
function count() {
  const ids = Object.keys(mine);
  for (const el of $$(".qa-progress")) el.textContent = ids.length + " of " + QA.tests[QA.role] + " reported";
  for (const el of $$("[data-count]")) {
    const role = el.dataset.count;
    el.textContent = QA.signedIn ? ids.filter((id) => id[0] === LETTER[role]).length + " of " + QA.tests[role] + " reported" : QA.tests[role] + " tests";
  }
}
function show(card) {
  const mark = mine[card.dataset.test];
  for (const button of $$(".qa-mark", card)) button.setAttribute("aria-pressed", String(!!mark && mark.result === button.dataset.result));
  const area = $$("textarea", card)[0];
  if (mark && document.activeElement !== area) area.value = mark.note || "";
  card.classList.toggle("reported", !!mark);
}
function say(card, text) { $$(".qa-saved", card)[0].textContent = text; }
async function save(card, result) {
  const id = card.dataset.test;
  const note = $$("textarea", card)[0].value.trim();
  try {
    await call("PUT", "/qa/results/" + id, { result, note, build: QA.build });
    mine[id] = { result, note };
    say(card, "Saved.");
  } catch (error) { say(card, error.message); }
  show(card); count();
}
async function clear(card) {
  const id = card.dataset.test;
  try {
    await call("DELETE", "/qa/results/" + id + "?build=" + encodeURIComponent(QA.build));
    delete mine[id];
    say(card, "Cleared.");
  } catch (error) { say(card, error.message); }
  show(card); count();
}
if (QA.signedIn) {
  for (const card of $$(".qa-test")) {
    for (const button of $$(".qa-mark", card)) button.onclick = () => (button.getAttribute("aria-pressed") === "true" ? clear(card) : save(card, button.dataset.result));
    $$("textarea", card)[0].onchange = () => { const mark = mine[card.dataset.test]; if (mark) save(card, mark.result); else say(card, "Pick pass, fail or blocked first."); };
  }
  // Marks made on the phone show when the tab is shown again.
  let loadedAt = 0;
  const load = () => {
    if (Date.now() - loadedAt < 1500) return;
    loadedAt = Date.now();
    call("GET", "/qa/mine").then((answer) => {
      const now = {};
      for (const row of answer.results) if (row.build === QA.build) now[row.test] = { result: row.result, note: row.note };
      for (const id of Object.keys(mine)) delete mine[id];
      Object.assign(mine, now);
      for (const card of $$(".qa-test")) show(card);
      count();
    }, () => count());
  };
  addEventListener("focus", load);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
  load();
} else count();`;
