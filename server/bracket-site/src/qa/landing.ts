// The tester landing page (`/desk/qa`): data only, rendered by shared.ts.
// The zip link, its size and its sha256 are settings (QA_ZIP_URL, QA_ZIP_SHA256,
// QA_ZIP_SIZE, read in main.ts); without them the page says the download is
// not published yet.
import type { Landing } from "./shared.ts";

export const landing: Landing = {
  build: "1.7.5 Nightly",
  title: "Ember tournaments: test with us",
  intro: [
    "This is a test of Ember's tournaments: a website where events are made and run, a Discord bot that calls the players, and Ember 1.7.5 Nightly, which plays the sets. It runs on a test site, apart from the real service. Nothing here counts, and test data may be wiped between rounds.",
    "Pick the guide for your role. Each one has a walk-through and numbered tests. You do not have to do them all: every test you mark helps.",
  ],
  zip: { url: "", sha256: "", size: "" },
  cards: {
    admin: { summary: "Hand out organizer access, watch the events and step into another organizer's event. All on the website." },
    organizer: { summary: "Make an event, take sign-ups, run the bracket and fix what goes wrong. On the web first, then in the game." },
    streamer: { summary: "Run a stream table from the game: its queue, replays, OBS and Station mode." },
    player: { summary: "Sign up, check in, get called and play your sets in Nightly." },
    spectator: { summary: "Follow an event on the site, in Discord and on the stream. No game needed." },
  },
  install: [
    "Download the zip below and compare its SHA-256 with the value on this page. In PowerShell, `Get-FileHash` followed by the file's name prints it.",
    "Unpack it into a new folder of its own. Do not unpack it over your Stable Ember.",
    "Close any other Ember before you start Nightly. The game runs once, so only one Ember can play at a time.",
    "Nightly uses the same Ember ID, settings and replays as Stable on this PC. Did you test with the old **Ember Tournament Test** app? Read [Testing tournaments on Nightly](https://ember.fraccie.be/docs/testing-tournaments-on-nightly) before you remove it.",
    "Both players of a match need this same build, so do not update Ember during a test round. A new round comes with a new zip.",
  ],
  setup: [
    "Start Nightly and open **Online play**, then **Tournaments**. The first time it opens on the **Setup** tab, titled **Ready for tournaments**.",
    "Press **Fix all**. It does **Ember ID**, **Tournament service** and **Discord** in order. Finish the Discord sign-in in the browser, then return to the game.",
    "Wait until the three rows read **Done**.",
    "Sign in on this site with the same Discord account.",
  ],
  limits: [
    {
      title: "The tournament room is for players and staff",
      text: "Only an event's players, its organizers and streamers, and the admins can open its tournament room in the game. Players who are out keep the room and its chat until the event ends. Anyone else is offered no room.",
    },
    {
      title: "No watching from outside",
      text: "People outside an event cannot watch its sets in the game in this test. Follow it on the site, in Discord and on the stream.",
    },
    {
      title: "Single and double elimination in the game",
      text: "Swiss, round robin, team events, series and leagues work on the website only. Their tests are tagged Later.",
    },
    {
      title: "Links open the Ember you started last",
      text: "The links on this site and in its Discord messages are `ember:` links. They open whichever Ember was started last on that PC, so start Nightly once before you use one. If a link opens the wrong Ember or nothing, close the other Ember, start Nightly and use **Paste match link**, then say so in your note.",
    },
    {
      title: "Leaving during a game",
      text: "A player who leaves during a game loses that game. The set goes on and they can rejoin. Leaving between games costs nothing.",
    },
  ],
  reporting: [
    "Sign in with Discord on this page, open your guide, and mark each test **Pass**, **Fail** or **Blocked**. Add a note when something surprised you.",
    "**Blocked** means you could not run the test, for example because you had nobody to pair with. You can change a mark later.",
    "The admins read the results, with your Discord name. Do not put match links, invite codes or webhook URLs in a note.",
  ],
};

/** Names the build's download; throws on anything but an https link with the zip's sha256 (lowercase hex). */
export function setZip(url: string, sha256: string, size: string): void {
  if (!/^https:\/\/[^\s"<>]+$/.test(url)) throw new Error("QA_ZIP_URL is an https link");
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("QA_ZIP_SHA256 is the zip's sha256 in lowercase hex; QA_ZIP_URL needs it");
  landing.zip = { url, sha256, size };
}
