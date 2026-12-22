# SF4 Ember Netplay: player guide

Own and install Ultra Street Fighter IV on Steam. Use the complete package on both machines and install the latest Microsoft Visual C++ x86 runtime from https://aka.ms/vc14/vc_redist.x86.exe. An older runtime crashes the game at startup, so the launcher will not start with one; it tells you and offers the download. Under Wine or Proton, Wine's own runtime is accepted. On a Steam Deck, install with the Steam Deck guide (`docs/guides/STEAM_DECK.md` in the source repository) instead of the steps below; the `%APPDATA%\sf4e` folder named here is then inside the game's Proton folder.

## Install and play your first match

1. Extract the complete Ember package into a **new writable folder**. Keep the downloaded ZIP and its `.sha256` file outside that folder. Optionally, double-click `preflight.cmd` to check that every file was extracted completely and unchanged. It changes nothing and is not the updater. It ignores other files you keep in the folder but fails on any stray program file, such as a DLL left from an older version. Keep your old launcher installation separate; upgrading from the legacy launcher is a fresh install. Existing Ember preferences remain under `%APPDATA%\sf4e`.
2. Run `Launcher.exe`. Successful startup goes directly to the game. If the game cannot be found, choose the folder containing `SSFIV.exe` in launch recovery; Ember remembers it for later launches. If Ember is already running, a second start says so instead of opening another copy. On first launch Ember may show Recommended game settings: set Frame Rate to FIXED in the game's Options, because other modes break rollback.

   ![Launch recovery with Choose game folder highlighted](../images/guides/user_netplay/launch-recovery.webp)

   ![Recommended game settings notice on Home](../images/guides/user_netplay/game-settings.webp)

3. At the main menu, Ember opens across the game viewport. Set your player name in Settings > Account > Profile. In Settings > Controls > Controller (or with **Choose gameplay controller** on Home), select **Change controller**, release held buttons, press a button on your controller, then release it. Confirm the displayed gameplay device. **Use keyboard** is an explicit alternative; it asks first, because your controller then stops moving through Ember's menus until you assign it again.

   ![Player and controller settings](../images/guides/user_netplay/player-controller.webp)

   ![Assign controller asking for a button press](../images/guides/user_netplay/assign-controller.webp)

4. The host selects **Online play > Create room**, sets the room name, capacity and default rules, then chooses **Invite**, then **Copy invitation**. **Practice room**, off each time Create opens, makes every game in the room a Practice match for as long as the room is open (see [Training with another player](TRAINING_LAB.md#training-with-another-player)); to play normal matches, close it and create a new room. Send that private invitation through your own messaging app. A guest chooses **Online play > Join room**, selects **Paste invitation**, then **Join room**. While the room opens, the row reads **Stop creating** or **Stop joining**. If it has not opened after about 30 seconds, Ember says so; check your connection, or stop and try again. A room that is still opening is not in recovery and offers no Replace room.

   ![Create room settings](../images/guides/user_netplay/create-room.webp)

   ![Join room with Paste invitation highlighted](../images/guides/user_netplay/join-room.webp)

5. A joined member starts idle. Take an open seat on a table's card, **Play as P1** or **Play as P2**: click it, or move to the card, light it with Left or Right and press A. A full table offers **Join queue** to wait for one, and any table with a player offers **Watch** to reserve a spectator place (**Watch next game** in Table options). While you watch a game, taking a seat elsewhere asks first, since it ends the view. Once watching, **Lock in to watch** in Table options makes the next start wait up to 10 seconds for you if you are still leaving the last game; without it the fighters do not wait and you join the game after. A room has up to 16 members and four independent tables.

   ![An open table's seats on its card: Play as P1 and Play as P2](../images/guides/user_netplay/seat-chooser.webp)

6. Open **Fighter select** on your Profile card (or press X there) to save your fighter, edition, costume, color and Ultra. You can do this before joining a room or while waiting alone; in a room, an Xbox pad's X opens **Change fighter**. P1 chooses the match stage. When P1 picks **Random**, **Random stage pool** under the stage cards lists every stage; Select skips a stage or puts it back, and Random only picks from the stages left in. The pool is P1's own saved setting and at least one stage always stays in. Return to your table and press A on your own card for **Ready up**; it uses your saved selection. Choose **Unready / unlock fighter** (A again) before changing it. B on your own card leaves your seat or queue place at once, asking first only if that would end a set score or hand the seat to a queued player; a running game blocks it and says why, and during a start held for a locked-in spectator B cancels the start instead.

   ![Fighter select](../images/ember-fighter-selection.png)

   ![Costume gallery](../images/ember-costumes.png)

   ![Battle setup with Ready up highlighted](../images/guides/user_netplay/ready-up.webp)

7. The menu hides for loading and gameplay, except that Start or F10 opens it over a Practice game you fight in and over a game you only watch. Each fighter's name shows under their life bar, and a compact, quiet, opaque panel at bottom center shows the score, **Ping**, **Rollback** and **Delay** without covering the action or SF4's meter areas (the **Ember strip** layout puts the names in that panel instead). Ping is the current gameplay round-trip time in milliseconds; unavailable or stale measurements show a dash. Rollback is the largest replay burst during the preceding second and returns to zero when none occur. Delay is the frame delay both fighters use for this match: the higher of the two Ready choices. A spectator's panel has no Ping or Rollback, since a spectator has no network stats or rollback; it shows **Delay** (the delay the table plays at, or **Own** in a room where each player keeps their own), **Behind** (how many frames it is behind the live stream) and **Spectating**. With nothing more urgent on the panel's status line, it also shows the spectator's queue place (**You're up next** or **Queued 2 of 3**) and unread chat. For the first ten seconds of a watched game a line names the keys. Ember opened over a watched game is translucent, so the fight stays visible behind it. **Watched game picture** in Settings > Interface > Watched game sets how the game you watch shows over Ember's menu: **Small** (the default) in a corner you can drag, over an opaque menu, **Large** in the place of the room board's tables, or **None**, dimmed behind a translucent menu. **Picture corner** and **Picture size** place the small picture; with a mouse you can also drag it and its grip. If that picture cannot be made, the menu stays translucent. Settings > Interface > Match HUD changes the panel (see [Match HUD](#match-hud)).

   ![Interface settings with the Match HUD preview](../images/guides/user_netplay/interface.webp)

   ![A real match at the default Split layout: each name under its life bar, and the score, Ping, Rollback and Delay at bottom center](../images/guides/user_netplay/match-hud.webp)

8. After a game, both fighters ready again to play the next one. With no set length the same two fighters keep playing until one of them leaves, and the score counts their wins against each other. A host can give a table a set length of first to 1 through 10 (best of 1 to best of 19) and choose who rotates out when a set ends: winner stays (king of the hill), loser stays, or both rotate. Players who rotate out go to the back of the queue, and only members who joined the queue are seated. When a fighter leaves, the next member in the queue takes that seat.

   ![The table after a game, with Ready for rematch and the score](../images/guides/user_netplay/rematch.webp)

## In a room

To play people you have no invitation from, open **Online play** > **Public rooms**, where **Quick join** finds you a seat. [Public rooms](PUBLIC_ROOMS.md) covers the list, Rankings and Friends.

Queued members watch each game while retaining their queue position; leaving the queue ends that watching when the current game does, unless you choose **Watch next game**. Spectators have no Ready action; while waiting outside a match, they can save a fighter choice for their next turn. **Stop watching** leaves the spectator roster while the fighters continue. During a game, Start or F10 opens Ember over it on the room board at that row; a queued member sees **Leave this game** there instead, which stops watching this game and keeps the queue place. A table can include up to 14 spectators in addition to its two fighters.

**Connection advice:** Battle setup's **Input delay** row shows Auto or the delay you chose, with the recommended delay and the match delay in its detail. **Check connection** is optional and measures datagram round trips for five seconds after setup. Results show Direct or Relayed, RTT percentiles, RTT variation, actual packets sent, replies and missed replies. Relayed means the match goes through a relay server; it still works, and [troubleshooting](TROUBLESHOOTING.md) explains what can make it direct. If this PC cannot send the scheduled workload, the result reports local overload instead of counting unsent packets as network loss. **Checking connection...** shows that a check is running; wait for it to finish before retrying. If it cannot produce a recommendation, choose **Retry connection check** or set a delay manually and Ready. A new profile is on **Auto**: the connection check runs by itself once both seats are filled, once for each opponent, and Ready waits for it to end, for about twelve seconds at most; a check that fails is tried once more. You ready with its recommendation held between one and three frames, or with two frames if it produced none. **Auto style** in Settings > Gameplay > Gameplay defaults, shown while Input delay is Auto, changes that range: **Balanced** (the default) keeps one to three frames, **Responsive** takes one frame less, one to two, for more rollback, and **Smooth** one frame more, one to four, for less rollback. Left and Right choose a delay of your own instead, from one to five (two to five with Lower input lag on), with Auto one step below the lowest; 0 is not offered, since a game below one frame makes every opponent stutter. **Opponent's delay** is the least delay your opponent plays at: Safe, one frame or two when both fighters have Lower input lag on, unless you choose one to five (two to five with Lower input lag on), since less delay mostly makes the other fighter roll back. Select on a chosen delay copies the measured value. Ready locks your own delay for that game, and Unready unlocks it. Both fighters play at the higher of their two Ready delays, each raised to what the other asked, unless the room's **Room input delay** is **Each player's own** (chosen on Create room), where each plays at their own delay and the other side's rollback makes up the difference; Input delay's detail shows that match delay once both seats are filled, and "At least" your own value until your opponent readies. Insufficient samples never block manual Ready. The recommendation follows the median round trip, the ping the check shows: up to 80 ms is one frame, 81 to 150 ms two, 151 to 220 ms three, 221 to 290 ms four, and 291 ms and up five, the most it recommends. If the 95th percentile round trip lands more than one step worse than the median's, the recommendation rises to one step below it. It is an estimate, not a guarantee. After each game Auto follows the ping that game reported instead, up or down, when it gave at least ten seconds of it; a chosen delay stays as chosen. A later route change never alters delay during a fight.

**Invitations:** new copied invitations start with `sf4e3:`; Discord uses `emd2:` secrets within its 128-character limit. Use the same package on both PCs. Invitations identify the room's current authority. A copied invitation stays valid for about a week while the room is open, and stops working when the room closes. Copy a fresh invitation after an authority change; stale references cannot admit new members. Already admitted members can reconnect while their current membership remains valid.

## Discord

**Discord:** keep the Discord desktop app open. Ember shares basic activity, elapsed session time, and room occupancy. A host or guest can invite friends using Discord's interface while the room is unlocked and has space. Accepting an invite starts Ember when needed and waits for the main menu, networking, and your gameplay device. You enter idle and choose a table, queue, or spectator place yourself. If you are already in another room or playing offline, return to the main menu and choose **Switch to invited room**, or **Cancel invitation**. No fight is interrupted.

![A Discord invitation: Cancel invitation or Switch to invited room](../images/guides/user_netplay/discord-invite.webp)

Settings > Account > Connections includes **Show activity** and **Allow invitations**, both initially enabled. Turning off activity also stops advertising invites. These controls do not revoke invitations already shared or change the host's admission policy. Discord receives no room names, player names, fighter selections, stages, scores, or connection metrics. Discord being closed or unavailable does not prevent normal play.

![Settings > Account > Connections](../images/guides/user_netplay/discord-settings.webp)

## Hosting

The room host is separate from the P1 seat. The host can rename the room, lock admission, change capacity, edit rules for a waiting table, and kick members. A kicked peer cannot rejoin that room under another name. The host can cancel an unresolved game after conflicting or missing native result reports; cancellation awards no win and preserves earlier scores. A result counts only when both fighter reports agree. Either fighter can choose **Abandon unresolved game**, and a host who is not playing at that table can **Cancel stuck game** when a finished game never reported its result. That row is available once a game has run for ten minutes without a result; until then it says the game is in progress.

**Host transfer:** the current host can select another member and choose Transfer host. The confirmation starts on Cancel. Normal host departure transfers moderation to the oldest eligible remaining member. Moderation ownership is separate from the technical coordination leader.

**Room recovery:** room actions pause immediately when control becomes unavailable, while a healthy active game keeps its existing gameplay connection. Confirmed results wait for reconciliation, and result deadlines pause during recovery. After 15 seconds, Replace room offers a fresh room with new invitations. It remains unavailable while local gameplay owns its sockets. For incomplete preparation, explicit selection cancels setup and waits for its local connections to close before creating the room. Preferences and local records remain. Recovery continues in the background while you decide. A two-member room cannot recover its old quorum after one member is unexpectedly lost. Larger rooms need their existing voter majority. Replacement never recreates authority for the old room.

## Leaving a room

1. Choose **Leave room** from the room board or your table.
2. Confirm with **Leave room**; the question starts on Cancel.

   ![Leave room confirmation](../images/guides/user_netplay/leave-room.webp)

**Leaving room...** stays visible until the connection closes, and Ember returns to Home. Hiding Ember keeps you in the room. During **Updating room**, wait for the controls to return; Leave remains available.

## Offline

**Offline:** select Play Offline. Native Options contains button mappings and graphics settings. Fighter Select saves the choice used by online matches, including rematches, and shows only options available in your game under the current rules.

## Replays

1. On Home, choose **Replays** and select a replay.

   ![Replays list](../images/guides/user_netplay/replays.webp)

2. Choose **Watch now** to play it, or **Export video (GPU)** to set its caption and then **Generate video**.

   ![Export video caption settings](../images/guides/user_netplay/replay-export.webp)

Every Ember match is recorded, and the game keeps the last 30 in Replay Channel > Local battle log (the stock game keeps 10). Ember also copies each one to `%APPDATA%\sf4e\replays` as soon as the game saves it, so nothing is lost when the game replaces an old one. The list shows each copy's date, both players, and each side's fighter as a portrait (player 1 on the left). Watching puts the replay back into the game's list under the date it was played, and the battle log opens and plays it. The export screen's caption is drawn over the game while it records and so is in the video: the two players' names on plates over the game's PLAYER labels, one line over the timer (the date to begin with, with no score that would tell the winner), the set score beside the names (counted from the matches the two played just before, and yours to correct) and Ember's mark in a corner. Each can be turned off and its text changed; the video is recorded with Ember's own encoder: an `.mp4` (H.264 and AAC) next to the replay in the archive, at the full size of the game's picture, 4K included (HEVC past 4096x2160), encoded by the graphics card when its driver offers an encoder and by Windows' own otherwise, with the game's sound only and at full volume however far the game is turned down in the Windows mixer (Windows 10 2004 or later; older versions give a silent file). The export screen's **Frame meter** row adds the Training frame meter over the fight, in the video too. The export goes on with the game behind another window. While it records, F10 opens Ember on Replays: its first row shows how far the replay has played against its length (it stands still while the replay is paused), and **Cancel export** (it asks first, with Cancel focused) stops the recording and deletes the unfinished video, while the replay plays on to its end. Ember itself never appears in the video: open over an export, it stays out of it while the caption and the frame meter stay in. The row then says **Video**, the notice shows the file's path, and **Open the replay folder** opens the archive in Explorer; **Show in folder** on a replay's row opens the folder that holds that replay. A replay's row shows the score (rounds won, player 1 first) and, when it is selected, what the file says of the match: its length, and for each player the costume, color and Ultra chosen, the buttons pressed, inputs a minute, jumps and time spent crouching. **Inputs and stats** reads the replay file on a background thread without playing it, even when the game is not ready or a room is open, and adds, for each round, a list of what both players held, frame by frame (directions as on a numpad seen on screen, since the file does not say which way a fighter faces). Replays in the older layout of the native online service are not read. **Watch with frame meter** plays a replay with the Training frame meter over the fight; the **Frame meter** row of the panel's Replay tab (see Replay controls) turns it on or off during any replay you watch. **Add to game** only puts it in the list. A replay goes into the files of the Steam account that is signed in, and never over a replay that is not in the archive yet. A replay link (`ember://replay/open`) names a file on this PC only and is never played on its own: the Replays screen opens with the question first. **Open the game's battle log** jumps to that list. Both need the native main menu with no room open, since the battle log is a game screen. Player names show for matches played with this version onward; older copies show fighters only. Right after a match the game has not saved its replay list yet, and Ember says so instead of adding a replay over the match just played; try again a moment later. A row says **Seen** once you have played that replay with **Watch now**, **Spectated** when your PC only watched that match live, and **Spectated, seen** for both (the game records those matches too, so a wait in the queue adds other people's matches; turn **Save matches you watch** off on that screen to keep only the matches you play).

### Import, sets and sharing

- **Import replay** at the top of Replays adds saved replays or set packs, such as from Downloads: `.emberreplay`, `.usf4replay` and `.emberpack` files on a local drive, up to 64 at a time. The file picker needs a mouse or keyboard and cannot open over full screen, so switch the game to a window or Borderless first. You can also drop the files on the game window.
- A replay's own page offers **Watch now**, **Watch with frame meter**, **Add to game** (to the game's Battle Log, to watch later), **Inputs and stats** (what both players pressed, frame by frame, with totals) and **Show in folder**.
- Replays has up to three tabs: **Matches**, **Sets** (once you have played or imported a set) and **Archive**, the public replay archive of your Ember ID's service. On a set, **Watch set** plays the first game and **Next game** at the top of Replays plays the next one; **Pick a game** starts from another. **Save set pack** keeps every game of the set its service holds in one `.emberpack` file, and **Export set videos** makes a video of each game in turn.
- The Archive's **Filters** narrow its sets by **Player or event**, **Fighter**, **Class**, **Country**, **Event** (one tournament, or only the online games) and **Round** (such as Pools, Winners, Losers, Top 8 or Grand final), and **Sort** puts the newest or the highest class first. **Clear filters** shows every set again. The archive needs an Ember ID.
- **Share my replays** in Settings > Account > Privacy sends the games you play from then on to your bridge's public replay archive, with your name and country; an opponent is named only if they share too. It works only while you are signed in with Discord. **Save matches you watch**, beside it, also keeps the matches you watch as a spectator.

### Replay controls

While the battle log plays a replay, Ember adds a replay bar laid out as Street Fighter 6 lays out its own: pause, a frame back and on, the start and end, the rounds and slower speeds. They work from an Xbox-layout pad, from the keyboard and with the mouse (click a button on the bar). The rest is in the panel's **Replay** tab (see Replay options below):

| Pad | Keyboard | What it does |
| --- | --- | --- |
| A | F1 | Pause or play |
| Left / Right (D-pad or left stick) | Shift+F2 / F2 | A frame back or on; held, again and again at the pace menus repeat a held direction. A frame back pauses the replay |
| LT | (click) | Go to the start |
| LB | (click) | Go to the previous round, or the start of this one when you are well into it |
| RB | (click) | Go to the next round (on the last round, to the end) |
| RT | (click) | Go to the end |
| RS | (Replay tab) | Hide or show the bar |
| Y | (click the speed) | The next speed: 1x, 1/2x, 1/4x |
| Back | F6 / F7 | Take over a fighter: Back opens the side picker, F6 takes player 1 and F7 player 2 (see below) |
| | Home (your panel key) | Replay options: the panel opens on its Replay tab |

A frame back, the start and the previous round go back by loading a snapshot of the replay and playing on from it to the frame you asked for. The replay takes those snapshots at the start of each round's fight and while you use the controls (paused, at a slower speed, or for three seconds after a press), not while it only plays, since the game shows its save icon for each. So a frame back always reaches the start of the round, and quickly once you have paused near where you are.

![The replay strip with the keyboard's keys: the rounds, the bar's buttons, the round and its time, and the take-over, Replay options and speed line](../images/guides/user_netplay/replay-controls.webp)

The controls act during the fight. The round's introduction, the knockout and the round's end play at normal speed, and each round starts playing at 1x. Pressed outside the fight, the controls say "Controls work during the fight". A strip at the bottom centre shows the rounds with the one playing lit and a playhead, the bar's buttons (and RS, Hide, once you used the pad), then the round and the time into it (the frame while paused), with the keys for the device you last used. One line under them says how to take over (Select, or F6 F7 on the keyboard), names your panel key for **Replay options** and shows the speed; a click on each does the same. At 1x the strip fades three seconds after your last press. Start still opens the game's pause menu, and the controls wait while it is open.

### Replay options

While a replay plays, the panel key (Home, or the key picked in Settings > Accessibility > On-screen help > **Video, Camera and Music key**) opens the Video, Camera and Music panel on its first tab, **Replay**, which is there only over a replay: **Speed** (1x, 1/2x, 1/4x), **Input lanes** (On or Off), **Frame meter** (On or Off), **Other fighter during takeover** (Follow replay, Stand, Block or Low block), **Takeover countdown** (Off, 1, 3 or 5 seconds) and **Replay bar** (Shown or Hidden, as RS). On the pad Up and Down pick a row, Left and Right change it (Left slows the speed down, Right speeds it up), A changes it too and B closes the panel; the arrow keys and the mouse work the same way. While the tab is open the pad does not drive the replay bar. During a takeover the pad and the keys play your fighter, so the tab takes the mouse only. The **Camera** and **Video editor** tabs beside it are the camera and the video editor, which stay mouse and keyboard. The input lanes are two narrow columns, player 1 at the left and player 2 at the right, with what each held, newest at the top: an arrow for the direction as seen on screen, the buttons (orange on the frame they were pressed) and how many frames it lasted. They are off at first and need the replay file, so they are there for replays started with **Watch now** or **Watch with frame meter**, not for ones picked from the game's own list. A video export always plays at normal speed with no controls, strip or lanes. A DirectInput pad has no known button layout, so use the keyboard with one.

![The Replay tab: Speed, Input lanes, Frame meter, Other fighter during takeover, Takeover countdown and Replay bar](../images/guides/user_netplay/replay-options.webp)

### Taking over a replay

![A takeover's strip: F6 Retry, F7 Back to the replay and the other fighter's choice](../images/guides/user_netplay/replay-takeover.webp)

During the fight, press **F6** to take player 1, or **F7** to take player 2, or on the pad press **Back** for the side picker, then **L3** or **R3** (or Left or Right, then **A**), and play on from that moment with the controller you play player 1 with. The other fighter follows the replay (once the round goes on longer than it did in the replay, it has nothing left to play and blocks), or stands, blocks or blocks low as a training dummy: the Replay tab's **Other fighter during takeover** row changes which, and so does a click on that button of the strip while you play. While you play, **F6** or a tap of the pad's **Back** goes back to the moment you took over, and **F7** or holding **Back** returns to the replay, which plays on from that moment as recorded. Once the round ends, by a knockout or the timer, the fight holds there until you pick one of those. The strip shows these keys while you play. Each take and each go back to the moment you took over counts in first: the fight holds on that frame while a circle over the fighters fills and shows the seconds left, then play starts. You can hold buttons and directions during it; they act on the first frame. Tapping Back (or F6) during it starts it over, holding Back (or F7) returns to the replay with no count-in, and the pause menu or the panel pauses it. The Replay tab's **Takeover countdown** row sets its length: Off, 1, 3 or 5 seconds, 1 at first, saved with your Training settings.

## Training

Offline Training has its own menu: tap Start or press **F6** in the game's Training mode. Its six tabs, the frame meter, hitboxes, the Data panel, dummy recording and replies, Combo check and the phone remote are in the [Training lab](TRAINING_LAB.md) guide.

## Menus and settings

**Navigation:** F10 toggles at safe menu states and over a Practice game you fight in or a game you watch; controller Start opens. Escape / controller Back closes a popup first, then returns from a secondary page. On your own table card in a room, a pad's Back leaves your seat or queue place instead (see step 6); elsewhere on the board it goes to Home. On the keyboard Escape always goes back, and Delete leaves your seat or queue place. Back from Home hides Ember without leaving the room, and Home's Online play row returns to it. In a room, an Xbox pad's X, Y and View, or F, T and C on the keyboard, open Change fighter, Table options and Chat, and pressing the same button again returns to the board (in Chat the keyboard types letters, so Escape or B returns). Change fighter opens on the fighters; picking one goes straight on to its Ultra, and picking the Ultra returns to the room. On the fighter select page, Left and Right on Ultra Combo change it without opening the page. Space also selects and Backspace also goes back, except while you type in a text box. The button prompts follow whatever you pressed last, pad or keyboard. Moving the mouse pointer moves the highlight; clicking selects. Hiding the menu never leaves a room. During other fights Ember stays closed. Over a Practice game you fight in, Start or F10 opens the room board at End practice; over a game you watch, at Stop watching, or Leave this game if you are queued at that table.

**Settings** has seven tabs: **Account** (Profile, Country and area, Privacy, Connections for Discord, Friends), **Controls** (Controller, Buttons, Advanced), **Gameplay** (Gameplay defaults with input delay or Auto and new-room defaults; Training), **Interface** (Screen and text, Match HUD, Room layout, Watched game, In-game themes), **Audio** (Sounds with the challenger call; Music), **Accessibility** (Speech; On-screen help) and **System** (Updates, Vulkan, Vulkan options, Support, Help & about). Leave the room to change these; the gameplay device is the exception, and you can change it while unready, including inside a room. Any controller supported by SF4 can be assigned, including DirectInput sticks and leverless devices. The device stays selected across matches in this game session. Reconnect a disconnected device or explicitly choose another before Ready. Menu navigation is paused during capture; use Cancel or F10 to leave it. Display options remain in the native game menus.

### Match HUD

Settings > Interface > **Match HUD** holds the panel shown in your matches:

- **Match HUD**: On or Off.
- **Match HUD layout**: **Ember strip** keeps everything in one panel; **Split** puts each name under its life bar.
- **Name height**: moves the Split layout's names up or down. Use it when they miss the game's PLAYER 1 and PLAYER 2 because the game's own HUD position was changed.
- **Match HUD size** (Small, Standard or Large), **Match HUD position** (bottom center, bottom left or right, top left or right, or top center, in the strip above the round timer) and **Edge spacing** (Normal or Raised). At the top the panel shrinks to fit, and if that would leave it too small it stays at bottom center. The preview beside the panel helps compare them.
- **Match frame meter**: the frame meter over online matches you watch, in private rooms (see [Training lab](TRAINING_LAB.md#in-an-online-match)).
- **Class emblems**: each player's class beside their name in public rooms. Off hides them on your screen only.

### Screen and window

Settings > Interface > **Screen and text** has **Language**, **Interface size**, **TV mode** (everything a quarter larger, inside a 5% safe area, for a TV across the room) and these switches for the game window. Each one affects this PC only.

- **Borderless**: the game fills the screen in a window without a frame, at the screen's own resolution in 16:9, with black bars on a wider or taller screen. While it is on, Alt+Enter and the game's own resolution and fullscreen options do nothing.
- **Actual size**: in fullscreen the picture keeps the size of its resolution, centred with black around it, instead of being stretched. Borderless ignores it. Applies the next time the game starts.
- **Faster display (1 frame less)**: see [Input lag](INPUT_LAG.md).
- **Play in the background**: game sound and your controller keep working while another window, such as OBS, is in front. The keyboard and Ember's menus still need the game window. Use windowed mode: fullscreen still minimizes.
- **Background artwork**: the game's own artwork behind Ember's menu, a new picture about every half minute. Off keeps Ember's own background.

### Vulkan (experimental)

Settings > System > **Vulkan** has **Vulkan (experimental)**. It draws the game through DXVK, which turns the game's Direct3D 9 graphics into Vulkan. It can run smoother on some PCs, matches how the game runs on Linux and the Steam Deck, and adds a performance HUD. Online matches are not affected. It applies the next time the game starts, and if Vulkan cannot start, the game draws with Direct3D 9 as usual and a notice says why. A `d3d9.dll` of another mod in the game folder is used instead of Ember's; the notice says so, and removing it from the game folder lets Ember's Vulkan work.

![Settings > System > Vulkan with its rows](../images/guides/user_netplay/vulkan.webp)

The panel beside it, **Vulkan options**, can be used once Vulkan is on. Each row's line says what it does and which value to leave it on. The ones players use most:

- **Performance HUD**: Off, **FPS** (the frame rate) or **Full** (everything DXVK measures), in a corner of the screen.
- **Tear-free**: removes tearing lines without adding input lag, if the graphics driver allows it. **VSync** stays off, because it adds input lag.
- **Max frame latency**: how many frames the graphics card may prepare ahead. 1 gives the least input lag.
- **GPU** and **Hide integrated GPU**: for a PC, often a laptop, where the game runs on the weaker graphics chip.
- **Shader cache**: keeps prepared graphics on disk so effects do not stutter again next time.
- **Extra dxvk.conf lines**: a file of DXVK's own options, added after Ember's. Leave it empty unless a guide names an option you need.

### Challenger call

**Challenger call:** when the other fighter at your table readies while you have not, the game's own announcer says "Here comes a new challenger!". Settings > Audio > Sounds turns it on or off, sets its volume as a share of the game's voice volume (so the in-game voice slider still applies), and **Test challenger call** plays it once at the chosen volume. It calls out once per ready, and again only after a few seconds if the opponent takes the ready back and gives it again.

## Music

Home opens (it is the default for everyone, because F12 is Steam's screenshot key; **Settings > Accessibility > On-screen help > Video, Camera and Music key** picks Home, End, Pause or F12) the music controls anywhere but an online match you play: what plays, **Previous**, **Pause**, **Next** and **Music volume**, which is the game's own Options music volume, so Options shows the same value and the game keeps it. In Training and replays they are part of the Video, Camera and Music panel, above the camera; at the menus and in rooms the panel shows them alone. Use them with the mouse; Home (or the key you picked) opens and closes them even with Ember's menu open. **Music settings** opens the rest: in Training it is the **Music** row of the Training menu's Basic Settings, elsewhere the same pages in a window of their own, which the controller drives. Ember's menu has the same pages in Settings > Audio > **Music**, which **Y** on Home (outside a room) opens, so a controller or a Steam Deck needs no panel key. They hold the controls again, the **Library** and **My mix**, and the choices: **Menu music** (the game's menu track, Endless lobby music or My mix), **Match music** (stage theme, your fighter's, the opponent's, My mix or random), **Rematch** (a new track or the same one) and **Stage mods' music**. Endless lobby music, the old Sounds row, is now the Menu music choice of that name, and your old setting carries over. The **Library** lists every track you have and **My mix** the tracks of your mix: Select a track to play it next (at the menus, in Training, offline battles and replays it plays at once; in an online or watched match it plays in the next battle) or to add it to My mix or take it out. Your own MP3s play too: put them in the Music folder in Ember's data folder (subfolders count), or pick another with **Music folder**; **Open folder** shows it and **Look again** reads it again after you add files. They are listed as From your folder, and the game's Ultra music does not swap in for them. The phone remote's Music tab has the controls at the top, then Music settings: the choices, My mix and the Library, your own MP3s included. All of it is for your own PC only: the other player hears their own choices.

**Music from** at the top of the music controls picks **The game and your tracks** (the default) or **Another app (System media)**. System media shows what another app on this PC plays, such as a music app or a browser: its title, artist and cover, the app's name and whether it plays. **Previous**, **Pause** (or **Play**) and **Next** then work that app, and a button the app does not take now is marked. The game's music pauses meanwhile. Ember never plays or records that app's sound, and none of it goes to other players. "Nothing is playing in another app" means no app reports music: start some and it shows. System media needs Windows 10 1809 or later; Wine and Proton, so the Steam Deck too, have no Windows media controls, and the row says so. The phone remote's Music tab has the same **Music from** choice.

## Help, updates and crashes

**Help & about:** controls, attribution, a redacted diagnostics export (which includes connection state), the Ember Discord, the installed version (with the build in its detail), the update channel, and update checking. **Update channel** works as in the Updates window below: Left and Right pick, Select asks first, and only a confirmed switch is saved and checked. Home shows the same line, such as "Ember 1.1.2 · Stable", in its bottom right corner, and so does the launcher's window when it opens on a problem.

**Updates at launch:** the first time Home opens after the game starts, Ember looks for a new version in the background. When it finds nothing new, or you answer **Later**, it does not look again for 6 hours; a check that could not reach GitHub, and an update it found but could not ask you about before the game closed, are tried again the next time you start the game. When it finds one, a question opens on Home, after the recommended game settings notice if that shows: "Version X is available". It never opens in a room, a match or Training, over another dialog, or on any other screen. **Update now** closes the game and opens the Updates window, which looks again and starts **Download and install** at once only if the same version and package are still the current ones; if the release changed, or is gone, it shows the usual offer instead. **Later**, which is highlighted, or Back, asks again the next time the check runs. **Skip this version** stops asking about that version; a newer one is asked about again. **Check for updates at launch** in Help & about turns the whole check off. The Updates window still waits for the game to close and verifies the package before installing, and the game never installs an update by itself.

**Updating:** in Help & about, choose **Check for updates**. When one is found, or after switching channel a version to go back to, leave your room and choose **Update now**. The game closes, the Updates window installs that version if its own check finds the same one, and Ember restarts once it is installed. With the game closed, double-clicking `Updater.exe` opens the same window. The window also has **What's new**, the found version's release notes as plain text: Select opens them, Up and Down scroll, Back closes them. **Update channel** chooses which builds are offered: Stable, Beta or Nightly. Left and Right pick one without changing anything; Select asks first, with Cancel highlighted, and says what the switch means (Nightly's warning, or that going back may offer an older version). Only once you confirm is the channel saved and checked; nothing is installed until you choose **Download and install**. When the offered version is older than yours, its row says so: replays recorded on the newer version may not open on it. While the update installs, its window names the step it is at. Installation waits for shutdown and verifies the downloaded ZIP. Your own files are preserved, and the backup from the latest update is kept in `.ember-update-backups`. If an update was interrupted, the launcher restores the previous files the next time you start it, then opens normally. An update that can never be restored is reported once and set aside, and later starts go to the game.

   ![Help & about with Installed version and Check for updates](../images/guides/user_netplay/about-version.webp)

   ![The Updates window with Download and install highlighted](../images/guides/user_netplay/updates-window.webp)

![Update channel on Nightly, with what the channel means](../images/guides/user_netplay/update-channel.webp)

![The launcher after a crash, offering to send a report](../images/guides/user_netplay/crash-report.webp)

**If the game crashes:** the launcher says so and offers to send a report, which carries redacted logs and the crash's small dump (see [Saving logs](SAVING_LOGS.md) for what a report holds and the **Send problem reports** setting). To send the files yourself, they are in `%APPDATA%\sf4e\logs`: `sf4e.log`, `sf4e-crash.log` and the newest `sf4e-crash-*.dmp` (the launcher keeps the last five). A heap corruption crash writes a larger `sf4e-crash-*-heap.dmp` of several hundred MB, and the launcher keeps the last two of those. Crash dumps are copies of the game's memory and can hold your current room invitation, player names and chat, so send them privately (a direct message to a developer), never in a public channel. A few crashes stop the game before any of its own handlers run. To catch those too, run this once in an **Administrator** PowerShell; Windows then keeps a full dump in `%LOCALAPPDATA%\CrashDumps`, and `launcher.log` names the file after a crash:

```powershell
New-Item -Path 'HKLM:\SOFTWARE\Microsoft\Windows\Windows Error Reporting\LocalDumps\SSFIV.exe' -Force | New-ItemProperty -Name DumpType -Value 2 -PropertyType DWord -Force
```

That dump holds the whole game's memory (about 500 MB), so zip it before sending it.

**Ember's menus:** the screens have tabs that LB and RB (Page Up and Page Down) step, a Back button in each header, the right mouse button as Back, Settings as tabs of panels, a room board with grips you drag to arrange it, notice cards with Join and Later buttons, and an on-screen keyboard for the pad. Home has Training, News (with your notifications) and your player card with its awards. Settings > Interface > Screen and text has Interface size and TV mode for a TV across the room. The V2_MENUS.md guide shows every screen.

This experimental release has automated transport coverage. Actual SF4 host/join, native fights, repeated rematches, spectators, different-network and clean-machine results must be recorded separately. The source repository contains the implementation record at `docs/design/EMBER_IMPLEMENTATION.md`; this package guide has no repository-relative links so it remains valid as `START_HERE.md`.
