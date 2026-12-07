// The player guide (`/desk/qa/player`): data only, rendered by shared.ts.
// PLACEHOLDER: one example section and one example test show the shape; replace
// them with the real ones and drop the `placeholder` flags (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "player",
  title: "Player guide",
  intro: ["PLACEHOLDER: who a player is and what this guide covers."],
  access: ["PLACEHOLDER: Sign up on the site or through Discord."],
  time: "30 to 45 minutes",
  people: "in pairs",
  warnings: [{ title: "PLACEHOLDER warning", text: "A box for a limit of this build that touches this role. Use **bold** for a button name." }],
  sections: [
    {
      title: "PLACEHOLDER: an example section",
      intro: "One line about the section, optional.",
      steps: ["Open the page and press **Player**.", "A second step, with a [link](/desk/qa)."],
      placeholder: true,
    },
  ],
  tests: [
    {
      id: "P1",
      title: "PLACEHOLDER: Sign up for a tournament.",
      steps: ["Open the tournament page and press Join.", "Look at the result."],
      pass: "the example result is shown.",
      tags: ["Web"],
      placeholder: true,
    },
  ],
  placeholder: true,
};
