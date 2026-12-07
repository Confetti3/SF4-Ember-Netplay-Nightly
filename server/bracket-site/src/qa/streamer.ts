// The streamer guide (`/desk/qa/streamer`): data only, rendered by shared.ts.
// PLACEHOLDER: one example section and one example test show the shape; replace
// them with the real ones and drop the `placeholder` flags (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "streamer",
  title: "Streamer guide",
  intro: ["PLACEHOLDER: who a streamer is and what this guide covers."],
  access: ["PLACEHOLDER: An organizer adds you as a table streamer."],
  time: "45 minutes",
  people: "an organizer, 2 players, OBS",
  warnings: [{ title: "PLACEHOLDER warning", text: "A box for a limit of this build that touches this role. Use **bold** for a button name." }],
  sections: [
    {
      title: "PLACEHOLDER: an example section",
      intro: "One line about the section, optional.",
      steps: ["Open the page and press **Streamer**.", "A second step, with a [link](/desk/qa)."],
      placeholder: true,
    },
  ],
  tests: [
    {
      id: "S1",
      title: "PLACEHOLDER: Open the stream tables in the hub.",
      steps: ["Open the hub in the game.", "Look at the result."],
      pass: "the example result is shown.",
      tags: ["Web"],
      placeholder: true,
    },
  ],
  placeholder: true,
};
