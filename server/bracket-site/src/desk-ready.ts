// The desk's script for sets whose two players are both ready at their table
// (both-ready.ts): the tag on a set's row while both are ready and no game has
// started, and while a live tournament is shown a notice for each set that
// becomes ready, once per match, without a reload.

/** How often the desk reads the tournament shown for newly ready sets. */
export const DESK_READY_MS = 10_000;

/** Needs the desk's `$`, `T` and `esc`. */
export const READY_DESK = `/** Both players of the set were ready in the match it has now: told once. */
const wasReady = (s) => !!s.both_ready && !!s.ember_match && s.both_ready.ember_match === s.ember_match && s.status === "open";
/** They are ready right now, and no game has started. */
const bothReady = (s) => wasReady(s) && !!s.both_ready.now;
const READY_TAG = ' <span class="tag sign_ups both-ready">Both ready</span>';
const readyTag = (s) => bothReady(s) ? READY_TAG : "";
const readyKey = (s) => s.id + " " + s.ember_match;
/** What the notice says of each newly ready set of the tournament \`t\`, given those already told (\`seen\`, which it adds to). */
function readyNews(t, seen) {
  const names = new Map(t.entrants.map((e) => [e.ember_id, e.name]));
  const fresh = t.sets.filter((s) => wasReady(s) && !seen.has(readyKey(s)));
  for (const s of fresh) seen.add(readyKey(s));
  return fresh.map((s) => ({ set: s.id, text: s.round_label + ": " + (names.get(s.entries[0]) ?? "?") + " and " + (names.get(s.entries[1]) ?? "?") + " are both ready." }));
}
let readyTimer = null, readySeen = null;
/** While the live tournament \`t\` is shown: reads it again every ${DESK_READY_MS / 1000} s, says each newly ready set once above the desk and keeps each row's tag as it is now. */
function readyWatch(t) {
  clearInterval(readyTimer);
  // Sets already ready when the desk opens the tournament are tagged, not announced.
  if (!readySeen || readySeen.id !== t.id) { readySeen = { id: t.id, keys: new Set() }; readyNews(t, readySeen.keys); if ($("ready-said")) $("ready-said").remove(); }
  if (t.state !== "live") return;
  readyTimer = setInterval(async () => {
    // Another page of the desk: nothing more to tell there.
    if (decodeURIComponent(location.hash.slice(1)).split("?")[0] !== t.id) { clearInterval(readyTimer); if ($("ready-said")) $("ready-said").remove(); return; }
    const r = await fetch(T(t.id)).catch(() => null);
    if (!r || !r.ok) return;
    const now = await r.json();
    for (const s of now.sets) {
      const row = $("games-" + s.id)?.closest("tr");
      const tag = row?.querySelector(".both-ready");
      if (row && !tag && bothReady(s)) row.cells[3].insertAdjacentHTML("beforeend", READY_TAG);
      if (tag && !bothReady(s)) tag.remove();
    }
    const news = readyNews(now, readySeen.keys);
    if (!news.length) return;
    if (!$("ready-said")) $("desk").insertAdjacentHTML("beforebegin", '<div id="ready-said" role="status" class="banner"></div>');
    $("ready-said").innerHTML = news.map((n) => '<span class="tag sign_ups">Both ready</span><span class="note" style="flex: 1 1 300px">' + esc(n.text) + '</span>').join("") + '<button class="ghost" id="ready-hide">Hide</button>';
    $("ready-hide").onclick = () => $("ready-said").remove();
  }, ${DESK_READY_MS});
}`;
