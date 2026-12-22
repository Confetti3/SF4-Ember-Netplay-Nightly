// The streamer guide (`/desk/qa/streamer`): data only, rendered by shared.ts.
// Labels are copied from locales/en.po (hub.*, tournament.watch.*) and the site source.
import type { Guide } from "./shared.ts";

export const guide: Guide = {
  role: "streamer",
  title: "Streamer guide",
  intro: [
    "A streamer runs one stream table (table 2, 3 or 4) of a tournament. The organizer keeps table 1. You put sets and replays on your table, watch them in the game, and show the table in OBS.",
    "There are two kinds. **Plays too** is an entrant who also plays: their own sets join their table by themselves. **Stream only** does not play: they stream what the organizer or they put on the table, and only they get **Station mode** for an unattended PC.",
    "This guide takes you from getting the role to the end of a set, then lists the tests. Do the walk-through once, then run the tests and mark each one Pass, Fail or Blocked.",
  ],
  access: [
    "You do not sign up for this role. The organizer opens the tournament room in the game, finds your name under **People**, presses it, and chooses **Make streamer: plays too (table N)** or **Make streamer: stream only (table N)**. The button asks you to press again to confirm.",
    "The organizer finds you under **People** only if you are signed up to the event. Anyone else cannot open the room before they have the role, so the organizer adds them on the website: the event's **Stream** tab has **Add a streamer**, which picks from the entrants, the people in the tournament room and the co-organizers, and needs no sign-up. An account the event does not know, such as a station account (a second Discord account for an unattended PC), goes in by Discord user ID under **Add by Discord user ID instead**, as **Streams only**. See test O18 in the [Organizer guide](/desk/qa/organizer).",
    "Nobody sends you a message when you get the role, so ask the organizer to tell you out loud or on Discord.",
    "You need the build 11 test build with Setup done (see the [Player guide](/desk/qa/player), section 1), and OBS on the PC that streams.",
  ],
  time: "60 to 75 minutes",
  people: "an organizer, 2 players, OBS; a second PC for Station mode",
  warnings: [
    {
      title: "The tournament room is for players and staff",
      text: "In build 11 the room is only for players and staff. You count as staff, so you are always in, even if you do not play. A person who is neither is refused.",
    },
    {
      title: "Add to OBS is new",
      text: "Pairing and **Add to OBS** have not been tried on every OBS and browser yet. If a line in its list reads **Failed**, write down the OBS version and the error it shows (test S2). The overlay pages are public, so keep their links private and do not post them.",
    },
    {
      title: "Plates on tables 2 to 4 can show other tables' news",
      text: "The last-result card shows the last result of the whole event, and the queue plate can list sets from other tables after your own. Mark it in your notes when you see it (test S2).",
    },
    {
      title: "No casters or stream address for tables 2 to 4",
      text: "No screen sets a caster name or a stream URL for tables 2 to 4. The Discord **On stream** post for those tables has no watch link. That is known.",
    },
    {
      title: "Replays do not play on their own for a playing streamer",
      text: "A replay on your table plays by itself only in **Station mode**, which stream-only streamers have. If you also play, watch it from the Replays screen by hand and use **Skip** to move the table on.",
    },
    {
      title: "Keep the game open and signed in",
      text: "Your table counts as yours only while your game has read the hub in the last 90 seconds. If you close the game, the organizer sees a card that your table has no streamer and its players read **Waiting for table N**. Nothing moves by itself.",
    },
    {
      title: "Smaller known limits",
      text: "The organizer cannot remove you from a set room you watch. The event card reads **Streamer** with no table number until you have opened the room once; after that it names your table. Controller names here are the Xbox ones (A, X, Y, Left, Right); on another pad use the matching buttons, on a keyboard the arrow keys and Enter.",
    },
  ],
  sections: [
    {
      title: "Get the role",
      steps: [
        "Tell the organizer your Discord name and which kind you want, plays too or stream only.",
        "For plays too you must be signed up to the event and have an Ember ID linked. Stream only needs no entry: give the organizer your Discord user ID and they add you on the website.",
        "Ask the organizer to promote you. They press your row in **People** twice, or add you under **Add a streamer** on the website.",
        "In the game open **Online play**, then **Tournaments**, then the **My matches** tab.",
        "Find the card **Tournament room: <event title>**. Its value reads **Streamer**, and names your table once you have opened the room. Press it to open the room.",
      ],
    },
    {
      title: "Know the room in two minutes",
      intro: "The room has three columns. Move between them with Left and Right.",
      steps: [
        "Left column: **Your set** (only if you play) and **People**.",
        "Middle column: **Stream tables**, **Open sets** and **Replays of this event**.",
        "Right column: **Hub chat**. Press **Say something** to write one line of at most 300 characters. Wait a moment between messages.",
        "In **Stream tables** find **Organizer's table** (table 1) and your own card, marked **Your table**. Each card shows **Now**, **On deck** and **Queue (N)**.",
        "Press your card to open it. Its rows are the queue, **Go now**, **Skip**, **Break between stream sets**, **Copy OBS link**, **Watch this table** and, if you stream only, **Station mode**.",
      ],
    },
    {
      title: "Set up OBS",
      steps: [
        "In OBS open **Docks**, **Custom Browser Docks**. Name it Ember, type the site's address followed by `/overlay/dock` as the URL, and press **Apply**. The dock shows a code such as K7Q-4MD.",
        "Tell the organizer the code. On the desk they type it under **OBS on another PC**, pick your table and press **Pair**. Within a few seconds the dock turns into your table's dock.",
        "In the dock open **Set up OBS on this PC**, type the OBS websocket password (OBS: **Tools**, **WebSocket Server Settings**, **Show Connect Info**) and press **Add to OBS**. Turn the WebSocket server on there first if it is off.",
        "OBS now has the scenes Game, Intermission and Podium with the Ember overlays. Add a Game Capture of the game to Game yourself. Your own scenes stay as they were.",
        "With nothing on the table the plates stay empty. That is normal. **Copy OBS link** on your table card still gives the scoreboard link if you want to add it by hand.",
      ],
    },
    {
      title: "Put a set on your table",
      steps: [
        "In **Open sets** look for a set that is not done. Sets that already have an Ember match show **Show on my stream**.",
        "Press the set. It becomes **Now** on your table and your game starts to watch it.",
        "To watch a set without taking it, press the Fighter button (X on an Xbox pad) on its card.",
        "The organizer may also send sets to your table. They show up in your **Queue (N)**.",
        "While you wait the screen reads **Waiting for the players to open the match room.** Then it reads **Watching <A> vs <B>.**",
      ],
    },
    {
      title: "Run your queue",
      steps: [
        "Open your table card. Each queued item reads: A opens it, Left or Right moves it, Y removes it.",
        "Move an item with Left or Right. Remove one with Y, then confirm on **Remove from table N**.",
        "Press **Skip** to move the table on to the next item.",
        "Set **Break between stream sets** to 30 s, 1 min or 2 min with Left and Right. Off means every set waits for **Go now**.",
        "Press **Go now** to start the held set at once: the set waiting on your table first, else the set on deck. Build 11 lets a streamer do this on their own table. A set the organizer held by hand is the organizer's to start: **Go now** stays lit for it and the site refuses your press.",
        "The other tables are read only for you: you see their items but cannot change them. Only the organizer can use **Move to table N**.",
      ],
    },
    {
      title: "Play a replay on your table",
      steps: [
        "In **Replays of this event** open a replay.",
        "Pick **All games** or one game with Left and Right.",
        "Press **Play on my table**. The table shows **Replay, game N** with the round and players.",
        "Stream only with **Station mode** on: the game plays it by itself. Everyone else: play it by hand from the Replays screen, then press **Skip**.",
      ],
    },
    {
      title: "When a set ends",
      steps: [
        "The table moves to the next item at once. A held set starts after the break, or when you press **Go now**.",
        "If you are watching, your game leaves the finished room and asks for the table's next set.",
        "If the next item is a live set with an Ember match, you watch it. If it is a replay, or there is nothing, the game goes back to the room.",
      ],
    },
    {
      title: "If you also play",
      steps: [
        "Your own sets join your queue by themselves, once each, behind what is already there.",
        "The left column tells you where you stand: **You're 2nd in the queue at table N**, **Your set is next at table N**, or **Your set is on table N now**.",
        "When it is your turn press **Go to my set room**. The game does not try to watch your own set.",
      ],
    },
    {
      title: "Station mode (stream only, one PC alone)",
      intro: "Use a second PC and a second Discord account that the organizer added as a stream-only streamer.",
      steps: [
        "Sign in on that PC with the station account, open the room, and open your table card.",
        "Press **Station mode**. Its value reads On.",
        "Leave Ember running and OBS open on your table's overlay. Hiding Ember is fine.",
        "The PC watches each live set and plays each replay, then moves the table on.",
        "It never starts anything while the PC is in a room or playing or watching a match.",
        "Press **Station mode** again to turn it off. Its value reads Off.",
      ],
    },
    {
      title: "When you are done",
      steps: [
        "Ask the organizer to press **Stop streaming** on your row. Your table goes away and its items go to the end of table 1's queue.",
        "Sets you were already allowed to watch keep playing for you until they end.",
      ],
    },
  ],
  tests: [
    {
      id: "S1",
      title: "Find your role and your table",
      steps: [
        "Have the organizer make you a streamer with **Make streamer: plays too (table N)** or **Make streamer: stream only (table N)**.",
        "In the game open **Online play**, **Tournaments**, **My matches**.",
        "Read the card **Tournament room: <event title>** and open it.",
        "In **Stream tables** find your own card and **Organizer's table**.",
      ],
      pass: "the card reads **Streamer**, with your own table number and never another table's, your own table card is marked **Your table**, table 1 reads **Organizer's table**, and **Open sets** shows **Show on my stream** on sets that have an Ember match. If the card shows a different number than your table, write it down.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S2",
      title: "OBS: pair, Add to OBS, again, right table",
      steps: [
        "Pair your OBS's dock as in Set up OBS, then press **Add to OBS** in the dock.",
        "Press **Add to OBS** a second time.",
        "Put a set on your table and see the plates fill in. Check the Scoreboard, Up next, Bracket and Ticker sources.",
        "With sets on tables 1, 2 and 3, check that your sources show your own table's set.",
        "Open your table card and press **Copy OBS link**; open the link in a private browser window that is not signed in.",
        "Ask the organizer to press **Remove** next to your OBS under **Paired OBS**. Wait 10 seconds.",
        "Note whether the last-result card or the queue plate shows another table's set.",
      ],
      pass: "the first press lists **Added** for the three scenes and the Ember sources, the second press lists only **Already right**, nothing is added twice and your own scenes are unchanged, the plates are transparent and empty when the table is empty and show the set within about 3 seconds, they show only your table, the copied link ends with `/overlay/<event>/scoreboard?stream=<your table>` and opens signed out, and after **Remove** the plates go empty and the dock offers **Pair it again**. Record the OBS version, the browser prompt if any, and any plate that shows another table's news.",
      tags: ["Game", "OBS", "Record"],
    },
    {
      id: "S3",
      title: "Show on my stream, and watch without taking",
      steps: [
        "In **Open sets** press a set that has an Ember match and is not done.",
        "Check your table card and the watch state.",
        "On a different set press the Fighter button (X on an Xbox pad).",
        "Check your table card again.",
      ],
      pass: "the first set becomes **Now** on your table and your game starts to watch it; the second set is watched but your table did not change.",
      tags: ["Game"],
    },
    {
      id: "S4",
      title: "Watch states and refusals",
      steps: [
        "Watch a set whose room is not open yet and read the line.",
        "Let the players open the room and read the line again.",
        "As a plays-too streamer try to watch a set you play in.",
        "If you can, watch a set from a PC that runs a different Ember build.",
      ],
      pass: "the lines read **Waiting for the players to open the match room.**, then **Watching <A> vs <B>.**; your own set reads **You play in this match. Use Play instead.**; the other build reads **The players run a different Ember version. Watching needs the same one.**",
      tags: ["Game", "Pair"],
    },
    {
      id: "S5",
      title: "Your queue: reorder, remove, Skip; other tables are read only",
      steps: [
        "Have the organizer put three items on your table.",
        "Open your table card. Move one item with Left or Right.",
        "Press Y on another item, then confirm on **Remove from table N**.",
        "Press **Skip** with a live set on the table and one queued.",
        "Open another streamer's table card and try to move or remove an item.",
        "Ask the organizer to open a queued, not started set on your table: they should see **Move to table N**. You should not.",
      ],
      pass: "the order changes and the organizer sees it within about 3 seconds, the removed item is gone, **Skip** moves the table to the next item without deciding the skipped set, you cannot change another table, and only the organizer has **Move to table N**.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S6",
      title: "A replay on your table",
      steps: [
        "In **Replays of this event** open a replay with several games.",
        "Pick **Game 2** with Left and Right and press **Play on my table**.",
        "Look at the table card and the overlay.",
        "If you stream only, turn **Station mode** on and see whether it plays. Otherwise play it by hand from the Replays screen and press **Skip**.",
      ],
      pass: "the table shows **Replay, game 2** with the round and players, the overlay shows it as a replay, and the table moves on afterwards. Record what you had to do by hand.",
      tags: ["Game", "OBS", "Record"],
    },
    {
      id: "S7",
      title: "Break, held start, and following the next set",
      steps: [
        "Set **Break between stream sets** to 1 min.",
        "Put two live sets with Ember matches on your table and watch the first.",
        "Let the first set end. Do not press anything.",
        "Watch the players of the second set: they may join and ready but not start.",
        "When the break is over see whether the second set starts and your game follows it.",
        "After a last set with nothing queued see where your game goes.",
      ],
      pass: "the table moves on at once, the second set starts about 60 seconds after the first ends without anyone pressing, your game leaves the finished room and watches the second set by itself, and with nothing left it goes back to the room.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S8",
      title: "Go now with the break Off",
      steps: [
        "Set **Break between stream sets** to Off.",
        "Put two sets on your table. Let the first end.",
        "Confirm the second set waits.",
        "Press **Go now** on your table card.",
      ],
      pass: "the second set waits until you press, and **Go now** starts it at once without an error. If it says only organizers may, mark Fail and copy the message in your note.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S9",
      title: "Station mode: live set, replay, never interrupts, off",
      steps: [
        "Needs a second PC and a stream-only station account (the organizer adds it by Discord ID).",
        "On the station PC open your table card and press **Station mode**. Hide Ember.",
        "Put a live set with an Ember match on the table and wait up to 30 seconds.",
        "Put a replay with all games on the table.",
        "Open a room on the station PC, then put a set on the table.",
        "Close the room. Then press **Station mode** again.",
      ],
      pass: "the PC watches the live set by itself, plays the replay game by game and moves the table on, starts nothing while a room is open, and after you turn it off its value reads Off and nothing more starts. A replay that is not in the archive yet is skipped and the table moves on.",
      tags: ["Game", "Pair", "OBS"],
    },
    {
      id: "S10",
      title: "A playing streamer: own sets, order, going to your own set",
      steps: [
        "Be a plays-too streamer with an open set whose two players are known and not started.",
        "See whether the set joined your queue by itself, and how often.",
        "Have the organizer queue two other sets before it.",
        "Wait until your set is next and read the left column.",
        "Press **Go to my set room**.",
      ],
      pass: "your set joined your queue once and stays behind the others, the organizer can move or remove it and it does not come back, the left column reads **You're 2nd in the queue at table N**, then **Your set is next at table N**, and the game takes you into your set instead of watching it.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S11",
      title: "Close your game: your table has no streamer",
      steps: [
        "Have two sets queued on your table.",
        "Close your game and wait 2 minutes.",
        "Ask the organizer what they see, and ask a player of a queued set what they read.",
        "The organizer presses **Play off stream**.",
        "Open the game again.",
      ],
      pass: "the organizer sees **Table N has no streamer: K sets waiting** with **Play off stream**, the players read **Waiting for table N**, nothing moves by itself, and after **Play off stream** the live sets leave your table and start in their own rooms while its replays stay. Pair with O19.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S12",
      title: "Take a set that is under way or on another table",
      steps: [
        "Have a set playing on the organizer's table 1, or queued there with games already played.",
        "In **Open sets** press **Show on my stream** on it, if the row is offered.",
        "Look at table 1 and at what the two players see. Write down the line the game shows you.",
        "Have the organizer queue a set that has not started on table 1, behind another set, and press **Show on my stream** on that one. The set that is on table 1 right now is refused, started or not.",
      ],
      pass: "the site refuses to take a set that has started on another table, your own table stays as it was and the players are not disturbed, and the set that has not started does move to your table. If it takes the started set, mark Fail and say what the players saw.",
      tags: ["Game", "Pair", "Record"],
    },
    {
      id: "S13",
      title: "Website: Watch button, and the desk is closed to you",
      steps: [
        "Sign in to the site with your streamer account and open the tournament page.",
        "Look at the playable sets. If you play too, look at your own set.",
        "Open a private window that is not signed in and look at the same page.",
        "Open `/desk` while signed in as the streamer.",
      ],
      pass: "when the organizer has watch links on, a **Watch** button shows on playable sets and **Join your match** on your own, the signed-out page shows neither, and `/desk` lets you edit nothing of table 1. If the organizer has watch links off, mark it Blocked.",
      tags: ["Web"],
    },
    {
      id: "S14",
      title: "After Stop streaming",
      steps: [
        "Have a set watched by you running on your table.",
        "The organizer presses **Stop streaming** on your row.",
        "Open the room and your event card.",
        "Wait for the set you were watching to end.",
      ],
      pass: "your table is gone and its items are at the end of table 1's queue, your role reads Player or the card disappears, and the set you were already allowed to watch keeps going until it ends.",
      tags: ["Game", "Pair"],
    },
    {
      id: "S15",
      title: "Both players ready on your table",
      steps: [
        "Keep the event's room open in the game. Put a set on your table and a second one behind it, so the second is held.",
        "Both players of the held set join their match room and press Ready at the table. Wait up to 20 seconds.",
        "Ask the organizer for a set on another table, or on no table, whose players both press Ready.",
      ],
      pass: "the game says **<round>: <player> and <player> are both ready.** once for the set on your table, its line on your table's card ends with **Both ready**, and nothing is said about the set that is not on your table.",
      tags: ["Game", "Pair"],
    },
  ],
};
