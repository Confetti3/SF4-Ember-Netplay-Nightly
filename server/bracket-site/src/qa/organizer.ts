// The organizer guide (`/desk/qa/organizer`): data only, rendered by shared.ts.
// PLACEHOLDER: one example section and one example test show the shape; replace
// them with the real ones and drop the `placeholder` flags (the contract is
// /mnt/f/ember-wt/reports/b11/qa-contract.md).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "organizer",
  title: "Organizer guide",
  intro: ["PLACEHOLDER: who a organizer is and what this guide covers."],
  access: ["PLACEHOLDER: Organizers get access from an admin: an invite code or a request."],
  time: "60 to 90 minutes",
  people: "one organizer, 2 or 3 helpers",
  warnings: [{ title: "PLACEHOLDER warning", text: "A box for a limit of this build that touches this role. Use **bold** for a button name." }],
  sections: [
    {
      title: "PLACEHOLDER: an example section",
      intro: "One line about the section, optional.",
      steps: ["Open the page and press **Organizer**.", "A second step, with a [link](/desk/qa)."],
      placeholder: true,
    },
  ],
  tests: [
    {
      id: "O1",
      title: "PLACEHOLDER: Create a draft tournament on the desk.",
      steps: ["Open /desk and press Create.", "Look at the result."],
      pass: "the example result is shown.",
      tags: ["Web"],
      placeholder: true,
    },
  ],
  placeholder: true,
};
