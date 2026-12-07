// The staging test guide for organizers (`/desk/qa`): the tests to run, step
// by step with what to expect, ticked off in the browser, and how to report.
// Plain page, no sign-in, so testers can read it before they have access.
export const QA_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ember tournaments QA</title>
<style>
@font-face{font-family:"Inter";font-weight:400;font-display:swap;src:url("/assets/inter-latin-400.woff2") format("woff2")}
@font-face{font-family:"Inter";font-weight:600 800;font-display:swap;src:url("/assets/inter-latin-600.woff2") format("woff2")}
/* VOICE work: a test script organisers follow and tick off
   IDEA a tournament's own life, draft to podium, as the route through the tests
   PICTURE the lifecycle band: each stage with the tests that cover it
   COLOUR Ember: deep brown-black ground, ivory ink, ember orange accent, green done
   TYPE Inter 800 titles + Inter text
   LAYOUT title and ask, lifecycle band full width, then test cards in one column with checkboxes */
:root{color-scheme:light dark;--bg:light-dark(#fbf7f1,#141312);--panel:light-dark(#fff,#1e1b19);--line:light-dark(#e6dccf,#2e2924);--ink:light-dark(#1d1915,#f3ebdd);--muted:light-dark(#6b6157,#b5a99b);--ember:light-dark(#c4561a,#ff8738);--soft:light-dark(#fde7d6,#382d24);--ok:light-dark(#2f7a3a,#a4cea0);--warn:light-dark(#8a5a00,#f1c477)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif;overflow-x:clip}
.band{padding-block:clamp(24px,4vw,48px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
.wrap{max-width:1100px;margin:0 auto}
h1{font-size:clamp(32px,5vw,48px);line-height:1.05;letter-spacing:-.02em;margin:0 0 14px;font-weight:800}
h2{font-size:24px;line-height:1.2;letter-spacing:-.01em;margin:0 0 12px}
h3{font-size:18px;margin:0}
p{margin:0 0 12px;max-width:70ch}
a{color:var(--ember)}
.lead{font-size:18px;color:var(--ink)}
.meta{color:var(--muted);font-size:14px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(13em,1fr));gap:12px;margin-top:20px}
.fact{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.fact b{display:block;font-size:20px}
.fact span{color:var(--muted);font-size:14px}
.life{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:8px}
.stage{background:var(--panel);border:1px solid var(--line);border-top:4px solid var(--ember);border-radius:8px;padding:12px}
.stage h3{font-size:15px}
.stage ul{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.stage a{font-size:14px;text-decoration:none;background:var(--soft);border-radius:6px;padding:3px 8px;display:block;color:var(--ink)}
.stage a.done{color:var(--ok);text-decoration:line-through}
@media(max-width:820px){.life{grid-template-columns:repeat(2,minmax(0,1fr))}}
.progress{display:flex;align-items:center;gap:12px;margin-top:16px;font-size:14px;color:var(--muted)}
.bar{flex:1;height:8px;background:var(--line);border-radius:4px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--ok)}
.test{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px 20px;margin-bottom:16px}
.test header{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:8px}
.test header h3{font-size:20px;flex:1 1 260px}
.tag{font-size:13px;font-weight:600;border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--muted);white-space:nowrap}
.tag.wip{color:var(--warn);border-color:var(--warn)}
.tag.need{color:var(--ember);border-color:var(--ember)}
ol.steps{margin:8px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
ol.steps li{display:grid;grid-template-columns:28px minmax(0,1fr);gap:10px;align-items:start}
ol.steps input{width:22px;height:22px;margin:2px 0 0;accent-color:var(--ember)}
ol.steps em{display:block;font-style:normal;color:var(--muted);font-size:15px}
ol.steps li.on label{color:var(--muted)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
@media(max-width:760px){.two{grid-template-columns:minmax(0,1fr)}}
.box{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px 20px}
.box ul{margin:0;padding-left:20px}
.box li{margin-bottom:6px}
pre{background:var(--soft);border-radius:8px;padding:12px;font:14px/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 0}
button{font:600 15px Inter,sans-serif;min-height:44px;padding:8px 16px;border-radius:8px;border:1px solid var(--ember);background:transparent;color:var(--ink);cursor:pointer}
button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid var(--ember);outline-offset:2px}
</style>
</head>
<body>

<section class="band"><div class="wrap">
<p class="meta"><a href="/desk">← Desk</a> · Staging test · December 2026</p>
<h1>Ember tournaments: QA with organisers</h1>
<p class="lead">Run a few test events on the staging site the way you would run real ones, tick each step below, and tell us every place where it surprised you, slowed you down or went wrong.</p>
<p>Nothing here reaches the real Ember site or the main Discord. Test data may be wiped between test rounds.</p>
<div class="facts">
<div class="fact"><b>brackets.ember.fraccie.be</b><span>the staging site; the desk is at /desk</span></div>
<div class="fact"><b>60 to 90 minutes</b><span>for tests 1 to 6; the rest when you have players</span></div>
<div class="fact"><b>2 to 4 people</b><span>one organiser plus players; tests 1 to 3 work alone</span></div>
</div>
<div class="progress"><span id="count">0 of 0 steps done</span><div class="bar"><i id="fill"></i></div><button type="button" id="reset">Clear my ticks</button></div>
</div></section>

<section class="band" style="padding-top:0"><div class="wrap">
<h2>The tests follow an event's life</h2>
<div class="life" id="life"></div>
</div></section>

<section class="band" style="padding-top:0"><div class="wrap two">
<div class="box">
<h2>Before you start</h2>
<ul>
<li><b>Sign in</b> on the staging site with Discord (top right).</li>
<li><b>Get organiser access:</b> ask for an invite code and enter it on the Desk under "Have an invite?", or press "Ask to organize" there and wait for an admin.</li>
<li><b>Helpers for the web tests</b> need only a Discord sign-in on the staging site. Without an Ember link they play as test players: tagged "Test player", and you report their sets by hand on the Desk (Matches, Result). Needs you says they join as test players.</li>
<li><b>Players who will play in the game</b> need the Ember staging test build (sent separately, it does not update itself) and an Ember account linked to Discord: in the game, Online play, Tournaments, Setup, Discord.</li>
<li><b>Discord tests</b> need a channel of your own where you may add a webhook: Server Settings, Integrations, Webhooks, New Webhook, Copy Webhook URL.</li>
<li>Use a computer for the desk; check one or two screens on a phone too.</li>
</ul>
</div>
<div class="box">
<h2>Reporting what you find</h2>
<p>One message per problem in the QA thread on Discord, with a screenshot. Copy this:</p>
<pre>Test and step: (for example 4.3)
What I did:
What I expected:
What happened:
Time (your time zone) and event link:
Computer or phone, browser:</pre>
<p style="margin-top:12px">Also tell us what felt slow or unclear even when it worked. That is the most useful part.</p>
</div>
</div></section>

<section class="band" style="padding-top:0"><div class="wrap" id="tests"></div></section>

<section class="band" style="padding-top:0"><div class="wrap two">
<div class="box">
<h2>Not ready yet, skip these</h2>
<ul>
<li>Captains setting the play order for each team match; teams can be formed, the order comes next.</li>
<li>Friends in the team player search (the spot is there, empty).</li>
<li>Stream overlays for OBS: being built, a separate test later.</li>
<li>Seeding from inside the game and the rules text inside the game.</li>
</ul>
</div>
<div class="box">
<h2>Good to know</h2>
<ul>
<li>Times on the site are your own time zone; other players see theirs.</li>
<li>Once an event is live, its settings and its rules are fixed. Only its Discord channel can still change.</li>
<li>Events under 4 players give no league points.</li>
<li>A weekly series makes its next events by itself within a minute.</li>
</ul>
</div>
</div></section>

<script>
{
const TESTS = [
 { id: 1, stage: "Create", title: "Create a one-off tournament", who: "Organiser alone", steps: [
  ["Open the Desk, press + Create, keep \\"One tournament\\".", "One page with five groups and a Discord preview on the right."],
  ["Name it, pick Double elimination, first to 2, a start time tonight.", "The preview and summary change as you type, with the time in your words."],
  ["Press Save as draft.", "You land on the event page in the desk; it is not announced and not public."],
  ["Back on the Desk, use the Drafts filter.", "Your draft is listed there."],
  ["Create a second one with the same name and press Create and announce.", "It gets its own link (the name with -2) and shows as Planned."] ] },
 { id: 2, stage: "Sign-ups", title: "Sign-ups, check-in and seeding", who: "Organiser plus 2 to 3 players", steps: [
  ["Open sign-ups on the announced event; players open its public link and sign up.", "Each name shows up in Entrants."],
  ["Add one player yourself from the desk.", "They appear too."],
  ["Open check-in. Check one player in yourself; the others check in on the page.", "The Needs you list on the Desk home names whoever has not checked in yet."],
  ["Put the entrants in a seeding order on the Entrants tab.", "The order stays after reloading the page."],
  ["Look at Needs you for anyone without an Ember link.", "They are named before the start, so you can chase them."] ] },
 { id: 3, stage: "Live", title: "Run the bracket", who: "Organiser, players optional", steps: [
  ["Start the event (seeding: your order).", "The bracket appears; first-round sets are open."],
  ["Report one set by hand with a score.", "The winner moves on, the public bracket follows."],
  ["Give one set to a player as a no-show.", "That set closes as a walkover with the reason."],
  ["Disqualify a player.", "Every set left to them becomes a walkover; the feed says why."],
  ["Hold a set, then release it.", "Held sets show in Needs you."],
  ["Try to change the format or the rules text now.", "Refused: they are fixed while the event is live. The Discord channel can still change."],
  ["Finish the bracket.", "The podium shows on the public page and in the feed."] ] },
 { id: 4, stage: "Live", title: "Swiss with a top cut", who: "Organiser plus at least 5 players, or added names", steps: [
  ["Create a Swiss event, rounds on auto, then the top 4 in double elimination.", "The preview says Swiss, top 4 double elimination."],
  ["Run the Swiss rounds with an odd number of players.", "One player gets a bye each round, never the same one twice."],
  ["Check the standings after each round.", "Wins, losses and Buchholz shown; a bye does not raise anyone's Buchholz."],
  ["Finish the Swiss rounds.", "The best 4 overall go into the cut, with winners and losers sides named as on a normal bracket."] ] },
 { id: 5, stage: "Series", title: "A weekly series", who: "Organiser alone", steps: [
  ["Create, \\"Weekly or monthly series\\": a day, a time, 4 weeks ahead.", "Lands on the series page; within a minute the calendar fills with 4 events."],
  ["Skip one week, then bring it back.", "Skipped stays skipped (it does not come back by itself); bring back restores it."],
  ["Edit \\"Every event gets\\" (for example first to 3, rules text).", "Events not open yet take the change."],
  ["Pause the series, wait a minute, unpause.", "No new events while paused."] ] },
 { id: 6, stage: "League", title: "A league and season", who: "Organiser, with finished events", steps: [
  ["Create, \\"League and season\\": a name, a season, dates.", "The league page shows the season's progress and empty standings."],
  ["Press Add an event on the league page.", "Create opens with that league's season already picked."],
  ["Finish an event with 4 or more players in the season.", "Points appear in the standings and on the Desk home card."],
  ["Finish one with 3 players.", "It gives no points."],
  ["Adjust a player's points with a reason.", "The table and the adjustments list change."] ] },
 { id: 7, stage: "Sign-ups", title: "A 2v2 team event", who: "Organiser plus 4 players", tag: "Partly ready", steps: [
  ["Create a tournament with 2v2 players, crew battle.", "The summary says 2v2 teams."],
  ["Players sign up alone; one starts a team (name and tag) on the event page.", "They are its captain; the team shows on the event page."],
  ["The captain presses Ask to join beside another player; that player accepts on the event page.", "Discord pings the player asked; once they accept they are in the team, and other teams' requests to them are gone."],
  ["Before the start, open the event on the Desk.", "Needs you lists the players without a team."],
  ["Start the event.", "Teams play; a team short of players drops and the feed says why."],
  ["Finish the event; the captain presses Keep as a standing team on the event page.", "A standing team with the same name, tag and roster appears under the captain's teams; the button is gone."],
  ["Enter that standing team in a new 2v2 event (its Teams tab, Enter a standing team).", "Only the captain is in at first; each member gets a Discord ping and plays only after accepting."] ] },
 { id: 8, stage: "Announce", title: "Discord announcements", who: "Organiser with a test channel", steps: [
  ["Paste your channel's webhook into an event's Rules and Discord group.", "The summary says it also posts in your channel."],
  ["Announce an event starting in about 40 minutes.", "Your channel gets the announcement with the time shown in each reader's own time."],
  ["Wait until 30 minutes before the start.", "A reminder arrives."],
  ["Start it and play or report a set.", "Sets going live and results are posted; players are pinged when their set is called."] ] },
 { id: 9, stage: "Live", title: "Play the sets in the game", who: "2 players with the test build", tag: "Next round, skip for now", steps: [
  ["Both players start Ember (test build) and sign in.", "Their set shows as theirs in the game's tournament screen."],
  ["Play the set to the end.", "The result arrives on the site by itself, with the score."],
  ["Disconnect one player in the middle of a game once.", "Tell us exactly what you saw on both sides and on the site."] ] },
 { id: 10, stage: "Finished", title: "Phone and first impressions", who: "Anyone", steps: [
  ["Open the public event page and the Desk home on a phone.", "Readable, nothing cut off, buttons easy to hit."],
  ["Tell us the one thing you would change first.", "Any answer counts."] ] },
];
const STAGES = ["Create", "Announce", "Sign-ups", "Live", "Series", "League", "Finished"].filter(s => TESTS.some(t => t.stage === s)).slice(0, 7);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
let ticks = {};
try { ticks = JSON.parse(localStorage.getItem("ember-qa") || "{}"); } catch (e) { ticks = {}; }
const save = () => { try { localStorage.setItem("ember-qa", JSON.stringify(ticks)); } catch (e) {} };
const $ = (id) => document.getElementById(id);
$("tests").innerHTML = TESTS.map((t) => '<article class="test" id="test-' + t.id + '"><header><h3>' + t.id + '. ' + esc(t.title) + '</h3><span class="tag">' + esc(t.who) + '</span>' + (t.tag ? '<span class="tag ' + (t.tag.startsWith("Needs") ? "need" : "wip") + '">' + esc(t.tag) + '</span>' : "") + '</header><ol class="steps">'
  + t.steps.map(([step, expect], i) => { const key = t.id + "." + (i + 1); return '<li' + (ticks[key] ? ' class="on"' : "") + '><input type="checkbox" id="s' + key.replace(".", "-") + '" data-k="' + key + '"' + (ticks[key] ? " checked" : "") + '><label for="s' + key.replace(".", "-") + '"><b>' + key + '</b> ' + esc(step) + '<em>Expect: ' + esc(expect) + '</em></label></li>'; }).join("") + '</ol></article>').join("");
const total = TESTS.reduce((n, t) => n + t.steps.length, 0);
function paint() {
  const done = Object.values(ticks).filter(Boolean).length;
  $("count").textContent = done + " of " + total + " steps done";
  $("fill").style.width = (100 * done / total).toFixed(1) + "%";
  $("life").innerHTML = STAGES.map((s) => '<div class="stage"><h3>' + s + '</h3><ul>' + TESTS.filter((t) => t.stage === s).map((t) => { const all = t.steps.every((_, i) => ticks[t.id + "." + (i + 1)]); return '<li><a href="#test-' + t.id + '"' + (all ? ' class="done"' : "") + '>' + t.id + '. ' + esc(t.title) + '</a></li>'; }).join("") + '</ul></div>').join("");
}
$("tests").addEventListener("change", (e) => { const k = e.target.dataset.k; if (!k) return; ticks[k] = e.target.checked; e.target.closest("li").classList.toggle("on", e.target.checked); save(); paint(); });
$("reset").onclick = () => { ticks = {}; save(); for (const box of document.querySelectorAll("input[data-k]")) { box.checked = false; box.closest("li").classList.remove("on"); } paint(); };
paint();
}
</script>

</body>
</html>
`;
