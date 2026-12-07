// The check-off page's script (`/desk/qa/<role>/check`): one card per test, a
// result saved at once with PUT /qa/results/<id>, and a visible state per card.
// A result that did not reach the server stays on the card as "Not saved" with
// a Retry button, is retried when the connection returns, and warns before the
// page is closed. `CK` (build, signedIn, role, here, account) and check-queue.ts are written in front of it.
export const CHECK_SCRIPT = `const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const cards = new Map();
const queue = queueOpen((() => { try { return localStorage; } catch (error) { return null; } })(), ["ember-qa", CK.build, CK.role, CK.account].join("|"));
for (const el of $$(".ck")) cards.set(el.dataset.test, { id: el.dataset.test, el, later: el.dataset.later === "1", saved: null, want: null, at: 0, busy: false, error: null });
const same = (a, b) => (!a && !b) || (!!a && !!b && a.result === b.result && a.note === b.note);
async function call(method, path, body) {
  let response;
  try {
    response = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  } catch (error) { throw { offline: true, message: "No connection." }; }
  const text = await response.text();
  let value = {};
  try { value = text ? JSON.parse(text) : {}; } catch (error) { value = {}; }
  if (!response.ok) throw { status: response.status, message: value.error || "The server answered " + response.status + "." };
  return value;
}
const dirty = (c) => !!c.error || c.busy || !same(c.want, c.saved);
function paint(c) {
  const mark = c.want;
  for (const button of $$(".ck-mark", c.el)) button.setAttribute("aria-pressed", String(!!mark && mark.result === button.dataset.result));
  const area = $$("textarea", c.el)[0];
  if (mark && document.activeElement !== area && area.value !== mark.note) area.value = mark.note;
  const open = !!mark && (mark.result !== "pass" || !!mark.note) || !!area.value.trim();
  $$(".ck-note", c.el)[0].hidden = !open;
  $$(".ck-addnote", c.el)[0].hidden = open;
  c.el.classList.toggle("reported", !!c.saved);
  c.el.classList.toggle("unsaved", dirty(c));
  c.el.classList.toggle("failed", !!c.error);
  $$(".ck-clear", c.el)[0].hidden = !mark;
  const text = $$(".ck-text", c.el)[0];
  const retry = $$(".ck-retry", c.el)[0];
  retry.hidden = !c.error;
  if (c.error) text.textContent = "Not saved. " + c.error.message;
  else if (c.busy || !same(c.want, c.saved)) text.textContent = "Saving...";
  else if (c.saved) text.textContent = "Saved";
  else text.textContent = "";
  const link = $$(".ck-signin", c.el)[0];
  link.hidden = !(c.error && c.error.status === 401);
}
function progress() {
  const main = [...cards.values()].filter((c) => !c.later);
  const done = main.filter((c) => c.saved).length;
  const later = [...cards.values()].filter((c) => c.later);
  const failed = [...cards.values()].filter((c) => c.error).length;
  const el = $$(".ck-progress")[0];
  el.textContent = done + " of " + main.length + " done" + (done === main.length && main.length ? ". All reported, thank you." : "");
  $$(".ck-bar span")[0].style.width = (main.length ? (100 * done) / main.length : 0) + "%";
  $$(".ck-unsaved")[0].textContent = failed ? failed + (failed === 1 ? " result is" : " results are") + " not saved yet. Check your connection and tap Retry." : "";
  const group = $$(".ck-later-count")[0];
  if (group) group.textContent = later.filter((c) => c.saved).length + " of " + later.length + " done";
}
function refresh(c) { paint(c); progress(); }
async function flush(c) {
  if (c.busy || same(c.want, c.saved)) { refresh(c); return; }
  const sent = c.want;
  const sentAt = c.at;
  c.busy = true; c.error = null; refresh(c);
  try {
    if (sent) await call("PUT", "/qa/results/" + c.id, { result: sent.result, note: sent.note });
    else await call("DELETE", "/qa/results/" + c.id);
    c.saved = sent;
    queue.drop(c.id, sentAt);
  } catch (error) { c.error = error; }
  c.busy = false;
  if (!c.error && !same(c.want, c.saved)) { flush(c); return; }
  refresh(c);
}
// Every change of what the tester wants is queued locally first, then sent.
function record(c) {
  c.at = Date.now();
  queue.put(c.id, { result: c.want ? c.want.result : null, note: c.want ? c.want.note : "", at: c.at, send: true });
}
function choose(c, result) {
  const area = $$("textarea", c.el)[0];
  c.want = { result, note: area.value.trim() };
  record(c);
  c.error = null; paint(c);
  if (result !== "pass") area.focus({ preventScroll: true });
  flush(c);
}
if (CK.signedIn) {
  for (const c of cards.values()) {
    for (const button of $$(".ck-mark", c.el)) button.onclick = () => { if (!c.want || c.want.result !== button.dataset.result) choose(c, button.dataset.result); };
    const area = $$("textarea", c.el)[0];
    let timer = 0;
    const note = () => { clearTimeout(timer); if (c.want) { c.want = { result: c.want.result, note: area.value.trim() }; c.error = null; flush(c); } };
    area.oninput = () => {
      const text = area.value.trim();
      if (c.want) { c.want = { result: c.want.result, note: text }; record(c); paint(c); }
      else if (text) queue.put(c.id, { result: null, note: text, at: Date.now(), send: false });
      else queue.drop(c.id);
      clearTimeout(timer); timer = setTimeout(note, 900);
    };
    area.onblur = note;
    $$(".ck-addnote", c.el)[0].onclick = () => { $$(".ck-note", c.el)[0].hidden = false; $$(".ck-addnote", c.el)[0].hidden = true; area.focus(); };
    $$(".ck-clear", c.el)[0].onclick = () => { c.want = null; record(c); c.error = null; paint(c); flush(c); };
    $$(".ck-retry", c.el)[0].onclick = () => { c.error = null; loadedAt = 0; load(); };
  }
}
// Results kept from an earlier visit show at once, as not sent yet; they are
// sent after the server's own marks are read, so a newer mark is never overwritten.
if (CK.signedIn) {
  for (const [id, entry] of Object.entries(queue.all())) {
    const c = cards.get(id);
    if (!c) { queue.drop(id); continue; }
    if (entry.send) { c.want = entry.result ? { result: entry.result, note: entry.note } : null; c.at = entry.at; c.error = { offline: true, message: "Waiting to be sent." }; }
    else $$("textarea", c.el)[0].value = entry.note;
    paint(c);
  }
}
let first = true;
let loadedAt = 0;
function reorder() {
  const list = $$(".ck-list")[0];
  const open = [...cards.values()].filter((c) => !c.later);
  for (const c of [...open.filter((x) => !x.saved), ...open.filter((x) => x.saved)]) list.append(c.el);
}
async function load() {
  if (!CK.signedIn || Date.now() - loadedAt < 1500) return;
  loadedAt = Date.now();
  let answer;
  try { answer = await call("GET", "/qa/mine"); } catch (error) { $$(".ck-load")[0].hidden = false; return; }
  $$(".ck-load")[0].hidden = true;
  const rows = new Map(answer.results.filter((row) => row.build === CK.build).map((row) => [row.test, { result: row.result, note: row.note, at: row.at }]));
  for (const c of cards.values()) {
    if (c.busy) continue;
    const row = rows.get(c.id) || null;
    const entry = queue.get(c.id);
    const verdict = decide(entry, row);
    if (verdict === "drop") queue.drop(c.id);
    c.saved = row;
    if (verdict === "send") {
      c.want = entry.result ? { result: entry.result, note: entry.note } : null;
      c.at = entry.at; c.error = null; paint(c); flush(c);
      continue;
    }
    if (verdict === "draft") { const area = $$("textarea", c.el)[0]; if (!area.value) area.value = entry.note; c.want = null; }
    else c.want = row;
    c.error = null;
    paint(c);
  }
  if (first) { first = false; reorder(); }
  progress();
}
$$(".ck-load button")[0].onclick = () => { loadedAt = 0; load(); };
addEventListener("online", () => { loadedAt = 0; load(); });
addEventListener("focus", load);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
addEventListener("beforeunload", (event) => { if ([...cards.values()].some(dirty)) { event.preventDefault(); event.returnValue = ""; } });
progress();
load();`;
