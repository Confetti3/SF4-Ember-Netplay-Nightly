// The admin guide (`/desk/qa/admin`): data only, rendered by shared.ts.
// PLACEHOLDER: one example section and one example test show the shape; replace
// them with the real ones and drop the `placeholder` flags (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "admin",
  title: "Admin guide",
  intro: ["PLACEHOLDER: who a admin is and what this guide covers."],
  access: ["PLACEHOLDER: An admin is named in the site's settings."],
  time: "30 minutes",
  people: "one admin and one fresh account",
  warnings: [{ title: "PLACEHOLDER warning", text: "A box for a limit of this build that touches this role. Use **bold** for a button name." }],
  sections: [
    {
      title: "PLACEHOLDER: an example section",
      intro: "One line about the section, optional.",
      steps: ["Open the page and press **Admin**.", "A second step, with a [link](/desk/qa)."],
      placeholder: true,
    },
  ],
  tests: [
    {
      id: "A1",
      title: "PLACEHOLDER: Open the Admin tab in the site's top bar.",
      steps: ["Open /admin and read the first screen.", "Look at the result."],
      pass: "the example result is shown.",
      tags: ["Web"],
      placeholder: true,
    },
  ],
  placeholder: true,
};
