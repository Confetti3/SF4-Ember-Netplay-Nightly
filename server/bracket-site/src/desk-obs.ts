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
/** Add to OBS and the download, on this PC; table and options: the select and the fold it is drawn with. */
function obsDeskAdd(t, table, options) {
  const query = obsQuery(obsOptions(t));
  return '<section class="panel" id="obs-one-click"><h2>Add to OBS</h2>'
    + '<p>Open OBS on this PC and turn on Tools, WebSocket Server Settings, Enable WebSocket server. Show Connect Info there has the password.</p>'
    + table + obsAddHtml()
    + '<p class="note">Makes the scenes ' + STREAM_SCENES.live + ', ' + STREAM_SCENES.break + ' and ' + STREAM_SCENES.end + ' with the overlays in them. Your own scenes stay as they are, and pressing it again only updates the links.</p>'
    + options
    + '<p class="row"><span class="grow note">OBS not reachable from this browser? Download the scenes, then in OBS: Scene Collection, Import, and switch to it.</span><a class="button ghost" href="' + esc(obsFrom(t) + "/obs-collection.json" + (query ? "?" + query : "")) + '" download>Download for OBS</a></p></section>';
}
/** Pairing an OBS on another PC, and the paired ones; only for an organizer, who has their own links. */
function obsDeskPair(t) {
  if (!streamMine) return "";
  const devices = streamMine.devices || [];
  return '<section class="panel" id="obs-pairing"><h2>OBS on another PC</h2>'
    + '<p class="note">For a streamer or caster, with no link to send. In OBS there: Docks, Custom Browser Docks, add <b>' + esc(location.host) + '/overlay/dock</b>, Apply. The dock shows a code to type here.</p>'
    + '<form id="obs-pair"><div class="row"><label>Code <input name="code" maxlength="8" size="9" placeholder="K7Q-4MD" autocomplete="off" autocapitalize="characters" required></label>' + obsTableSelect(t, streamTable(t), "name", "stream") + '<button>Pair</button></div></form>'
    + '<p class="note">It shows that table of the event on your overlays, and of your next events. Its dock then has its own Add to OBS, under Set up OBS on this PC.</p>'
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
