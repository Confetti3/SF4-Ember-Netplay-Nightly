// The guides as one set, and the pages made from them.
import type { Nav } from "../style.ts";
import { guide as admin } from "./admin.ts";
import { renderCheck } from "./check.ts";
import { landing } from "./landing.ts";
import { guide as organizer } from "./organizer.ts";
import { guide as player } from "./player.ts";
import { renderGuide, renderLanding, ROLES, TEST_ID, roleOfTest, type Guide, type GuideTest, type Registry, type Role } from "./shared.ts";
import { guide as spectator } from "./spectator.ts";
import { guide as streamer } from "./streamer.ts";

export const REGISTRY: Registry = { landing, guides: { admin, organizer, streamer, player, spectator } };

/** The label results carry. */
export const BUILD = landing.build;

/** Every test of every guide, by id. A guide with a bad or repeated id fails the tests, not a request. */
export function allTests(registry: Registry = REGISTRY): Map<string, GuideTest & { role: Role }> {
  const all = new Map<string, GuideTest & { role: Role }>();
  for (const role of ROLES) {
    for (const each of registry.guides[role].tests) {
      if (!TEST_ID.test(each.id) || roleOfTest(each.id) !== role) throw new Error(`${each.id} is not a ${role} test id`);
      if (all.has(each.id)) throw new Error(`test ${each.id} is listed twice`);
      all.set(each.id, { ...each, role });
    }
  }
  return all;
}

export const guideOf = (role: string, registry: Registry = REGISTRY): Guide | undefined => registry.guides[role as Role];

/**
 * The page at `path` (`/desk/qa`, `/desk/qa/<role>` or `/desk/qa/<role>/check`), or undefined for any
 * other path. `origin` is the site's configured origin, for the addresses in the phone boxes.
 */
export function qaPage(path: string, nav: Nav, origin?: string, registry: Registry = REGISTRY): string | undefined {
  if (path === "/desk/qa") return renderLanding(registry, nav, origin);
  const [, role, check] = /^\/desk\/qa\/([a-z]+)(\/check)?$/.exec(path) ?? [];
  const guide = role && (ROLES as readonly string[]).includes(role) ? registry.guides[role as Role] : undefined;
  return guide && (check ? renderCheck(guide, registry, nav) : renderGuide(guide, registry, nav, origin));
}
