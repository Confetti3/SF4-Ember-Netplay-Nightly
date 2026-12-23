// The player guide (`/desk/qa/player`): data only, rendered by shared.ts.
// Labels are copied from locales/en.po (tm.*, tournament.*, hub.*, room.*) and the site source (page.ts, notifier texts).
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "player",
  title: "Player guide",
  intro: [
    "A player signs up for a tournament on the site or in Discord, checks in, and plays the sets in the game. There is no separate account: you are a player in every event you are signed up to.",
    "This guide takes you from the install to the end of your first set. Then run the tests in pairs and mark each one Pass, Fail or Blocked. Round 1 covers single and double elimination in the game. Other formats are web only and are tested by organizers.",
  ],
  access: [
    "Sign up to the event the organizer tells you about. You need a Discord account, and the same account must be linked to your Ember ID in the test build (section 1).",
    "Two players need two different real Discord accounts, each on its own PC with the test build. A site-only account with no Ember link plays as a Test player: the organizer reports its sets by hand and they never reach the game. If your opponent is tagged Test player, do not wait in the game.",
    "For the Discord messages you must share a server with the Ember bot and allow private messages from server members.",
  ],
  time: "30 to 45 minutes",
  people: "two players and an organizer",
  warnings: [
    {
      title: "The tournament room is for players and staff",
      text: "In build 11 only players and staff can use the tournament room. A person who never signed up gets no **Tournament room** row, and the site refuses to show them the room. Watching a set from outside is off in this test. If you are knocked out, you keep the room and its chat until the event ends. Subs on a team count as players. If you are dropped at the start because you did not check in, you lose the room too.",
    },
    {
      title: "Sign up outside the game",
      text: "There is no sign-up, check-in, forfeit or leave button in the game. Use the event page in a browser, or the buttons in the Discord panel. To connect Discord in the game use **Online play**, **Tournaments**, **Setup**, **Discord**. Other texts may name a different path; report them.",
    },
    {
      title: "Join in Ember opens the test build",
      text: "The test build uses its own `ember-test:` links. **Join in Ember** in Discord and **Join your match** on the site open the test build, not your normal Ember. Your browser may ask once whether to open it; allow it. A running Ember takes any link you press, whichever build it is, and asks you before it acts, so close your normal Ember first. If a link opens nothing or the wrong Ember, use **Play** in **My matches** or **Paste match link**, and record which message or page the link came from.",
    },
    {
      title: "One install per Discord account",
      text: "Linking Discord moves that account's staging link to the test build's Ember ID. If you link the same account in a second install of the test build, the first one loses it. Close your normal Ember first: run one Ember at a time.",
    },
    {
      title: "Ready in Discord is only a signal",
      text: "The Ready check is on. The **I'm ready** button in the Discord message tells the organizers you are here. It does not ready you in the game. You still press **Ready up** on the set screen.",
    },
    {
      title: "Keep Ember open and leave other rooms",
      text: "The in-game call only shows while Ember runs and you are not in another room. If you share no server with the bot, or your private messages are closed, you get no Discord message and the organizer sees you as not reached.",
    },
    {
      title: "Leaving a game",
      text: "If one fighter leaves during a game and the other stays, the one who left loses that game and the set goes on. If both leave, the game counts for nobody and is played again. Leaving between games costs nothing. Build 11 says so on the screen: **Leave room** warns that leaving during a game gives that game to your opponent, or that between games it costs you nothing, and the player who stayed reads that a game the opponent left goes to them. If a screen says something different from this, record the exact text.",
    },
    {
      title: "Your turn on a stream table",
      text: "A set queued on a stream table cannot start before its turn. The set screen says where it stands: **You're next on stream** only when your set is the next one, **Your set is up on stream** when it is on the table, **Your set waits its turn at stream table N** with how many sets are ahead when it is further back, and **Your set's start is held** when the organizer holds it on no table. The line follows the queue within about 5 seconds.",
    },
  ],
  sections: [
    {
      title: "Install and set up (once)",
      steps: [
        "Unpack the test build zip into its own folder and start the Ember Tournament Test shortcut. Close your normal Ember first.",
        "In the game open **Online play**, then **Tournaments**. A fresh install lands on the **Setup** tab, titled **Ready for tournaments**.",
        "Press **Fix all**. It does **Ember ID**, **Tournament service** and **Discord** in order. Finish the Discord sign-in in the browser, then return to the game.",
        "Wait until the three rows read **Done** and the **Discord** row shows your account name.",
      ],
    },
    {
      title: "Sign up",
      intro: "Do this outside the game.",
      steps: [
        "Open the event page the organizer sent you and press **Sign in with Discord**. Use the same account you connected in the game.",
        "Under **Join this tournament** press **Sign up**. The panel then reads **You are signed up**.",
        "Or press **Sign up** in the event's Discord panel. If you have no Ember link yet, the bot answers **Link your Ember ID first** and nothing changes. Link in the game, then press **Sign up** again.",
        "If the event is full, the page reads **It is full**. If it is not open yet, **Sign-ups open soon**.",
      ],
    },
    {
      title: "Check in",
      steps: [
        "When the organizer opens check-in, the page shows **Check in to play**. Press **Check in**, or press **Check in** in the Discord panel.",
        "The page then reads **You are checked in**.",
        "Players who do not check in are dropped when the bracket starts. A new person who arrives during check-in sees **Sign-ups are closed**.",
        "Before the start you can press **Leave** on the page or in Discord. It removes you and you can sign up again.",
      ],
    },
    {
      title: "Before the start",
      steps: [
        "Keep Ember open near the start time.",
        "If you are still not linked at the start, you are left out of the bracket. The feed says no Ember account is linked.",
        "Find yourself on the bracket page.",
      ],
    },
    {
      title: "Get called",
      steps: [
        "When your set is called you get a Discord message **Your set is called** with **Join in Ember**, **I'm ready**, **Problem** and **Bracket**.",
        "In the game a toast reads **A tournament match is ready for you.** with **Play** and **Later**. Home shows **Tournament matches ready to play: 1**.",
        "Open **Online play**, **Tournaments**, **My matches**. Your set is under **Now** with the opponent's name and the round.",
        "Press **I'm ready** in Discord if you want to tell the organizers you are here.",
      ],
    },
    {
      title: "Join your set room",
      steps: [
        "Press **Play** on the set. Or press **Join in Ember** in Discord, or **Join your match** on the event page.",
        "Or copy the link from the message and press **Paste match link**.",
        "The card tells you where you are: **Asking for your set's room**, **Waiting for the room**, **Opening your set's room**, **Joining your set's room**, then **In your set's room**.",
        "**Waiting for the room** means your opponent has not pressed **Play** yet. You can stay on any screen; Ember brings you in.",
        "If it reads **The room did not open**, wait for the retries, then press **Try again**, then tell the organizer. Press **Cancel** to stop waiting.",
      ],
    },
    {
      title: "Wait for a stream table",
      steps: [
        "If your set is queued behind another set on a stream table, the room opens and reads **You're 2nd in the queue at table N** and **You go in by yourself when it's your turn.**",
        "You do not have to press anything. When you reach the front the game takes you into the set room.",
        "If the table has no streamer you read **Waiting for table N**. The organizer decides.",
        "When your set is on deck the set screen reads **You're next on stream**. Stay in the room and ready up. The set starts after the current stream set ends.",
        "Further back it reads **Your set waits its turn at stream table N** and says how many sets are ahead. Once it is on the table it reads **Your set is up on stream**.",
      ],
    },
    {
      title: "Play the set",
      steps: [
        "The set screen shows **P1 · You** and **P2 · Opponent**, the **Set score** and **First to N**.",
        "Pick your fighter with **Change fighter**.",
        "Press **Ready up** for game 1. The game starts when you are both ready.",
        "Play. Each game's result is saved by itself and the score moves.",
        "After each game press **Ready up** again. The connection pane shows **Direct** or **Relayed**.",
        "When the set is over you read **You won the set** or the winner's name. Your next set shows under **My matches**.",
      ],
    },
    {
      title: "If something goes wrong",
      steps: [
        "If the game crashes or you lose the connection, open the game, go to **My matches** and press **Play** again. You come back to the same set.",
        "If your opponent leaves, the screen says they left the room and that a game they left goes to you. Stay in the room: they can rejoin and the set goes on. If they never come back, the organizer decides after about 90 seconds in a game or 3 minutes between games.",
        "If the screen says **Result in review by the organizer**, stay in the room.",
        "Press **Problem** in the Discord message and write what is wrong. The bot answers **Sent to the organizers.**",
        "If it says your Ember version differs from your opponent's, both of you must run the same build.",
      ],
    },
    {
      title: "Give up",
      intro: "This is on the site only, and not for team events.",
      steps: [
        "On the event page press **Forfeit this set** and confirm. Your opponent goes on, the bracket shows FF and you stay in the tournament.",
        "Press **Leave the tournament** and confirm to drop out. Every set you have left goes to your opponent and your results so far stay. The panel then reads **You are out**.",
        "Closing the game does not forfeit.",
      ],
    },
    {
      title: "After your set and after you are out",
      steps: [
        "Your Discord message turns into **Set done**, with a **Bracket** button, and later a **Replay** button for public events.",
        "If you are knocked out you keep the row **Tournament room: <event title>** and can still read and use **Hub chat** until the event ends.",
        "When the event is over the page shows **Champion** and **See the results**. The room row is gone after the event finishes.",
        "Your own set replays are on the Replays screen under the **My matches** filter.",
      ],
    },
  ],
  tests: [
    {
      id: "P1",
      title: "Install and Setup",
      steps: [
        "Unpack the test build and start it with no normal Ember running.",
        "Open **Online play**, then **Tournaments**.",
        "On the **Setup** tab press **Fix all** and finish the Discord sign-in in the browser.",
        "Open **Tournaments** again.",
      ],
      pass: "the first open lands on **Setup**, the rows **Ember ID**, **Tournament service** and **Discord** all read **Done**, **Discord** shows your account, and the next time **Tournaments** opens on **My matches**.",
      tags: ["Game"],
    },
    {
      id: "P2",
      title: "Sign up on the site, and in Discord with no link",
      steps: [
        "Open the event page, press **Sign in with Discord** and press **Sign up**.",
        "With a second account that has no Ember link, press **Sign up** in the Discord panel.",
        "Link that account in the game (**Online play**, **Tournaments**, **Setup**, **Discord**) and press **Sign up** again.",
        "Compare the path the bot or the page names for linking with the menu you actually used.",
      ],
      pass: "the page reads **You are signed up** and you are in the entrants list, the unlinked account gets **Link your Ember ID first** and is not listed, and after linking it is signed up. Record any text that names a menu path that does not exist.",
      tags: ["Web", "Discord", "Game", "Record"],
    },
    {
      id: "P3",
      title: "Full event, and late sign-up during check-in",
      steps: [
        "On an event with a small cap, fill it, then open the page with one more account.",
        "Have the organizer open check-in.",
        "With a new account that has not signed up, open the page during check-in.",
      ],
      pass: "the extra account sees **It is full** and is not added, and during check-in the new account sees **Sign-ups are closed** with no **Sign up** button.",
      tags: ["Web", "Pair"],
    },
    {
      id: "P4",
      title: "Check in, leave before live, and not linked at the start",
      steps: [
        "When check-in is open, check in one player on the page and another in the Discord panel.",
        "Leave one player out of check-in.",
        "Press **Leave** with one signed-up player on the page and with another in Discord, then sign up again.",
        "Sign up an account with no Ember link, do not link it, and have the organizer start the bracket.",
      ],
      pass: "both checked in players read **You are checked in** and the counts change in place, the one who did not check in is dropped at the start, **Leave** removes the player and signing up again works, and the unlinked account is not in the bracket and the feed says no Ember account is linked.",
      tags: ["Web", "Discord", "Pair"],
    },
    {
      id: "P5",
      title: "Getting called",
      steps: [
        "Have the organizer start the event so A plays B.",
        "Both players watch Discord and the game for 30 seconds, on any menu.",
        "Open **Online play**, **Tournaments**, **My matches**.",
      ],
      pass: "both players get the Discord message **Your set is called** with **Join in Ember**, **I'm ready**, **Problem** and **Bracket**, the game shows the toast **A tournament match is ready for you.**, Home reads **Tournament matches ready to play: 1**, and **My matches** lists the set under **Now** with the opponent's name and the round.",
      tags: ["Discord", "Game", "Pair"],
    },
    {
      id: "P6",
      title: "Ways into the set",
      steps: [
        "Press **Join in Ember** in the Discord message.",
        "Press **Join your match** on the event page in a browser.",
        "Copy the link from the Discord message and press **Paste match link** in **My matches**.",
        "Paste a junk text into **Paste match link**.",
        "Press **Play** on the set in **My matches**.",
      ],
      pass: "the Discord button and the site button open the test build (not your normal Ember) and bring you to the set, the copied link contains `scheme=ember-test` and **Paste match link** opens the room with it, a junk text reads **That is not a match link. Copy it again from the tournament site.**, and **Play** works. Record what each way did, including any prompt from the browser.",
      tags: ["Discord", "Web", "Game", "Record"],
    },
    {
      id: "P7",
      title: "Seating, in either order",
      steps: [
        "A presses **Play** first. Read A's card.",
        "B presses **Play** about 30 seconds later.",
        "Repeat with a new set, B first.",
        "While A is on **Waiting for the room**, press **Cancel**, then press **Play** again.",
      ],
      pass: "A reads **Waiting for the room** and can use other menus, then both reach **In your set's room** within about 20 seconds of the second **Play**, in either order; **Cancel** leaves you in no room and **Play** works again.",
      tags: ["Game", "Pair"],
    },
    {
      id: "P8",
      title: "The room does not open",
      steps: [
        "A presses **Play**.",
        "B closes the game or blocks the network during seating.",
        "Watch A's card and the organizer's view.",
        "A presses **Try again** when offered.",
      ],
      pass: "A reads **The room did not open. Trying again (1 of N)**, then **The room did not open** with **Try again**, and after the waiting time the organizer sees the set under Needs you.",
      tags: ["Game", "Pair"],
    },
    {
      id: "P9",
      title: "Set screen, ready, result, set over",
      steps: [
        "Both players are in the set room. Read the steps on the set screen.",
        "Press **Ready up** on one side and look at the other side.",
        "Press **Ready up** on the other side and play game 1 to the end.",
        "Look at the set score, the site bracket and Discord.",
        "Play the set to the end.",
      ],
      pass: "the steps **Found the match room**, **Your opponent joined** and **Tournament service confirmed** tick, the game starts only when both are ready, the score moves after game 1 and reaches the site bracket, you can ready up for game 2 without rejoining, the winner reads **You won the set** and the loser the winner's name, and the Discord messages turn into **Set done**.",
      tags: ["Game", "Web", "Discord", "Pair"],
    },
    {
      id: "P10",
      title: "Leave between games, crash and relaunch",
      steps: [
        "After game 1 B leaves the room and then presses **Play** again.",
        "Another time, A force-closes the game between games and starts it again.",
        "Look at Home and **My matches**.",
      ],
      pass: "B rejoins the same set with the score unchanged and no game lost, and after the relaunch Home shows the match again, **Play** returns to the set, and no second match is made.",
      tags: ["Game", "Pair"],
    },
    {
      id: "P11",
      title: "Leave in a game, both leave, never returns",
      steps: [
        "During game 2 B closes the game or pulls the network. Read both screens and note how long the decision takes.",
        "B rejoins with **Play** and check the score.",
        "In another game both players close the game together.",
        "In a third case B leaves and stays away for 3 minutes.",
      ],
      pass: "A reads that B left, the game goes to A after the decision, B comes back to the new score without the organizer, both leaving makes the game count for nobody and it is played again, and for a player who never returns the organizer sees the set under Needs you after about 90 seconds in a game or 3 minutes between games. The **Leave room** warning during a game says the game goes to your opponent and that you can rejoin; between games it says leaving costs nothing. Record any wording that differs.",
      tags: ["Game", "Pair", "Record"],
    },
    {
      id: "P12",
      title: "Discord Problem and I'm ready",
      steps: [
        "Press **Problem** in the Discord message and write `lag`.",
        "Press **I'm ready** in the Discord message.",
        "Ask the organizer what they see.",
        "Press **Ready up** in the game.",
      ],
      pass: "the bot answers **Sent to the organizers.**, the organizer sees your text and who sent it, **I'm ready** turns into a grey **Ready** and the organizer sees you ready, and the game still needs **Ready up**.",
      tags: ["Discord", "Pair"],
    },
    {
      id: "P13",
      title: "Waiting for a stream table",
      steps: [
        "Have the organizer queue your set on a stream table behind another set.",
        "Open the set link (**Join your match** or **Join in Ember**).",
        "Read the room and your place. Watch the table move up.",
        "Have the organizer queue it third and read the set screen if you are in the set room.",
      ],
      pass: "the room opens and reads **You're 2nd in the queue at table N** and **You go in by yourself when it's your turn.**, and when the table moves up the game takes both players into the set room without a press. A set queued third reads **Your set waits its turn at stream table N** with one set ahead, not **You're next on stream**, and the line changes within about 5 seconds when the queue moves. Record any other wording.",
      tags: ["Game", "Pair", "Record"],
    },
    {
      id: "P14",
      title: "The room: your set, tables, People, chat",
      steps: [
        "Open **Tournament room: <event title>** from **My matches**.",
        "Read **Your set**, **Stream tables**, **Open sets** and **People**.",
        "Press **Say something** and send a line.",
        "Send two lines within 2 seconds, and a line over 300 characters.",
      ],
      pass: "**Your set** shows **Go to my set room** or the line that says where you stand, the tables and **People** can be read but not changed, your message appears in **Hub chat**, the quick second one reads **Slow down: wait a moment before the next message.**, and the long one is refused.",
      tags: ["Game", "Pair"],
    },
    {
      id: "P15",
      title: "Forfeit this set, and Leave the tournament",
      steps: [
        "While your event is live, press **Forfeit this set** on the page and confirm.",
        "Look at the bracket and at your opponent's Discord and game.",
        "Later press **Leave the tournament** and confirm.",
        "Look at the page and your remaining sets.",
      ],
      pass: "the bracket shows FF and your opponent goes on with a Discord note, you stay in the tournament, and after leaving the page reads **You are out**, your remaining sets are walkovers and your earlier results stay. Record what the opponent saw if they were in the room.",
      tags: ["Web", "Discord", "Pair", "Record"],
    },
    {
      id: "P16",
      title: "After you are out: what you keep",
      steps: [
        "Lose a set in a single elimination bracket, or leave the tournament.",
        "In the game open **Online play**, **Tournaments**, **My matches**.",
        "Open **Tournament room: <event title>** and read **Hub chat**.",
        "Send a message.",
        "Finish the event and look at **My matches** again.",
      ],
      pass: "you still see the room row and the room, you can read and write in **Hub chat** until the event ends, and after the event is finished the row is gone. Pair with V11 for the same room as a person who never signed up.",
      tags: ["Game", "Pair"],
    },
    {
      id: "P17",
      title: "Replays and event end",
      steps: [
        "After a set in a public event wait for the Discord message to gain a **Replay** button, up to 6 hours.",
        "Open the Replays screen and use the **My matches** filter.",
        "Repeat in a private event.",
        "When the event ends open the event page.",
      ],
      pass: "a public event's **Set done** message gets a **Replay** button after the archive receives it and the Replays screen lists the set, a private event shows no **Replay** button (record it), and the finished page shows **Champion** and **See the results**.",
      tags: ["Discord", "Game", "Web", "Record"],
    },
    {
      id: "P18",
      title: "Team event",
      steps: [
        "Four accounts sign up for a team event.",
        "One starts a team on the event page with **Start a team** and asks the others.",
        "The others press **Accept**.",
        "At the tie, each captain presses **Send order**.",
        "Play a leg in the game.",
      ],
      pass: "the roster shows the team, players in no team are named as left out at the start, each side sees that its order is in and the other has sent theirs but not the order itself, and the legs show as sets in **My matches** and play like single sets.",
      later: true,
      tags: ["Web", "Game", "Pair"],
    },
    {
      id: "P19",
      title: "Phone, controller only, Steam Deck",
      steps: [
        "On a phone open the event page and use **Sign up**, **Check in**, **Join your match** and **Forfeit this set**.",
        "With only a controller do the steps of P5 to P9.",
        "On a Steam Deck do the same once.",
      ],
      pass: "the page buttons are reachable on the phone without sideways scrolling, and every row and button in the game can be reached and pressed with a controller or on the Deck, with typing needed only for chat.",
      tags: ["Web", "Game"],
    },
    {
      id: "P20",
      title: "Your next step, and your standing team",
      steps: [
        "Sign in and open the home page while your set is ready, while check-in is open, and while someone has asked you to join a team. Read **Your next step** each time and press its button.",
        "Get invited to a standing team, open the team's page from **Your next step** and press **Decline**.",
        "As the captain of a standing team who is not an organizer, open the team's page and press **Manage team**.",
      ],
      pass: "**Your next step** shows the ready set, the open check-in and the team request, each button leads to it, **Decline** removes the invitation, and the captain can manage the team without organizer access.",
      tags: ["Web", "Pair"],
    },
  ],
};
