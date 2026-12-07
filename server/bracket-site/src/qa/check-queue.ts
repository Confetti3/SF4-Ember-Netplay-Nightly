// The check-off page's local queue: a result that has not reached the server,
// and a note typed before any mark was chosen, are kept in localStorage (per
// build, role and signed-in name) so a tab the phone dropped loses nothing.
// Each entry is { result, note, at, send }: `result` is pass, fail, blocked or
// null (take the mark back), `at` the time of the tester's change in ms, and
// `send` false for a half-typed note with no mark. An entry goes when the
// server has accepted it. `decide` says what to do with an entry once the
// server's own row for the test is known: the newer of the two wins, so a mark
// made later on another device is never overwritten by an older queued one.
// With no usable storage (private mode) the queue lives in memory only.
export const QUEUE_SCRIPT = `function queueOpen(storage, key) {
  let memory = {};
  const read = () => {
    try { const text = storage.getItem(key); return text ? JSON.parse(text) || {} : {}; } catch (error) { return memory; }
  };
  const write = (all) => {
    memory = all;
    try { if (Object.keys(all).length) storage.setItem(key, JSON.stringify(all)); else storage.removeItem(key); } catch (error) {}
  };
  return {
    all: read,
    get: (id) => read()[id] || null,
    put: (id, entry) => { const all = read(); all[id] = entry; write(all); },
    drop: (id, at) => { const all = read(); if (all[id] && (at === undefined || all[id].at === at)) { delete all[id]; write(all); } },
  };
}
function decide(entry, row) {
  if (!entry) return "none";
  if (row && Date.parse(row.at) > entry.at) return "drop";
  if (!entry.send) return row ? "drop" : "draft";
  if (!entry.result && !row) return "drop";
  return "send";
}`;
