// The tester guides' shared shape and page renderer: one template for the
// landing page and the five role guides (`/desk/qa`, `/desk/qa/<role>`), so
// a fact is written once and each role file holds only data. The data files
// are landing.ts and one per role (admin.ts, organizer.ts, streamer.ts,
// player.ts, spectator.ts); results are saved by ../qa-routes.ts.
import { escape } from "../page.ts";
import { foot, head, type Nav } from "../style.ts";
import { phoneBox } from "./phone.ts";
import { QA_SCRIPT } from "./script.ts";

export const ROLES = ["admin", "organizer", "streamer", "player", "spectator"] as const;
export type Role = (typeof ROLES)[number];

/** The letter a role's test ids start with, and the name the pages show. */
export const ROLE_INFO: Record<Role, { letter: string; name: string }> = {
  admin: { letter: "A", name: "Admin" },
  organizer: { letter: "O", name: "Organizer" },
  streamer: { letter: "S", name: "Streamer" },
  player: { letter: "P", name: "Player" },
  spectator: { letter: "V", name: "Spectator" },
};

/** A test id: the role's letter and a number (`P11`). Ids are never reused. */
export const TEST_ID = /^[AOSPV][0-9]{1,3}$/;

export function roleOfTest(id: string): Role | undefined {
  return ROLES.find((role) => ROLE_INFO[role].letter === id[0]);
}

/**
 * Text in the data files is plain, with three marks: `**bold**` for a button
 * or screen name as the game shows it, `code`, and [label](/path or https://...).
 */
export type Text = string;

/** A box the tester should read before they start. */
export interface Warning {
  title: string;
  text: Text;
}

/** A part of the walk-through: numbered by its place in the list, steps numbered inside it. */
export interface GuideSection {
  title: string;
  intro?: Text;
  steps: Text[];
  /** Shown with a "placeholder" tag until the real section replaces it. */
  placeholder?: boolean;
}

/** One test the tester marks pass, fail or blocked. */
export interface GuideTest {
  /** Role letter and number: A1, O12, S3, P7, V2. Never reused, so a removed test leaves a hole. */
  id: string;
  title: string;
  steps: Text[];
  /** What the tester must see to pass it. */
  pass: Text;
  /** Outside round 1: shown, tagged "Later", and still reportable. */
  later?: boolean;
  /** Short labels such as "Web", "Game", "Pair". */
  tags?: string[];
  placeholder?: boolean;
}

/** One role's guide page. */
export interface Guide {
  role: Role;
  title: string;
  /** Paragraphs under the title: who this role is, what the guide covers. */
  intro: Text[];
  /** How a tester gets this role, paragraphs. */
  access: Text[];
  /** About how long the guide takes and with whom, for the landing's card and the page. */
  time: string;
  people: string;
  warnings: Warning[];
  sections: GuideSection[];
  tests: GuideTest[];
  /** True while the guide is a stub: the page says it is being written. */
  placeholder?: boolean;
}

/** The landing page, `/desk/qa`. */
export interface Landing {
  /** The label testers' results carry, such as "1.7.5 Nightly". */
  build: string;
  title: string;
  intro: Text[];
  /** The build to install. Empty `url` or `sha256` shows "not published yet". */
  zip: { url: string; sha256: string; size?: string };
  /** One card per role, in ROLES order. */
  cards: Record<Role, { summary: Text }>;
  /** Numbered steps to install the build. */
  install: Text[];
  /** Numbered steps to set it up the first time. */
  setup: Text[];
  /** Limits of this build every tester should know. */
  limits: Warning[];
  /** How to report: paragraphs. */
  reporting: Text[];
  placeholder?: boolean;
}

/** Text with its marks as HTML. Only http(s) and site paths become links. */
export function rich(text: string): string {
  return escape(text)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/(?!\/))[^\s)]*)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

const paragraphs = (texts: Text[]) => texts.map((text) => `<p>${rich(text)}</p>`).join("");
export const steps = (texts: Text[]) => `<ol class="qa-steps">${texts.map((text) => `<li>${rich(text)}</li>`).join("")}</ol>`;
const warnings = (list: Warning[]) =>
  list.map((each) => `<aside class="qa-warn" role="note"><b>${escape(each.title)}</b><span>${rich(each.text)}</span></aside>`).join("");
const placeholderTag = '<span class="tag planned">Placeholder</span>';
const banner = (what: string) => `<p class="qa-banner" role="note">This ${what} is a placeholder: the real text is being written.</p>`;

const RESULTS = [
  ["pass", "Pass"],
  ["fail", "Fail"],
  ["blocked", "Blocked"],
] as const;

function test(each: GuideTest, signedIn: boolean): string {
  const buttons = RESULTS.map(
    ([key, label]) => `<button type="button" class="qa-mark ${key}" data-result="${key}" aria-pressed="false"${signedIn ? "" : " disabled"}>${label}</button>`,
  ).join("");
  const tags = (each.tags ?? []).map((tag) => `<span class="tag">${escape(tag)}</span>`).join("");
  return `<article class="panel qa-test" id="t-${each.id}" data-test="${each.id}">
<header><span class="tag admin qa-id">${each.id}</span><h3>${escape(each.title)}</h3>${tags}${each.later ? '<span class="tag planned">Later</span>' : ""}${each.placeholder ? placeholderTag : ""}</header>
${steps(each.steps)}
<p class="qa-pass"><b>Passes when</b> ${rich(each.pass)}</p>
<div class="qa-report" role="group" aria-label="Your result for ${each.id}"><span class="qa-buttons">${buttons}</span>
<textarea rows="2" maxlength="1000" placeholder="${signedIn ? "A note (optional): what you saw" : "Sign in to report"}" aria-label="Note for ${each.id}"${signedIn ? "" : " disabled"}></textarea>
<span class="note qa-saved" role="status"></span></div>
</article>`;
}

function roleNav(here: Role | null): string {
  // Links between pages, drawn as the site's tabs: the page shown is underlined.
  const link = (href: string, label: string, on: boolean) => `<a href="${href}"${on ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<nav class="qa-nav tabs" aria-label="Guides">${link("/desk/qa", "Start here", here === null)}${ROLES.map((role) => link(`/desk/qa/${role}`, ROLE_INFO[role].name, here === role)).join("")}</nav>`;
}

/** What the page's script needs: who is looking, the build, and which role (none on the landing). */
function boot(landing: Landing, signedIn: boolean, role: Role | null, tests: Record<string, number>): string {
  return `<script>const QA = ${JSON.stringify({ build: landing.build, signedIn, role, tests }).replace(/</g, "\\u003c")};
${QA_SCRIPT}</script>`;
}

/** The tests each role has, for the landing's counts. */
export interface Registry {
  landing: Landing;
  guides: Record<Role, Guide>;
}

export function renderLanding({ landing, guides }: Registry, nav: Nav, origin?: string): string {
  const totals = Object.fromEntries(ROLES.map((role) => [role, guides[role].tests.length]));
  const zip = landing.zip;
  const download = zip.url ? `<a class="button primary big" href="${escape(zip.url)}">Download ${escape(landing.build)}${zip.size ? ` (${escape(zip.size)})` : ""}</a>` : '<span class="tag planned">The download is not published yet</span>';
  const cards = ROLES.map((role) => {
    const guide = guides[role];
    return `<a class="panel card qa-card" href="/desk/qa/${role}" data-role="${role}"><span class="eyebrow">${ROLE_INFO[role].name}</span><b>${escape(guide.title)}</b><span class="note">${rich(landing.cards[role].summary)}</span>
<span class="note">${escape(guide.time)} · ${escape(guide.people)}</span><span class="qa-count tag" data-count="${role}">${guide.tests.length} tests</span><span class="go">Open guide</span></a>`;
  }).join("");
  const body = `<section class="hero qa-hero"><span class="eyebrow">Tester guide · ${escape(landing.build)}</span><h1>${escape(landing.title)}</h1>${paragraphs(landing.intro)}${landing.placeholder ? banner("page") : ""}</section>
${roleNav(null)}
${phoneBox(origin, null, "", `<p class="note">Or open your role's check-off page directly:</p><p class="actions">${ROLES.map((role) => `<a class="button ghost" href="/desk/qa/${role}/check">${ROLE_INFO[role].name}</a>`).join("")}</p>`)}
<section class="qa-cards" aria-label="Pick your guide">${cards}</section>
<section class="panel"><h2>1. Install the build</h2>${steps(landing.install)}
<p class="qa-zip">${download}</p>
<p class="note">SHA-256: <code class="qa-hash">${zip.sha256 ? escape(zip.sha256) : "not published yet"}</code></p></section>
<section class="panel"><h2>2. Set it up once</h2>${steps(landing.setup)}</section>
${landing.limits.length ? `<section class="qa-limits"><h2>Known limits of this build</h2>${warnings(landing.limits)}</section>` : ""}
<section class="panel"><h2>How to report</h2>${paragraphs(landing.reporting)}
<p class="qa-signin">${nav.name ? `Signed in as <b>${escape(nav.name)}</b>. Your results are on each guide.` : `<a class="button primary" href="/signin?back=${encodeURIComponent("/desk/qa")}">Sign in with Discord</a> to report. The guides are open to everyone.`}</p></section>`;
  return page(`${landing.title} - Ember`, body, nav, boot(landing, !!nav.name, null, totals));
}

export function renderGuide(guide: Guide, { landing }: Registry, nav: Nav, origin?: string): string {
  const signedIn = !!nav.name;
  const tests: Record<string, number> = { [guide.role]: guide.tests.length };
  const body = `<section class="hero qa-hero"><span class="eyebrow">${ROLE_INFO[guide.role].name} guide · ${escape(landing.build)}</span><h1>${escape(guide.title)}</h1>${paragraphs(guide.intro)}
<p class="qa-phone-line"><b>Before you start the game,</b> open the <a href="/desk/qa/${guide.role}/check">check-off page</a> on your phone and report there, so you do not have to switch windows.</p>
<p class="actions"><a class="button" href="/desk/qa/${guide.role}/check">Open the check-off page</a></p>
<p class="note">${escape(guide.time)} · ${escape(guide.people)}</p>${guide.placeholder ? banner("guide") : ""}</section>
${roleNav(guide.role)}
${phoneBox(origin, guide.role, ROLE_INFO[guide.role].name)}
<section class="panel"><h2>How you get this role</h2>${paragraphs(guide.access)}</section>
${guide.warnings.length ? `<section class="qa-limits"><h2>Before you start</h2>${warnings(guide.warnings)}</section>` : ""}
<section aria-labelledby="walk"><h2 id="walk">Walk-through</h2>${guide.sections
    .map(
      (section, n) => `<div class="panel qa-section" id="s-${n + 1}"><h3><span class="step">${n + 1}</span>${escape(section.title)}${section.placeholder ? placeholderTag : ""}</h3>${section.intro ? `<p>${rich(section.intro)}</p>` : ""}${steps(section.steps)}</div>`,
    )
    .join("")}</section>
<section aria-labelledby="tests"><div class="titlebar"><h2 id="tests">Tests</h2><span class="note qa-progress" role="status"></span></div>
<p class="note">${signedIn ? `Mark each test pass, fail or blocked, with a note if it helps. Results are saved to your Discord account for ${escape(landing.build)}.` : `You can read everything without signing in. To report a result, <a href="/signin?back=${encodeURIComponent(`/desk/qa/${guide.role}`)}">sign in with Discord</a>.`}</p>
${guide.tests.map((each) => test(each, signedIn)).join("")}</section>`;
  return page(`${guide.title} - Ember`, body, nav, boot(landing, signedIn, guide.role, tests));
}

/** A page of the tester pages: the shared style and, for a page with its own parts, `style` after it. */
export function page(title: string, body: string, nav: Nav, script: string, style = ""): string {
  return `${head(title, `<style>${QA_STYLE}${style}</style>`, nav)}
<div id="qa" class="qa">${body}</div>
${script}
${foot()}`;
}

const QA_STYLE = `.qa { max-width: 62rem; width: 100%; display: flex; flex-direction: column; gap: 18px; }
.qa-hero { padding: 8px 0; } .qa-hero p { max-width: 70ch; color: var(--muted); }
.qa p, .qa ol { margin: 0; } .qa .panel p { max-width: 72ch; }
.qa-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
.card.qa-card { flex-direction: column; align-items: stretch; justify-content: flex-start; } .qa-card { text-decoration: none; color: var(--ivory); gap: 6px; } .qa-card .go { margin-top: auto; } .qa-card:hover { border-color: var(--ember); color: var(--ivory); } .qa-card b { font-size: 18px; }
.qa-card .tag { align-self: flex-start; margin-top: 4px; }
.qa-steps { padding-left: 24px; display: flex; flex-direction: column; list-style: decimal; } .qa .qa-steps li { padding: 6px 0 6px 4px; border: 0; } .qa-steps li::marker { color: var(--ember); font-weight: 600; }
.qa code { font: 13px ui-monospace, monospace; background: var(--deep); border: 1px solid var(--line); border-radius: 5px; padding: 1px 6px; overflow-wrap: anywhere; }
.qa-limits { display: flex; flex-direction: column; gap: 10px; }
.qa-cards, .qa-limits, .qa > section[aria-labelledby] { background: none; border: 0; border-radius: 0; padding: 0; }
.qa-limits > h2, .qa > section[aria-labelledby] h2 { margin: 6px 0 0; }
.qa-warn { display: flex; flex-direction: column; gap: 2px; padding: 12px 16px; border: 1px solid #6e5a35; border-left: 4px solid var(--pending); border-radius: 8px; background: rgba(241, 196, 119, .06); }
.qa-warn b { color: var(--pending); }
.qa-banner { padding: 10px 14px; border: 1px dashed var(--pending); border-radius: 8px; color: var(--pending); }
.qa-section h3 { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; }
.qa-section .step { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--ember); color: #1b120b; font-size: 14px; }
.qa-test header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } .qa-test header h3 { margin: 0; flex: 1 1 240px; }
.qa-pass { padding: 8px 12px; border-left: 3px solid var(--success); background: rgba(164, 206, 160, .06); }
.qa-report { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px; }
.qa-report textarea { flex: 1 1 260px; width: auto; } .qa-buttons { display: inline-flex; gap: 6px; }
.qa-mark[aria-pressed=true].pass { background: var(--success); border-color: var(--success); color: #10200f; }
.qa-mark[aria-pressed=true].fail { background: var(--error); border-color: var(--error); color: #2a0f0b; }
.qa-mark[aria-pressed=true].blocked { background: var(--pending); border-color: var(--pending); color: #2a1d05; }
.qa-test.reported { border-color: #4f6b4c; }
.qa-saved { flex-basis: 100%; min-height: 1.3em; }
.qa-hash { word-break: break-all; }
.qa-phone-line { color: var(--ivory); padding: 8px 12px; border-left: 3px solid var(--ember); background: var(--ember-glow); }
.qa .qa-phone { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 18px; } .qa-phone-text { flex: 1 1 260px; display: flex; flex-direction: column; gap: 8px; } .qa-phone-text h2 { margin: 0; }
.qa-qr { width: 168px; height: 168px; display: block; border-radius: 6px; } .qa-phone-url { overflow-wrap: anywhere; }
@media (max-width: 480px) { .qa-phone-code { display: none; } }`;
