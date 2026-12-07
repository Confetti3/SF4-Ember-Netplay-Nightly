// The phone check-off page of a role (`/desk/qa/<role>/check`): the same tests
// as the guide, one card each, with big Pass / Fail / Blocked buttons, so a
// tester can play on the PC and report on their phone. Public to read; the
// results need the Discord sign-in, which returns to this page.
import { escape } from "../page.ts";
import type { Nav } from "../style.ts";
import { QUEUE_SCRIPT } from "./check-queue.ts";
import { CHECK_SCRIPT } from "./check-script.ts";
import { page, rich, ROLE_INFO, steps, type Guide, type GuideTest, type Registry } from "./shared.ts";

const MARKS = [
  ["pass", "Pass"],
  ["fail", "Fail"],
  ["blocked", "Blocked"],
] as const;

function card(each: GuideTest, signedIn: boolean): string {
  const buttons = MARKS.map(([key, label]) => `<button type="button" class="ck-mark ${key}" data-result="${key}" aria-pressed="false"${signedIn ? "" : " disabled"}>${label}</button>`).join("");
  const tags = (each.tags ?? []).map((tag) => `<span class="tag">${escape(tag)}</span>`).join("");
  return `<article class="panel ck" id="t-${each.id}" data-test="${each.id}" data-later="${each.later ? 1 : 0}">
<header><span class="tag admin qa-id">${each.id}</span>${tags}${each.later ? '<span class="tag planned">Later</span>' : ""}${each.placeholder ? '<span class="tag planned">Placeholder</span>' : ""}</header>
<h2>${escape(each.title)}</h2>
<details class="ck-steps"><summary>Steps (${each.steps.length})</summary>${steps(each.steps)}</details>
<p class="qa-pass"><b>Passes when</b> ${rich(each.pass)}</p>
<div class="ck-buttons" role="group" aria-label="Your result for ${each.id}">${buttons}</div>
<button type="button" class="ghost ck-addnote"${signedIn ? "" : " hidden"}>Add a note</button>
<label class="ck-note" hidden><span class="note">Note (optional): what you saw</span><textarea rows="3" maxlength="1000" aria-label="Note for ${each.id}"${signedIn ? "" : " disabled"}></textarea></label>
<p class="ck-state" role="status" aria-live="polite"><span class="ck-text"></span><button type="button" class="ck-retry primary" hidden>Retry</button><a class="ck-signin button primary" href="" hidden>Sign in again</a><button type="button" class="ghost ck-clear" hidden>Clear my result</button></p>
</article>`;
}

export function renderCheck(guide: Guide, { landing }: Registry, nav: Nav): string {
  const signedIn = !!nav.name;
  const here = `/desk/qa/${guide.role}/check`;
  const signIn = `/signin?back=${encodeURIComponent(here)}`;
  const main = guide.tests.filter((each) => !each.later);
  const later = guide.tests.filter((each) => each.later);
  const body = `<section class="ck-head"><span class="eyebrow">${ROLE_INFO[guide.role].name} check-off · ${escape(landing.build)}</span><h1>${escape(guide.title)}: check-off</h1>
<p class="note">Report here while you play on the PC. Each tap is saved at once. <a href="/desk/qa/${guide.role}">The full guide</a> has the steps in order.</p>
${signedIn ? `<p class="note">Signed in as <b>${escape(nav.name!)}</b>.</p>` : `<a class="button primary ck-big" href="${signIn}">Sign in with Discord to report</a>`}</section>
<div class="ck-sticky"><p class="ck-progress" role="status">${main.length ? `0 of ${main.length} done` : "No tests yet"}</p><div class="ck-bar" aria-hidden="true"><span></span></div><p class="ck-unsaved" role="alert"></p></div>
<p class="ck-load note" role="alert" hidden>Your saved results did not load. <button type="button" class="ghost">Try again</button></p>
<div class="ck-list" role="group" aria-label="Tests">${main.map((each) => card(each, signedIn)).join("")}</div>
${later.length ? `<details class="ck-later"><summary>Later: ${later.length} ${later.length === 1 ? "test" : "tests"} outside round 1 <span class="note ck-later-count"></span></summary><div class="ck-list">${later.map((each) => card(each, signedIn)).join("")}</div></details>` : ""}`;
  const boot = `<script>const CK = ${JSON.stringify({ build: landing.build, signedIn, role: guide.role, here, account: nav.name }).replace(/</g, "\\u003c")};
for (const link of document.querySelectorAll(".ck-signin")) link.href = ${JSON.stringify(signIn)};
${QUEUE_SCRIPT}
${CHECK_SCRIPT}</script>`;
  return page(`${ROLE_INFO[guide.role].name} check-off - Ember`, body, nav, boot, CHECK_STYLE);
}

const CHECK_STYLE = `
[hidden] { display: none !important; }
.qa { max-width: 640px; gap: 14px; } .qa h1 { overflow-wrap: anywhere; }
.ck-head { display: flex; flex-direction: column; gap: 8px; } .ck-head h1 { margin: 0; font-size: 24px; }
.ck-big { min-height: 52px; width: 100%; }
.ck-sticky { position: sticky; top: 0; z-index: 6; background: var(--ink); padding: 8px 0 6px; min-height: 68px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 6px; }
.ck-progress { font-weight: 600; font-size: 17px; } .ck-bar { height: 6px; border-radius: 3px; background: var(--panel-2); overflow: hidden; } .ck-bar span { display: block; height: 100%; width: 0; background: var(--success); transition: width .2s; }
.ck-unsaved { color: var(--error); font-weight: 600; } .ck-unsaved:empty { display: none; }
.ck-list { display: flex; flex-direction: column; gap: 14px; }
.ck { gap: 10px; min-width: 0; } .ck header { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; } .ck h2 { margin: 0; font-size: 17px; line-height: 1.35; overflow-wrap: anywhere; }
.ck-steps summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: var(--ember); font-weight: 600; } .ck-steps[open] summary { margin-bottom: 4px; }
.ck-buttons { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.ck-mark { min-height: 56px; width: 100%; padding: 0 4px; font-size: 16px; font-weight: 600; }
.ck-mark[aria-pressed=true].pass { background: var(--success); border-color: var(--success); color: #10200f; }
.ck-mark[aria-pressed=true].fail { background: var(--error); border-color: var(--error); color: #2a0f0b; }
.ck-mark[aria-pressed=true].blocked { background: var(--pending); border-color: var(--pending); color: #2a1d05; }
.ck-addnote, .ck-clear { min-height: 44px; } .ck-addnote { width: 100%; } .ck-note { display: flex; flex-direction: column; gap: 4px; text-align: left; } .ck-note textarea { font-size: 16px; }
.ck-state { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 1.4em; color: var(--muted); } .ck-text { flex: 1 1 auto; overflow-wrap: anywhere; }
.ck.reported { border-color: #4f6b4c; } .ck.unsaved { border-color: var(--pending); } .ck.failed { border-color: var(--error); } .ck.failed .ck-text { color: var(--error); font-weight: 600; }
.ck.reported:not(.unsaved) .ck-text { color: var(--success); }
.ck-retry, .ck-signin { min-height: 48px; padding: 0 18px; }
.ck-later { border: 1px solid var(--line); border-radius: var(--radius); padding: 0 12px 12px; } .ck-later > summary { min-height: 52px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; cursor: pointer; font-weight: 600; } .ck-later[open] > summary { margin-bottom: 8px; }
.ck-load { padding: 10px 12px; border: 1px solid var(--error); border-radius: 8px; }
@media (max-width: 420px) { .ck-mark { font-size: 15px; } }`;
