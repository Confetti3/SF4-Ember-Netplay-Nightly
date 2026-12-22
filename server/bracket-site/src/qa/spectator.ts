// The spectator guide (`/desk/qa/spectator`): data only, rendered by shared.ts.
// Labels are quoted from the site source (page.ts, page-matches.ts,
// group-page.ts) and locales/en.po.
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "spectator",
  title: "Spectator guide",
  intro: [
    "A spectator follows a tournament without playing in it. There is nothing to sign up for. You use the event's page on the website, the Discord channel and the stream.",
    "This guide checks that an outsider can follow an event, that nothing private leaks to them, and that the game explains itself when it has nothing to show. It has 14 tests.",
    "Build 11 decides the rules for the tournament room: it is for players and staff only. Watching a set in the game is off for outsiders in this test. You follow on the site, in Discord and on the stream.",
  ],
  access: [
    "No role is needed. Open the event's link from Discord or from the site's home page. You do not have to sign in to read.",
    "A player who is already out of the event also uses this guide. Out players keep the tournament room and its chat until the event ends, so they test the Player guide for that.",
    "For the game tests you need the test build with an Ember ID and Discord linked. For the Discord tests you need to be in the test Discord server.",
  ],
  time: "20 minutes",
  people: "alone, no game needed",
  warnings: [
    {
      title: "You cannot watch a set in the game",
      text: "Outsiders may not watch sets in the game in this test. The stream is the way to watch. The stream link is only on the Discord **On stream** post, with its **Watch** button, and only if the organizer set a stream address. The event page does not show it.",
    },
    {
      title: "The tournament room is closed to you",
      text: "The tournament room is for the event's players and staff. If you are not one of them, the game shows no **Tournament room** row for the event. Test V11 asks you to write down what you see.",
    },
    {
      title: "Do not press Sign up",
      text: "**Sign up** on the site and on Discord panels puts you in the bracket as a player. Only press it if you want to play. Not every event is open for sign-ups.",
    },
    {
      title: "Only the match players get a message",
      text: "Called, ready and done messages on Discord go to the two players of a set only. You get no direct message and no ping.",
    },
    {
      title: "Other formats are web only",
      text: "Swiss, round robin, series, season and team pages work on the site, but the game shows only single and double elimination. Tests on those pages are tagged Later.",
    },
    {
      title: "The page is public",
      text: "The bracket, results and overlay pages are public by design. They can carry player names. Do not send a private match link to anyone.",
    },
  ],
  sections: [
    {
      title: "What you can do",
      steps: [
        "Follow the event on the website. It needs no sign-in.",
        "Follow it in the Discord channel.",
        "Watch the stream when the organizer has one.",
        "After the event, read the results and download replays.",
      ],
    },
    {
      title: "Before the event",
      steps: [
        "Open the event link from Discord, or open the site's home page. Events are grouped as **Live now**, **Open for sign-ups**, **Coming up** and **Results**, and there is a group **Leagues and series** when the site has any. **Leagues** in the top bar lists them all.",
        "Press the event. Read the state tag: Planned, Sign-ups open, Check-in, Live, Finished or Cancelled.",
        "Read the facts: when it starts (in your time zone), the format, how many sets are first to, and the number of players.",
        "Read the **Rules** box if the organizer wrote one.",
        "Look at the panel **Your spot**. Before the event it says **Sign-ups open soon** or **Join this tournament**. Leave it alone unless you want to play.",
      ],
    },
    {
      title: "Follow it live on the site",
      steps: [
        "Open the event page while it is live. The panel **Your spot** says to follow the bracket below.",
        "Read **Now and next**. Each set has a tag: **Playing**, **Held** or **Up next**. You get no button on a set.",
        "Read the **Bracket**. Each set is a card with two players and scores. The winner row is marked. W, NS, DQ, WD and FF mark a walkover, no-show, disqualification, withdrawal and forfeit.",
        "For double elimination read both **Winners bracket** and **Losers bracket**.",
        "Read **Latest**, the last ten news items, newest first.",
        "The page reloads by itself every 30 seconds while the event is live, and the bracket header says **Updates every 30 seconds**. Reload by hand if you want it sooner.",
      ],
    },
    {
      title: "Follow it in Discord",
      steps: [
        "Open the event's Discord channel. Scroll to the board message. It is edited in place and shows the state, players, **On stream**, **Playing now**, **Up next** and **Latest results**.",
        "Press **Bracket** on the board or on a news post to open the event page.",
        "Read the result posts. Each shows the scores, and a **Replay** button is added later when the replay is saved.",
        "Do not press **Sign up** or **Check in** on the panels.",
      ],
    },
    {
      title: "Watch the stream",
      steps: [
        "Look for an **On stream** post with a **Watch** button in the Discord channel. Press it to open the stream.",
        "If there is no **Watch** button, the organizer has not set a stream address. Ask in the channel.",
      ],
    },
    {
      title: "After the event",
      steps: [
        "Open the event page again. The panel **Your spot** shows the **Champion** and a **See the results** button.",
        "Read the results page: the podium, upsets and **Standings** with every player's path.",
        "Press **See the bracket** to go back.",
        "To keep a replay press **Replay** on a Discord result post. The replay page offers a download of a game or a whole set. In the game open **Replays**, then **Import**.",
      ],
    },
    {
      title: "In the game",
      intro: "Optional. You need an Ember ID with Discord linked, from **Online play**, **Tournaments**, **Setup**.",
      steps: [
        "Open **Online play**, then **Tournaments**. The screen is titled **Tournament matches**. The tabs are **My matches**, **Bracket**, **Organize** and **Setup**.",
        "On **My matches** you see **No matches** and the text that your matches show up when the site assigns them. This is right: you are not a player.",
        "The **Bracket** tab says **No bracket to show**. It lists only events you organize.",
        "**Organize** shows the rows **Ask an Ember admin** and **Invite code**. Leave them.",
        "There is no **Tournament room** row for the event. That row is for the event's players and staff.",
        "**Paste match link** is for a player's own match. You have no link to paste.",
      ],
    },
    {
      title: "If you were a player and are now out",
      steps: [
        "On the event page the panel **Your spot** says **You are out** if you were disqualified or left. If you lost a set you are still listed as a player.",
        "In the game you keep the **Tournament room** row and its chat until the event ends. Test P16 in the [Player guide](/desk/qa/player) covers this.",
      ],
    },
    {
      title: "If something looks wrong",
      steps: [
        "Use the **Fail** or **Blocked** button on the test and write in the note box what you saw.",
        "Name the page, the time and what you pressed. Add the event name.",
        "Do not paste match links, tokens or invite codes in a note.",
      ],
    },
  ],
  tests: [
    {
      id: "V1",
      title: "Home and event page, signed out",
      steps: [
        "Open the site's home page without signing in.",
        "Read the groups **Live now**, **Open for sign-ups**, **Coming up**, **Leagues and series** (when there are any) and **Results**. Press **Leagues** in the top bar and come back.",
        "Press one event.",
        "Read the state tag, the facts, the **Rules** box and the panel **Your spot**.",
      ],
      pass: "the page opens without signing in, an event in draft is not listed, and **Your spot** matches the event's state.",
      tags: ["Web"],
    },
    {
      id: "V2",
      title: "A live event: Now and next, bracket and Latest",
      steps: [
        "Open an event that is live.",
        "Read **Now and next** and check the tags **Playing**, **Held** or **Up next**.",
        "Read the **Bracket** and one finished set.",
        "Read **Latest**. Look for a line about a rematch.",
        "Wait 30 seconds without touching the page.",
      ],
      pass: "the sets in **Now and next** match the bracket, the winner is marked, the page reloads on its own with the **Updates every 30 seconds** note, and you wrote down any rematch line you saw.",
      tags: ["Web", "Record"],
    },
    {
      id: "V3",
      title: "Signed in but not entered: nothing leaks",
      steps: [
        "Sign in to the site with an account that is not entered in the event.",
        "Open the live event page.",
        "Look at every set for a match link or a join button.",
        "Look at the panel **Your spot**.",
      ],
      pass: "you see no join button or match link on any set, and the panel offers **Sign up** only when sign-ups are open.",
      tags: ["Web"],
    },
    {
      id: "V4",
      title: "Swiss, series and season pages",
      steps: [
        "Open a Swiss or round robin event and read **Swiss standings** or **Standings**, and the round list.",
        "Open a series page from its link and read **Next**, **Coming up** and **Past events**.",
        "Open a season page and read its standings.",
      ],
      pass: "each page opens without signing in, and the tables and round lines agree with the sets played.",
      later: true,
      tags: ["Web"],
    },
    {
      id: "V5",
      title: "A finished event: results page",
      steps: [
        "Open a finished event.",
        "Check **Your spot** shows **Champion** and **See the results**.",
        "Press **See the results**.",
        "Read the podium, **Upsets** and **Standings**. Press **See the bracket**.",
      ],
      pass: "the results page shows the podium and standings, and **See the bracket** returns to the event.",
      tags: ["Web"],
    },
    {
      id: "V6",
      title: "Phone",
      steps: [
        "Open an event page on a phone.",
        "Scroll the bracket sideways.",
        "Open the results page of a finished event.",
      ],
      pass: "text can be read, the bracket scrolls, and buttons can be pressed without zooming.",
      tags: ["Web"],
    },
    {
      id: "V7",
      title: "Discord: board and posts, no messages for you",
      steps: [
        "Open the event channel in Discord.",
        "Find the board and read its state, **Playing now** and **Latest results**.",
        "Press **Bracket**.",
        "Read a result post.",
        "Check your Discord messages for any direct message about the event.",
      ],
      pass: "the board is one message that is edited in place, **Bracket** opens the event page, result posts show scores, and you got no direct message and no ping.",
      tags: ["Discord"],
    },
    {
      id: "V8",
      title: "Discord: On stream, Watch and Replay",
      steps: [
        "Find an **On stream** post.",
        "Press **Watch**.",
        "Find a result post for a finished set and look for **Replay**.",
        "Press **Replay** when it is there.",
      ],
      pass: "**Watch** opens the stream, **Replay** opens a download page after the set is archived, and if the organizer set no stream there is no **Watch** button.",
      tags: ["Discord"],
    },
    {
      id: "V9",
      title: "The game as an outsider: what each tab shows",
      steps: [
        "In the game open **Online play**, then **Tournaments**.",
        "Read **My matches**. Press **Refresh**.",
        "Open the **Bracket** tab.",
        "Open the **Organize** tab.",
        "Open the **Setup** tab.",
      ],
      pass: "**My matches** says **No matches** with a line that your matches show up when the site assigns them, **Bracket** says **No bracket to show**, **Organize** shows **Ask an Ember admin**, and **Setup** shows **Ready for tournaments**.",
      tags: ["Game"],
    },
    {
      id: "V10",
      title: "Paste match link: refused",
      steps: [
        "On **My matches** press **Paste match link**.",
        "Paste some plain text, such as a word, and confirm.",
        "Paste the address of the event page and confirm.",
        "Write down each answer, word for word.",
      ],
      pass: "the game does not open a match, the plain text gets the answer **That is not a match link. Copy it again from the tournament site.**, and you wrote down what the event page address gave.",
      tags: ["Game", "Record"],
    },
    {
      id: "V11",
      title: "Try the tournament room as an outsider",
      steps: [
        "While an event is in check-in or live, open **Online play**, **Tournaments** in the game with an account that is not entered and not staff.",
        "Look for a row starting **Tournament room:**.",
        "Press **Refresh** and look again.",
        "Write down any other row, message or error you see about the event.",
      ],
      pass: "no **Tournament room** row is offered for the event, you cannot read its tables, sets or chat, and you wrote down what the game showed instead.",
      tags: ["Game", "Record"],
    },
    {
      id: "V12",
      title: "Replays: download and Import",
      steps: [
        "Press **Replay** on a Discord result post of a finished set.",
        "Download a game or the whole set.",
        "In the game open **Replays**, then **Import**, and choose the file.",
      ],
      pass: "the file downloads and the replay appears in **Replays** and plays.",
      tags: ["Discord", "Game"],
    },
    {
      id: "V13",
      title: "An overlay in a browser tab",
      steps: [
        "Ask the organizer for an overlay address of a live event, or open one from the Stream tab on the desk.",
        "Open it in a normal browser tab.",
        "Wait for the next set to change.",
      ],
      pass: "the overlay shows the live scoreboard and follows the event without a reload.",
      tags: ["Web"],
      later: true,
    },
    {
      id: "V14",
      title: "First impressions",
      steps: [
        "Without help, find the event, find who is playing now and find where to watch.",
        "Write down every moment you were not sure what to do.",
      ],
      pass: "you found all three in under two minutes, or you wrote down where you got stuck.",
      tags: ["Web", "Record"],
    },
  ],
};
