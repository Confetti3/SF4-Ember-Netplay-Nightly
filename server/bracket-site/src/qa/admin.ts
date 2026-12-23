// The admin guide (`/desk/qa/admin`): data only, rendered by shared.ts.
// Labels are quoted from the site source (admin-page.ts, desk.ts) and
// locales/en.po.
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "admin",
  title: "Admin guide",
  intro: [
    "An admin looks after the tournament site while the test runs. You hand out organizer access, answer requests, watch for events that are stuck, and step into another organizer's event when it needs help. Everything you do as an admin is on the website, on the **Admin** page.",
    "You are also an organizer of every event on the site. The difference: when you change someone else's event, the site asks you for a reason and writes it in the admin log. Your own events ask for nothing.",
    "This guide walks through the Admin page once, then lists 15 tests. Build 11 decides who may be in a tournament room: players and staff only. As an admin you count as staff.",
  ],
  access: [
    "An admin is a Discord account named in the site's settings. You cannot add yourself and no button makes you one. If the **Admin** link is missing from the site's top bar after you sign in, ask the person who runs the test to add your Discord ID.",
    "For the tests you need your admin account and one fresh Discord account that is not an organizer yet. A second person who already organizes an event helps for the tests on someone else's event.",
    "Sign in at the site with **Sign in with Discord**, then open `/admin`.",
  ],
  time: "30 minutes",
  people: "one admin and one fresh account",
  warnings: [
    {
      title: "The game has no admin screen",
      text: "Admin work is on the website. In the game, **Online play**, **Tournaments**, **Organize** lists only events that name you as an organizer. As staff you do get a **Tournament room** row on **My matches** for every event in check-in or live, and the room opens for you. Change another organizer's event on the site, through **Open** on the **All tournaments** tab: only the site asks for your reason. A change you make from the game is logged with the reason \"from the game\".",
    },
    {
      title: "Reasons are not shown to organizers",
      text: "The dialogs for a change on someone else's event, and for **Close it**, say that your reason goes in the admin log, which only admins read. Only a score correction shows its reason on the event's feed. Tell the organizer yourself on Discord what you changed and why. Test A9 asks you to check this.",
    },
    {
      title: "Nobody is told automatically",
      text: "A request to organize, a made code, **Make organizer** and **Decline** send no message to anyone. You must open the Admin page to see a request and write to the person on Discord yourself.",
    },
    {
      title: "Official is only a tag",
      text: "**Make official** (under **More** on the event's row) puts an Official tag on the event. In this build it does not change points, titles or awards. Do not promise players anything from it.",
    },
    {
      title: "Close it cannot be undone",
      text: "**Close it** and **Cancel the tournament** cancel the event. A cancelled event is gone from the public list. It is not known whether sets already open in the bridge are ended too, so test A7 and A12 ask you to look.",
    },
    {
      title: "Codes show once",
      text: "An invite code is shown once, when you make it. The list **Codes not used yet** shows only the note you typed in **For**, so always fill it in. **Withdraw** asks for nothing and cannot be taken back. A removed organizer who redeems an unused code gets their access back.",
    },
    {
      title: "The log does not say what changed",
      text: "A change on someone else's event is logged as the method and path only, for example `PUT /state`. Start, Cancel and Reset look the same. The reason you type is the only clue, so write a clear one.",
    },
    {
      title: "Test players and raw IDs",
      text: "Staging may contain entrants named Test player. Their sets are reported by hand and never reach the game. A second admin who has never signed in shows as a number in **Admins:** until they do. Test data may be wiped between rounds.",
    },
    {
      title: "Sign out on a shared computer",
      text: "The site keeps you signed in for 30 days. Use **Sign out** in the top bar when you finish on a computer that is not yours.",
    },
  ],
  sections: [
    {
      title: "Sign in and look around",
      intro: "Do this once before the tests.",
      steps: [
        "Open the site and press **Sign in with Discord**. Use the account that is named as an admin.",
        "Check the top bar now shows **Brackets**, **Leagues**, **Desk** and **Admin**. A non-admin never sees **Admin**.",
        "Press **Admin**. The page is titled Admin and has five tabs: **Overview**, **Organizers**, **All tournaments**, **Admin log** and **Test results**.",
        "Read the line **Admins:** under the title. It names the admins who have signed in.",
        "Open each tab once without pressing anything else.",
      ],
    },
    {
      title: "Hand out organizer access",
      intro: "An organizer is someone who may make and run events. They get access by a one-time code or by asking.",
      steps: [
        "Open the **Organizers** tab. In the box **Invite an organizer**, type the person's Discord name in **For**.",
        "Press **Make a code**. The code appears once with a **Copy** button. Copy it now.",
        "Send the code to the person yourself on Discord. The site does not send it.",
        "The person enters it on the Desk (**Or use an invite**, then **Become an organizer**) or in the game (**Invite code**).",
        "Check the table **Organizers** now lists them, with your name under **Since**. The code is gone from **Codes not used yet**.",
        "If a code goes astray, press **Withdraw** next to it.",
      ],
    },
    {
      title: "Answer requests and remove access",
      steps: [
        "A person who is not an organizer can use **Ask the admins** on the Desk and press **Send request**. The panel **Asking to organize** on your **Organizers** tab then lists them. So does **Needs an admin** on the **Overview** tab, with a **Request** tag and a **Review** button.",
        "Press **Make organizer** to accept, or **Decline** to refuse. Both ask for a reason; for **Make organizer** it is optional. Press **Confirm**.",
        "Write to the person on Discord. They are not told otherwise.",
        "To take access away, press **Remove access** in the **Organizers** table. A reason is required. Their live events keep running, but they can no longer change them, so an admin must finish or close them.",
        "Press **Give access back** to restore a removed organizer. An admin row has no **Remove access** button.",
      ],
    },
    {
      title: "Watch the events",
      steps: [
        "Open **Overview**. The four tiles count organizers, tournaments live, events in sign-ups and events that need an admin.",
        "Read **Needs an admin**. A **Quiet** tag means a live event with nothing happening for over an hour; press **Open** to look. A **Stale** tag means an event still in draft, planned, sign-ups or check-in more than 3 days after its start time; **Close it** cancels it. The empty message is **Nothing waits for an admin.**",
        "Open **All tournaments**. Use the chips All, Live, Sign-ups, Drafts, Finished and Cancelled, the **Organizer** menu and the **Find** box (title or player).",
        "Press **Tournaments** on the **Organizers** tab to see one organizer's events.",
      ],
    },
    {
      title: "Step into someone else's event",
      intro: "Use this when an organizer is away or an event is stuck.",
      steps: [
        "In **All tournaments** press **Open** on an event that is not yours. The Desk opens with a banner: **Not one of your tournaments.**",
        "Use any move on the **Run** tab, for example **Open sign-ups**. The dialog **Why this change?** asks for a reason. Type one and press **Change it**.",
        "Cancel the dialog once and check nothing changed.",
        "In the **Sets** tab, decide a set, then use the correct option on a decided set. The dialog **Correct <round>** asks for both scores and a reason; press **Correct it**. The reason shows on the event's feed.",
        "Reading an event does not write to the admin log. Only changes are logged.",
        "If the event has sets in the game, tell the organizer on Discord what you changed and why.",
      ],
    },
    {
      title: "Official, close and delete",
      steps: [
        "On **All tournaments** press **More** on an event that is not finished, then **Make official**. Reason is optional. An Official tag shows on the desk, the public page and the list.",
        "Press **More**, then **Revoke official**. A reason is required.",
        "Press **Close it** on **Overview**, or **More** then **Close** on **All tournaments** (stale events only), or use **Cancel the tournament** on the **Run** tab of an open event. A reason is required.",
        "A draft of someone else's can be removed with **Delete** on its Desk page. Only drafts show the button.",
      ],
    },
    {
      title: "Read the admin log",
      steps: [
        "Open **Admin log**. Columns are When, Who, What and Why.",
        "Use the **Who** menu (its first option reads **All admins**) and the **What** menu (Everything, Scores, Tournament changes, Organizers, Invites, Requests, Official).",
        "Press **Older** for the next 50 rows. Rows are never changed or removed.",
        "Not in the log: changes on your own events, refused attempts, and reading an event.",
      ],
    },
    {
      title: "You in the game",
      steps: [
        "Open the game. Link your Ember ID and Discord in **Online play**, **Tournaments**, **Setup**. Use **Fix all** if it offers it.",
        "Open the **Organize** tab. In build 11 an admin counts as an organizer in the game, so you should see **New tournament** and not the row **Ask an Ember admin**.",
        "On **Organize** only your own events are listed. For anyone else's, use **Open in browser** or the site.",
        "On **My matches** you have a row **Tournament room: <event title>** for every event in check-in or live, your own or not, and the room opens for you. An account that is neither a player nor staff of the event gets no row and is refused; test V11 in the [Spectator guide](/desk/qa/spectator) covers that.",
      ],
    },
  ],
  tests: [
    {
      id: "A1",
      title: "Sign in as admin; others are refused",
      steps: [
        "Sign in as the admin and open `/admin`.",
        "Check the top bar shows **Admin** and the five tabs load.",
        "Read the line **Admins:**.",
        "Sign out and open `/admin` again.",
        "Sign in with a non-admin account and open `/admin`.",
        "With that account, type `/admin/overview` in the address bar.",
      ],
      pass: "the admin sees the five tabs and a name in **Admins:**, a signed-out visitor sees **Sign in with Discord**, a non-admin sees **Admins only** and **Back to the desk**, and the overview address answers with an error.",
      tags: ["Web"],
    },
    {
      id: "A2",
      title: "Make a code and redeem it on the site",
      steps: [
        "On **Organizers** type `tester one` in **For** and press **Make a code**.",
        "Copy the code. Check it shows once, with a **Copy** button.",
        "Send it to the fresh account.",
        "As the fresh account open the Desk, find **Or use an invite**, enter the code and press **Become an organizer**.",
        "As admin reload **Organizers**.",
        "As the fresh account try the same code again.",
      ],
      pass: "the Desk opens for the new organizer, the **Organizers** table lists them with your name, the code leaves **Codes not used yet**, and the second try is refused.",
      tags: ["Web", "Pair"],
    },
    {
      id: "A3",
      title: "Redeem a code in the game",
      steps: [
        "Make a second code with `tester two` in **For**.",
        "In the game as an account that is not an organizer open **Online play**, **Tournaments**, **Organize**.",
        "Type the code into **Invite code**.",
      ],
      pass: "the game says **Tournament Mode is on for your Ember ID.** and **Organize** then shows **New tournament**.",
      tags: ["Game", "Pair"],
    },
    {
      id: "A4",
      title: "Withdraw a code",
      steps: [
        "Make a third code with `tester three` in **For**.",
        "Press **Withdraw** next to it.",
        "Try to redeem the withdrawn code on the Desk.",
        "Open **Admin log** and look for the withdrawn code.",
      ],
      pass: "the code leaves the list at once, redeeming it fails, and the log has a row for the withdrawn invite.",
      tags: ["Web"],
    },
    {
      id: "A5",
      title: "Answer a request: Make organizer and Decline",
      steps: [
        "As a non-organizer open the Desk, use **Ask the admins**, write a line and press **Send request**.",
        "As admin open **Overview**. Find the **Request** item and the tile that counts what needs an admin.",
        "Press **Review**, then **Make organizer** and **Confirm**.",
        "Repeat with a second account and press **Decline** with a reason.",
        "Note whether either person received any message from the site or the bot.",
      ],
      pass: "the request leaves the list in both cases, the first person can open the Desk as an organizer, the second can send a new request, the log has a row for each, and you wrote down that nobody was told.",
      tags: ["Web", "Record"],
    },
    {
      id: "A6",
      title: "Remove access and give it back",
      steps: [
        "On **Organizers** press **Remove access** for the test organizer with the reason left empty.",
        "Press it again with a reason.",
        "As that organizer open the Desk and try to change their event.",
        "As admin press **Give access back**.",
        "Look at the row of an admin in the table.",
      ],
      pass: "an empty reason is refused, the removed organizer cannot change their event, **Give access back** restores them, the log has both rows, and the admin row has no **Remove access** button.",
      tags: ["Web"],
    },
    {
      id: "A7",
      title: "Overview: Quiet and Stale, and Close it",
      steps: [
        "As an organizer make a draft whose start time is more than 3 days ago.",
        "As admin open **Overview** and find the **Stale** item. A **Quiet** item needs a live event idle for over an hour; look for one and write down if there is none.",
        "Press **Close it** with the reason left empty, then with a reason.",
        "Open the event's public page. If it had a set open in the game, look at that set too.",
      ],
      pass: "a reason is required, the event becomes Cancelled and leaves the public list, the log has a row for it, and you wrote down what an open set did.",
      tags: ["Web", "Record"],
    },
    {
      id: "A8",
      title: "All tournaments: filters and search",
      steps: [
        "Open **All tournaments** and press each chip: All, Live, Sign-ups, Drafts, Finished, Cancelled.",
        "Pick one name in the **Organizer** menu.",
        "Type part of a title, then a player name, in **Find**.",
        "On **Organizers** press **Tournaments** for one organizer.",
      ],
      pass: "each list shows only what its chip, menu or search says, and **Tournaments** opens the list filtered to that organizer.",
      tags: ["Web"],
    },
    {
      id: "A9",
      title: "Someone else's event asks for a reason; your own does not",
      steps: [
        "Press **Open** on another organizer's event.",
        "Check the banner **Not one of your tournaments.**",
        "On the **Run** tab press **Open sign-ups**. When **Why this change?** appears press cancel and check nothing changed.",
        "Press the move again and read the dialog. Type a reason and press **Change it**.",
        "Ask the organizer whether they can see your reason anywhere.",
        "Make your own event and move it.",
        "Open **Admin log**.",
      ],
      pass: "the banner shows, the move waits for a reason, the dialog says the reason goes in the admin log and the organizers do not see it, cancelling changes nothing, the log has a row such as `PUT /state` with your reason, your own event asks for no reason and adds no row, and you wrote down whether the organizer saw the reason anywhere.",
      tags: ["Web", "Pair", "Record"],
    },
    {
      id: "A10",
      title: "Correct a score on someone else's event",
      steps: [
        "On a live event of another organizer decide a set in the **Sets** tab.",
        "Correct it: enter both scores and a reason, then press **Correct it**.",
        "Open the event's public page and read **Latest**.",
        "Open **Admin log**.",
      ],
      pass: "the set shows the new scores, **Latest** shows a corrected line with your reason, and the log has a row for the correction.",
      tags: ["Web"],
    },
    {
      id: "A11",
      title: "Make official and Revoke official",
      steps: [
        "On **All tournaments** press **More** on a draft, then **Make official**, with no reason.",
        "Do the same on a live event with a reason.",
        "Check the Official tag on the Desk, the public page and the list.",
        "Press **More**, then **Revoke official**, with the reason empty, then with a reason.",
        "Look for anything else that changed on the event, such as points or titles.",
      ],
      pass: "the tag appears and goes, revoking needs a reason, the log has rows, and you wrote down that nothing else changed.",
      tags: ["Web", "Record"],
    },
    {
      id: "A12",
      title: "Take over a stuck event; delete a draft",
      steps: [
        "Take a live event whose organizer is away. Press **Open** on it.",
        "Report a set result with a reason.",
        "Move the event on, for example start the next round or finish the bracket, with a reason each time.",
        "Check as a player that the result shows on the event page.",
        "Open someone else's draft and press **Delete** with a reason.",
        "Open **Admin log** and find the deleted draft.",
      ],
      pass: "each step asks for a reason and is logged, players see the result, the draft is gone, and its log row shows the event's number because the title no longer resolves.",
      tags: ["Web", "Pair"],
    },
    {
      id: "A13",
      title: "Admin log: filters and Older",
      steps: [
        "Open **Admin log**.",
        "Pick one option in **Who**, then one in **What**.",
        "If there are more than 50 rows press **Older**.",
        "Try to edit or delete a row.",
      ],
      pass: "the lists narrow to the choice, **Older** shows earlier rows, and rows cannot be edited or removed.",
      tags: ["Web"],
    },
    {
      id: "A14",
      title: "Admin in the game",
      steps: [
        "Sign in to the game with the admin account on a PC where you have never redeemed a code.",
        "Open **Online play**, **Tournaments**, **Organize**.",
        "Press **New tournament** and make a draft, then look at the list.",
        "Look for another organizer's event in the list.",
        "Press **Open in browser** on one row.",
        "While another organizer's event is in check-in or live, open **My matches** and open its **Tournament room** row.",
        "In that room try one change, such as **Hold** on a set, then open **Admin log** on `/admin`.",
      ],
      pass: "**Organize** offers **New tournament** and does not ask for an invite, only your own events are listed there, **Open in browser** opens the site, the room of another organizer's open event opens for you, the change works, and the log has a row for it with the reason \"from the game\".",
      tags: ["Game", "Record"],
    },
    {
      id: "A15",
      title: "Phone",
      steps: [
        "Open `/admin` on a phone and sign in.",
        "Open each tab.",
        "Open a reason dialog, for example **Remove access**, and cancel it.",
        "Scroll the **Organizers** and **All tournaments** tables sideways.",
      ],
      pass: "the tabs and dialogs can be used and the tables can be read by scrolling.",
      tags: ["Web"],
    },
  ],
};
