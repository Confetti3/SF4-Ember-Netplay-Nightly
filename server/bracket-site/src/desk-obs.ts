// The Set up OBS card's one-click parts on the desk's Stream tab: the stream
// table the links are for, Add to OBS (`obs-setup.ts`), the Scene Collection
// download, and pairing an OBS on another PC (`overlay-pair.ts`) with the list
// of paired ones. Script only, run inside the desk page after STREAM_DESK,
// with its `act`, `api`, `esc`, `$`, `T`, `ME`, `streamMine` and `streamOptions`.
// The sources Add to OBS writes come from the site (GET .../obs-sources), as
// the paired dock's do, so there is one builder (`overlay-links.ts`).
import { OBS_CLIENT, OBS_LOGIC } from "./obs-setup.ts";
import { obsQuery } from "./overlay-links.ts";

export const OBS_DESK = `${obsQuery}
${OBS_LOGIC}
${OBS_CLIENT}
/** The stream table picked per event on this page; none picked means streamTableOf's. */
const streamTablePicked = {};
const streamTable = (t) => streamTablePicked[t.id] ?? streamTableOf(t, ME.discord);
/** The link options with the table picked. */
const obsOptions = (t) => ({ ...streamOptions, stream: streamTable(t) });
/** Where this page's OBS files are: the organizer's own links (every kind), else this event's (its format's kinds). */
const obsFrom = (t) => (streamMine ? "/overlays/" + encodeURIComponent(streamMine.key) : T(t.id));
/** What Add to OBS adds, as the site builds it for the Scene Collection too. */
async function obsDeskSources(t) {
  const query = obsQuery(obsOptions(t));
  return (await api("GET", obsFrom(t) + "/obs-sources" + (query ? "?" + query : ""))).sources;
}
/** The Stream table select, marked by attribute (with value, if any): table 1 and each table with a streamer. */
function obsTableSelect(t, chosen, attribute, value) {
  const tables = streamerTables(t).filter((each) => each.n === 0 || each.streamer || each.table === chosen);
  return '<label>Stream table <select ' + attribute + (value === undefined ? "" : '="' + esc(value) + '"') + '>' + tables.map((each) => '<option value="' + each.table + '"' + (each.table === chosen ? " selected" : "") + '>Table ' + each.table + (each.streamer ? " (" + esc(each.streamer.name) + ")" : each.n === 0 ? " (yours)" : "") + '</option>').join("") + '</select></label>';
}
/** Add to OBS and the download, on this PC. */
function obsDeskAdd(t) {
  const from = obsFrom(t);
  const query = obsQuery(obsOptions(t));
  return '<div class="panel" id="obs-one-click"><h3>Add to OBS</h3>'
    + '<p class="note">With OBS open on this PC: makes the scenes ' + STREAM_SCENES.live + ', ' + STREAM_SCENES.break + ' and ' + STREAM_SCENES.end + ' when they are missing and adds the overlays below as Browser Sources named Ember and the kind. Press it again after a change: it updates their links and never adds a second copy. Your own scenes stay as they are.</p>'
    + obsAddHtml()
    + '<p class="note">OBS not reachable from this browser? <a href="' + esc(from + "/obs-collection.json" + (query ? "?" + query : "")) + '" download>Download for OBS</a>, then in OBS: Scene Collection, Import, and switch to it.</p></div>';
}
/** Pairing an OBS on another PC, and the paired ones; only for an organizer, who has their own links. */
function obsDeskPair(t) {
  if (!streamMine) return "";
  const devices = streamMine.devices || [];
  return '<section id="obs-pairing"><h3>OBS on another PC</h3>'
    + '<p class="note">For a streamer\\'s or caster\\'s PC, with no link to send: in OBS there, Docks, Custom Browser Docks, add <b>' + esc(location.host) + '/overlay/dock</b>, Apply. The dock shows a code.</p>'
    + '<form id="obs-pair" class="row"><label>OBS waiting to pair: code <input name="code" maxlength="8" size="9" placeholder="K7Q-4MD" autocomplete="off" autocapitalize="characters" required></label>' + obsTableSelect(t, streamTable(t), "name", "stream") + '<button class="primary">Pair</button></form>'
    + '<p class="note">A paired OBS shows that table of the event you pin, else your live event, and follows your next events. Its dock then has Set up OBS on this PC, the same Add to OBS.</p>'
    + (devices.length ? '<h3>Paired OBS</h3><ul>' + devices.map((d) => '<li class="row"><span class="grow">Table ' + d.stream + ' <span class="note">paired ' + esc(new Date(d.at).toLocaleString()) + '</span></span><button class="danger" data-obs-unpair="' + esc(d.id) + '">Remove</button></li>').join("") + '</ul>' : "")
    + '</section>';
}
/** Binds the parts; mine(answer) redraws with a new GET /me/overlay answer. */
function obsDeskHandlers(t, mine, redraw) {
  obsAddBind(() => obsDeskSources(t));
  const table = document.querySelector("[data-stream-table]");
  if (table) table.onchange = () => { streamTablePicked[t.id] = Number(table.value); redraw(); };
  const form = $("obs-pair");
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    act("POST", T(t.id) + "/stream/pair", { code: form.code.value, stream: Number(form.stream.value) })
      .then(() => api("GET", "/me/overlay")).then(mine, () => {});
  };
  for (const b of document.querySelectorAll("[data-obs-unpair]")) b.onclick = () => {
    if (!confirm("Remove this OBS? Its overlays go blank until it is paired again.")) return;
    act("DELETE", "/me/overlay/devices/" + encodeURIComponent(b.dataset.obsUnpair)).then((answer) => mine({ ...streamMine, devices: answer.devices }), () => {});
  };
}`;
