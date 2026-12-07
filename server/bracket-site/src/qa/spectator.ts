// The spectator guide (`/desk/qa/spectator`): data only, rendered by shared.ts.
// PLACEHOLDER: one example section and one example test show the shape; replace
// them with the real ones and drop the `placeholder` flags (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "spectator",
  title: "Spectator guide",
  intro: ["PLACEHOLDER: who a spectator is and what this guide covers."],
  access: ["PLACEHOLDER: No role is needed: anyone can follow an event."],
  time: "20 minutes",
  people: "alone, no game needed",
  warnings: [{ title: "PLACEHOLDER warning", text: "A box for a limit of this build that touches this role. Use **bold** for a button name." }],
  sections: [
    {
      title: "PLACEHOLDER: an example section",
      intro: "One line about the section, optional.",
      steps: ["Open the page and press **Spectator**.", "A second step, with a [link](/desk/qa)."],
      placeholder: true,
    },
  ],
  tests: [
    {
      id: "V1",
      title: "PLACEHOLDER: Follow an event on the site.",
      steps: ["Open the event page.", "Look at the result."],
      pass: "the example result is shown.",
      tags: ["Web"],
      placeholder: true,
    },
  ],
  placeholder: true,
};
