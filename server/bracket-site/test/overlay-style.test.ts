// The overlay pages' look: small labels stay readable at the smaller sizes a
// producer may pick, and plates keep clear of USF4's HUD and the screen's edges.
import assert from "node:assert/strict";
import { test } from "node:test";

import { OVERLAY_STYLE } from "../src/overlay-style.ts";

/** The declarations of the rule whose selector is exactly `selector`. */
function rule(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(OVERLAY_STYLE);
  assert.ok(found, `no rule ${selector}`);
  return Object.fromEntries(
    found[1]!
      .split(";")
      .map((each) => each.trim())
      .filter(Boolean)
      .map((each) => [each.slice(0, each.indexOf(":")).trim(), each.slice(each.indexOf(":") + 1).trim()]),
  );
}

/** The size a font is drawn at on the stage, the plate scaled by `scale`. */
function drawn(fontSize: string, scale: number): number {
  const px = /^(\d+(?:\.\d+)?)px$/.exec(fontSize);
  if (px) return Number(px[1]) * scale;
  const clamped = /^max\((\d+(?:\.\d+)?)px, calc\((\d+(?:\.\d+)?)px \/ var\(--scale, 1\)\)\)$/.exec(fontSize);
  assert.ok(clamped, `unread font-size ${fontSize}`);
  return Math.max(Number(clamped[1]) * scale, Number(clamped[2]));
}

test("small labels on bracket cards and standings stay readable at every size", () => {
  const smallest: [string, number, number][] = [
    // selector, size at scale 1, the least it may be drawn at
    [".card .tag .chip", 16, 14],
    [".card .seed", 17, 14],
    [".bracket .col h2", 20, 15],
    [".standings th", 20, 15],
  ];
  for (const [selector, full, least] of smallest) {
    const size = rule(selector)["font-size"]!;
    assert.ok(drawn(size, 1) >= full, `${selector} at scale 1: ${size}`);
    for (const scale of [0.5, 0.75, 1, 1.5, 2]) assert.ok(drawn(size, scale) >= least, `${selector} at scale ${scale}: ${drawn(size, scale)}px`);
  }
});

test("the queue stays below USF4's life bars and timer, so it can sit beside a match", () => {
  // Life bars and the timer end at y 201 on a 1080p frame; the portraits at x 219.
  const queue = rule(".queue");
  assert.ok(Number.parseInt(queue.top!, 10) >= 210, `queue top ${queue.top}`);
  assert.equal(queue["transform-origin"], "0 0", "a smaller queue keeps its top left corner");
});

test("safe=1 keeps the scoreboard's strips 2.5% in from the top and bottom edges", () => {
  // 2.5% of 1080 is 27px; a capture or TV that crops that much cuts nothing.
  assert.ok(Number.parseInt(rule(":root.safe .sb")["top"]!, 10) >= 27);
  assert.ok(Number.parseInt(rule(":root.safe .sb-line")["bottom"]!, 10) >= 27);
});

test("the dock's last-update clock is at least 14px", () => {
  const size = rule(".dock .state")["font-size"]!;
  const least = /^max\((\d+)px, [\d.]+em\)$/.exec(size);
  assert.ok(least && Number(least[1]) >= 14, size);
});

test("the VS plate's layout stays on its own panel, so the inline VS of Up next and the dock keeps its names", () => {
  // An unscoped `.vs` rule (a 1320 px grid) once squeezed the names next to the queue's and the dock's inline VS to nothing.
  const unscoped = OVERLAY_STYLE.split("}").map((each) => each.split("{")[0]!.trim()).filter((selector) => /(^|[\s,])\.vs\b(?![-\w])/.test(selector) && !/\.(panel|queue \.who|dock) ?\.vs\b|\.panel\.vs/.test(selector));
  assert.deepEqual(unscoped, []);
  assert.equal(rule(".panel.vs").display, "grid");
});
