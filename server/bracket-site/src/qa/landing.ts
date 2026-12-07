// The tester landing page (`/desk/qa`): data only, rendered by shared.ts.
// PLACEHOLDER texts and an empty zip link and hash: the build's number, link
// and sha256 are filled in when the build is staged (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Landing } from "./shared.ts";

export const landing: Landing = {
  build: "Build 11",
  title: "Ember tournaments: test with us",
  intro: ["PLACEHOLDER: what this test is, that it runs on the staging site and a test build of Ember, and that test data may be wiped."],
  zip: { url: "", sha256: "", size: "" },
  cards: {
    admin: { summary: "PLACEHOLDER: one line about the Admin guide." },
    organizer: { summary: "PLACEHOLDER: one line about the Organizer guide." },
    streamer: { summary: "PLACEHOLDER: one line about the Streamer guide." },
    player: { summary: "PLACEHOLDER: one line about the Player guide." },
    spectator: { summary: "PLACEHOLDER: one line about the Spectator guide." },
  },
  install: ["PLACEHOLDER: unpack the zip to a new folder and check the hash below."],
  setup: ["PLACEHOLDER: open **Online play**, then **Tournaments**, then **Setup**."],
  limits: [{ title: "PLACEHOLDER limit", text: "A limit of this build every tester should know." }],
  reporting: ["Sign in with Discord on this page, open your guide, and mark each test **Pass**, **Fail** or **Blocked**. Add a note when something surprised you."],
  placeholder: true,
};
