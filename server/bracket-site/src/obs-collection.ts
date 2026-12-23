// "Download for OBS": an OBS Scene Collection file (Scene Collection, Import)
// with the director's scenes and the Ember Browser Sources filled in, for when
// the page cannot reach OBS. Also the source list Add to OBS writes, on the
// desk and in a paired OBS's dock, so the file and the button always carry the
// same links (`overlay-links.ts`).
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";

import { fail, type Route } from "./http.ts";
import { KEY } from "./overlay-follow.ts";
import { obsOptionsOf, obsScenes, obsSources, STREAM_KINDS, streamKinds, type LinkTarget, type ObsSource } from "./overlay-links.ts";
import type { OverlayContext } from "./overlay-routes.ts";

/** A UUID made from the name, so the same file comes out every time. */
function uuid(name: string): string {
  const h = createHash("sha256").update(`ember-obs ${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** One scene's item: the source at the top left, unscaled. */
const item = (source: string, id: number) => ({
  name: source,
  source_uuid: uuid(source),
  visible: true,
  locked: false,
  rot: 0,
  pos: { x: 0, y: 0 },
  scale: { x: 1, y: 1 },
  align: 5,
  bounds_type: 0,
  bounds_align: 0,
  bounds: { x: 0, y: 0 },
  crop_left: 0,
  crop_top: 0,
  crop_right: 0,
  crop_bottom: 0,
  id,
  group_item_backup: false,
});

/** The Scene Collection: each scene with its sources, the first added at the bottom, and the Browser Sources themselves. */
export function obsCollection(name: string, sources: ObsSource[]): Record<string, unknown> {
  const scenes = obsScenes(sources).map((scene) => {
    const inside = sources.filter((each) => each.scenes.includes(scene));
    return {
      name: scene,
      uuid: uuid(scene),
      id: "scene",
      versioned_id: "scene",
      settings: { custom_size: false, id_counter: inside.length, items: inside.map((each, i) => item(each.name, i + 1)) },
      enabled: true,
      private_settings: {},
    };
  });
  const inputs = sources.map((each) => ({ name: each.name, uuid: uuid(each.name), id: "browser_source", versioned_id: "browser_source", settings: each.settings, enabled: true, private_settings: {} }));
  return {
    name,
    current_scene: scenes[0]?.name ?? "",
    current_program_scene: scenes[0]?.name ?? "",
    scene_order: scenes.map((each) => ({ name: each.name })),
    sources: [...scenes, ...inputs],
    groups: [],
    quick_transitions: [],
    transitions: [],
    saved_projectors: [],
    current_transition: "Fade",
    transition_duration: 300,
    preview_locked: false,
    scaling_enabled: false,
    scaling_level: 0,
    scaling_off_x: 0,
    scaling_off_y: 0,
    modules: {},
  };
}

/** The Browser Sources for a link target: every kind for an organizer's or a paired OBS's key, the format's kinds for one event. */
export function obsSourcesFor(origin: string, target: LinkTarget, format: { format?: string } | null, query: URLSearchParams, keyed: { stream: number | null } | null): ObsSource[] {
  const options = obsOptionsOf((key) => query.get(key));
  // A paired OBS is bound to its table, so its links name none.
  if (keyed?.stream) delete options.stream;
  return obsSources(origin, target, (format ? streamKinds(format) : STREAM_KINDS).map(([kind]) => kind), options);
}

const download = (name: string) => ({ "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" });

export function collectionRoutes(context: OverlayContext): Route[] {
  const { store } = context;
  const origin = (request: IncomingMessage) => context.origin ?? `http://${request.headers.host ?? "localhost"}`;
  const owner = (key: string) => (KEY.test(key) && store.overlayOwner(key)) || fail(404, "no such overlay link");
  return [
    [
      "GET",
      /^\/overlays\/([^/]+)\/obs-collection\.json$/,
      (request, [key], url) => {
        // Public, as the key's overlay links are.
        const keyed = owner(key!);
        const sources = obsSourcesFor(origin(request), { follow: key! }, null, url.searchParams, keyed);
        return [200, obsCollection("Ember overlays", sources), download("ember-obs.json")];
      },
    ],
    [
      "GET",
      /^\/overlays\/([^/]+)\/obs-sources$/,
      (request, [key], url) => {
        // What Add to OBS adds for the key: in a paired OBS's dock, or on the desk for the organizer's own links.
        const keyed = owner(key!);
        return [200, { sources: obsSourcesFor(origin(request), { follow: key! }, null, url.searchParams, keyed) }, { "cache-control": "no-store" }];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/obs-collection\.json$/,
      (request, [id], url) => {
        const t = context.found(id!);
        const sources = obsSourcesFor(origin(request), t.id, t, url.searchParams, null);
        return [200, obsCollection(`Ember ${t.title}`.slice(0, 100), sources), download(`ember-obs-${t.id}.json`)];
      },
    ],
    [
      "GET",
      /^\/tournaments\/([^/]+)\/obs-sources$/,
      (request, [id], url) => {
        // What the desk's Add to OBS adds for this event's own links; public, as they are.
        const t = context.found(id!);
        return [200, { sources: obsSourcesFor(origin(request), t.id, t, url.searchParams, null) }, { "cache-control": "no-store" }];
      },
    ],
  ];
}
