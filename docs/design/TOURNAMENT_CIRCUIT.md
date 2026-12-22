# Tournament circuit

Status: design. Nothing here is built. Extends `BRACKET_SITE.md` (§4 Leagues,
§15 Awards, §16 Vote) and `PLAYER_CARD.md` (worn title and icon). Code in
`server/bracket-site/`.

The circuit is the competitive layer on top of the bracket site: events that
repeat, points across them, a ranking, and titles a player can wear in Ember.
Only events made official by Ember's tournament staff count for any of it.

## What exists and what is new

| Exists (`server/bracket-site/src`) | New here |
|---|---|
| `League`, `Season` with a points table and `best_of`; `standings()` (points, events won, head-to-head) and seeding by them (`league.ts`) | Series (an event repeated on a schedule), season finals, the global circuit ranking, decay |
| `placements()`: 1, 2, 3, 5, 9 ... for single elimination | Placements for exhibitions, round robin and ladder |
| `Award` with 15 kinds, stored once per player, kind and event (`awards.ts`, `store.ts`), emblems as SVG (`emblems.ts`), `GET /awards?after=` log, `GET /players/{discord}` | `official` on awards, new kinds, rarity, worn title served to the game |
| Organizers by Discord ID, single-use invites made by the operator (`ember.ts`: `organizers`, `organizer_invites`) | Staff roles (lead, stadium), officialization, an audit log, organizer requests with a Discord approve button |
| Game: Profile Titles and Icons tabs, `wornTitle` / `wornIcon` preferences, a static catalog `v2::Awards[11]` filled only in the UI lab | The game reads real, official awards through the bridge |

The bridge's own organizer desk (`/v1/organizer/*`, migrations 032 to 048) stays
frozen (`TOURNAMENT_DESK.md` §6). Nothing here is added to it.

## 1. Decisions

- **Official is a flag on an event, set by staff.** An organizer runs any event
  they like; it counts for circuit points, circuit titles and in-game titles
  only once a staff member marks it official. Official is never inferred.
- **Two roles above organizer.** `lead` is the main tournament developer
  (FRaccie), named in the site's config, not removable by the API. `stadium` is
  staff the lead adds (Katie, support and tech members, devs). Both may
  officialize and revoke; only the lead adds or removes stadium staff. The
  operator token can still do anything, and every use is logged the same way.
- **Officialize before live.** An event is made official before it goes `live`,
  so nobody picks official status after seeing who won. The lead alone may
  officialize a finished event, with a note (a fix, not a habit).
- **Points come from tier and size, not from the organizer.** The circuit uses one
  formula (§4) for every official event. A league's own season keeps its own
  points table as today (`Season.points`); that is the league's business and
  is separate from the circuit.
- **Community events keep what they have and get no global ladder.** Their league
  standings, site awards and votes work as today, marked `community`. There is no
  community-wide ranking: anyone with organizer access can run four-player
  brackets among friends, so a global list of those would be farmed. A league's
  own season standings already are the community ladder for that community.
- **Only official awards reach the game.** The bridge serves a player's official
  awards, so a title on someone else's card is vouched for (the gap
  `PLAYER_CARD.md` names). Community awards show on the site profile only.
- **Standings and rankings are computed, never stored.** As `standings()` is
  today. Only awards, staff, the audit log and series are stored.
- **A recurring event is a series that makes ordinary tournaments.** No new kind
  of bracket for "weekly": each week is a `Tournament` with a `series` and a
  number.

## 2. Events

### Series: weeklies and monthlies

A series is a template plus a schedule. The site creates the next tournament
from it, in `planned`, a set time before it starts.

| Field | Default |
|---|---|
| `every` | `weekly` or `monthly` |
| `weekday`, `time` (UTC), or `day` (1 to 28) for monthly | none: required |
| `open_days`: create the next one this many days before | 6 weekly, 14 monthly |
| `sign_ups_hours`: open sign-ups this long before start | 48 |
| `check_in_minutes`: open check-in this long before start | 30 |
| `template`: `games_to_win`, `cap`, `check_in`, `format`, `discord_webhook` | from the series' first event |

The created event is titled `{series title} #{n}` and counts for the series'
`season` when it has one. An organizer edits a created event like any other;
editing the template changes only events not yet created. Pausing a series
(`paused: true`) stops creation; a missed week is just not created.

### Seasons and finals

A season already groups tournaments (`Tournament.season`). Two fields are added:

- `starts_at`, `ends_at` (the doc had them, the code does not): an event counts
  only if it finished inside the range.
- `finals`: `{ tournament, qualify }`. At the season's close the top `qualify`
  (default 8) of its standings are invited to the finals event, seeded by those
  standings (already built). The finals event is not counted in the season it
  closes; it gives its own awards (`finals_champion`).

Chain: a series (Friday weekly) → its season (Q4 2026, best 8 of 13) → the
season's finals → circuit points at the finals tier.

### Leagues over weeks: round robin and ladder

Two new `format` values beside `single_elimination` (the only one today):

- **`round_robin`**: every pair plays one set. Rounds open weekly
  (`round_days`, default 7); a set not played by its round's end is a loss for
  the player who did not show up, or for both when the organizer says so.
  Placement: sets won, then game difference, then head-to-head, then name.
  Cap 16 (120 sets).
- **`ladder`**: a standing order, seeded at start. A player challenges anyone
  up to 3 places above; the challenged has 7 days to play; the winner takes the
  higher place. The order when the organizer closes it (`finished`) is the
  placement.

Both are long `live` tournaments; their placements go through the same
`placements()` path (extended by format), so seasons, points and awards need no
change.

### Exhibitions

`format: "exhibition"`: a show match, first to N (`games_to_win`, default 5),
between two named players, or a short card of such sets. No bracket, no
placements, no circuit points. The winner of each set gets `exhibition_winner`
(official exhibitions only, in game). It uses the same sets, calls, replays and
vote as any tournament.

## 3. Data model (fields added to existing types)

`tournament.ts`:

```ts
interface Tournament {
  // ...existing fields
  format: "single_elimination" | "round_robin" | "ladder" | "exhibition"; // default single_elimination
  series?: { id: string; n: number };
  official?: Official | null;          // null or absent: community
}
interface Official {
  tier: "weekly" | "monthly" | "major" | "exhibition";
  by: string;                          // staff Discord ID, or "operator"
  at: string;
  note?: string;
  revoked?: { by: string; at: string; reason: string };
}
```

`league.ts`:

```ts
interface Season { /* ...existing */ starts_at?: string; ends_at?: string; finals?: { tournament: string; qualify: number } }
interface Series {
  id: string; league: string | null; season: string | null; title: string;
  every: "weekly" | "monthly"; weekday?: number; day?: number; time: string;
  open_days: number; sign_ups_hours: number; check_in_minutes: number;
  template: Partial<Tournament>; next_n: number; paused: boolean;
  organizers: string[];
  official_tier?: Official["tier"];    // set by staff: each created event starts official at this tier
}
```

`awards.ts`: `Award` gains `official: boolean` and `revoked_at?: string` (kept, hidden,
so a revocation can be undone). New kinds:

| Kind | Given | Title |
|---|---|---|
| `exhibition_winner` | won an exhibition set | Exhibition winner |
| `finals_champion` | won a season's finals | {season} finals champion |
| `circuit_champion` | #1 of a circuit season at its close | Circuit #1, {season} |
| `circuit_top_8` | 2nd to 8th of a circuit season | Circuit top 8, {season} |
| `top8_5`, `top8_25` | the player's 5th / 25th official top 8 | Top 8 ×5, Top 8 ×25 |
| `streak_3` | won 3 events of one series in a row | Three-peat, {series} |
| `regular_10` | entered 10 events of one series | {series} regular |

Milestone kinds (`top8_5`, `streak_3`, ...) are given once per player and series
(`given_for` = `series:{id}` or `milestone`), so the existing primary key
(discord, kind, given_for) keeps them single.

`store.ts` new tables:

```sql
staff (discord TEXT PRIMARY KEY, role TEXT NOT NULL, since TEXT NOT NULL, by TEXT NOT NULL)
staff_log (n INTEGER PRIMARY KEY, at TEXT, by TEXT, action TEXT, target TEXT, note TEXT, public INTEGER)
series (id TEXT PRIMARY KEY, doc TEXT NOT NULL)
organizer_requests (id TEXT PRIMARY KEY, discord TEXT, ember_id TEXT, note TEXT,
  state TEXT, made_at TEXT, decided_by TEXT, decided_at TEXT)
```

Config: `BRACKET_SITE_LEAD` (the lead's Discord user ID),
`BRACKET_SITE_STAFF_WEBHOOK` (the staff channel the notifier posts requests and
log lines to).

## 4. Circuit points

### Formula

`points = round(base[tier] × share[place] × size[entrants])`, rounded half up.

| Tier (default) | Base |
|---|---|
| weekly | 100 |
| monthly | 250 |
| major (season finals, invitationals) | 600 |
| exhibition | 0 |

`share` is the existing `DEFAULT_POINTS` read as a percentage, with one step added
for bigger brackets:

| Place | 1 | 2 | 3 | 5 | 9 | 17 | any other finisher |
|---|---|---|---|---|---|---|---|
| Share | 100% | 70% | 50% | 30% | 15% | 8% | 5% |

| Entrants (checked in, at start) | Size |
|---|---|
| fewer than 4 | not counted: no points, no official awards |
| 4 to 7 | 0.5 |
| 8 to 15 | 0.75 |
| 16 to 31 | 1.0 |
| 32 to 63 | 1.25 |
| 64 or more | 1.5 |

Round robin and ladder place every player singly (1, 2, 3, 4, ...). A place
takes the share of the next row at or below it in rank: 4th counts as 5th, 6th to
8th as 9th, 10th to 16th as 17th.

### Worked examples

Friday weekly #12, 12 entrants (size 0.75, base 100):

| Place | Players | Points each |
|---|---|---|
| 1 | 1 | 100 × 1.00 × 0.75 = 75 |
| 2 | 1 | 100 × 0.70 × 0.75 = 52.5 → 53 |
| 3 | 2 | 100 × 0.50 × 0.75 = 37.5 → 38 |
| 5 | 4 | 100 × 0.30 × 0.75 = 22.5 → 23 |
| 9 | 4 | 100 × 0.15 × 0.75 = 11.25 → 11 |

Monthly, 40 entrants (size 1.25, base 250): 1st 313, 2nd 219, 3rd 156, 5th 94,
9th 47, 17th 25, 33rd 16.

Season finals, 8 qualified (size 0.75, base 600): 1st 450, 2nd 315, 3rd 225,
5th 135. One finals win is worth six weekly wins, by design.

### Three lists, one function

All three are computed from the same rows (official, not revoked, finished):

| List | Window | Counting | Used for |
|---|---|---|---|
| Circuit season (default: calendar quarter, `2026-Q4`) | the quarter | best 8 results | season titles (`circuit_champion`, `circuit_top_8`) at its close |
| Circuit ranking (current) | last 365 days | every result, decayed | the rank shown in Ember, seeding |
| All-time | everything | every result, no decay | the all-time list and profile totals |

Decay (circuit ranking only): a result counts in full for 90 days, then falls in
a straight line to 25% at day 365, and drops out after. Example: 75 points won
200 days ago count 75 × (1 − 0.75 × 110/275) = 75 × 0.70 = 52.5 → 53.

Inactivity: a player with no official result in the last 120 days is left out of
the circuit ranking's list (their points still decay), and back on it with
their next result. They stay in the all-time list.

Ties, in order: points, best single result, events won, head-to-head sets among
those tied (as `standings()` today), the earlier date the total was reached,
then name.

Seeding: `seed: "circuit"` beside today's options seeds by the circuit ranking;
players without circuit points follow in join order. A season's events can still
seed by the season (built).

## 5. Titles and icons

- Every award has a **title** (text, `TITLES` + the event's name) and an
  **icon** (its emblem, by kind, `emblems.ts`).
- **Rarity** is the award's tier, fixed by kind and event tier, on the game's
  existing scale (`v2::Tier` Ash, Copper, Silver, Gold, Ember):

| | weekly | monthly | major |
|---|---|---|---|
| champion | Silver | Gold | Ember |
| runner-up, top 3 | Copper | Silver | Gold |
| top 8 | Ash | Copper | Silver |
| stat and vote awards | Ash | Copper | Silver |

  Fixed tiers: `circuit_champion` Ember, `circuit_top_8` Gold, `finals_champion`
  Ember, `streak_3` Gold, `top8_25` Gold, `top8_5` Silver, `regular_10` Copper,
  `exhibition_winner` Silver.
- The site also shows **how many players hold it** ("held by 3 of 412 players");
  the game shows only the tier.
- **Picking what shows**: unchanged in the game. Profile › Titles and Profile ›
  Icons list the earned official awards; Wear title / Wear icon / Wear both set
  `wornTitle` and `wornIcon` (built, `ApplicationShell__Awards.cxx`). The worn
  id is the award's key `{kind}/{given_for}`, so "Champion, Friday weekly #12"
  is one exact award. A worn award that is revoked shows nothing until another
  is picked.
- The game's static catalog `v2::Awards[11]` is replaced by the kinds list:
  title and icon come from the served award, the "how" line from the kind.

## 6. Officialization: roles and audit

| Action | lead | stadium | organizer | operator token |
|---|---|---|---|---|
| Officialize an event or series before `live` (not one they organize) | yes | yes | no | yes |
| Officialize a finished event (note required) | yes | no | no | yes |
| Change an official event's tier | yes | yes, before `live` | no | yes |
| Revoke official (reason required) | yes | yes | no | yes |
| Undo a revocation | yes | no | no | yes |
| Add or remove stadium staff | yes | no | no | yes |
| Approve or deny organizer requests | yes | yes | no | yes |
| Remove an organizer's access | yes | yes | no | yes |

What official changes:

- The event's results feed the circuit lists (§4); its awards are stored with
  `official: true` and are served to the game.
- The public page and Ember's Tournament screens show an "Official" tag with
  the tier, and the points each place will give at the current entrant count.
- An official event's organizer cannot change `format`, `games_to_win` or
  `cap` after sign-ups open; staff can. Results are still the organizer's to
  run and correct, as today.

What revoking does: the event's results leave the computed lists at once; its
awards get `revoked_at` and stop being served; awards earned through it
(milestones, season titles already given) are kept, and staff revoke those by
hand if needed. Revocation is rare, so no automatic cascade.

**Audit log**: every staff action is a `staff_log` row (who, when, action,
target, note). Officialize, tier change and revoke are `public`: shown on the
event's page ("Official weekly, by FRaccie, 2026-11-20") and listed at
`GET /staff/log`. Role changes and organizer decisions are visible to staff only.
The notifier posts every row to the staff channel. Rows are never edited or
deleted.

## 7. Organizer access

**Now (phase 1).** Organizer access stays the operator's single-use invite.
Wherever a player meets the invite, the text sends them to Ember's admins, not
to a person: the game's Organize tab and `TOURNAMENT_MODE.md` "Get access" say
**Ask an Ember admin** ("Ask an Ember admin in Ember's Discord server, then
enter the invite you get below."), and the site desk's redeem form says
"Ember's admins hand out organizer access." An admin makes the code
(`POST /organizer-invites`) and sends it.

**Later (phase 4).**

1. A signed-in player opens **Request organizer access** (site desk, or the
   game's Tournament Mode row, which opens the site page): what they will run,
   for which community, a link. `POST /organizer-requests`.
2. The notifier posts it to the staff channel with Approve and Deny buttons.
   The buttons come through the notifier's existing interactions URL; it calls
   the site as the Discord user who pressed them, and the site checks that user
   is staff.
3. Approve adds the Discord ID to `organizers` directly; no code is handed out
   (the invite is redeemed by the site itself). The player is told by DM, or in
   Ember the next time the row is read. Deny sends a short reason.
4. One open request per Discord account; after a deny, a new one only after 30
   days (default). Discord accounts younger than 30 days cannot ask (default).

## 8. API routes

Site (all new unless marked):

| Route | Who | Does |
|---|---|---|
| `POST /tournaments/{id}/official` `{tier, note?}` | staff | officialize, or change tier |
| `DELETE /tournaments/{id}/official` `{reason}` | staff | revoke |
| `POST /tournaments/{id}/official/restore` | lead | undo a revocation |
| `POST /series`, `GET /series/{id}`, `PATCH /series/{id}` | organizer | a series and its template |
| `POST /series/{id}/official` `{tier}`, `DELETE ...` | staff | each new event starts official |
| `GET /circuit?season=2026-Q4` | anyone | season list |
| `GET /circuit/ranking`, `GET /circuit/all-time` | anyone | the other two lists |
| `POST /circuit/seasons/{id}/close` | lead | give the circuit season's titles |
| `GET /players/{discord}` (exists) | anyone | gains `circuit {rank, points, season_points}`, awards gain `official`, `tier`, `held_by` |
| `GET /awards?after=` (exists) | anyone | gains `official`, `tier`, `revoked_at`; revocations appear as new rows |
| `GET /staff`, `POST /staff` `{discord, role}`, `DELETE /staff/{discord}` | lead | stadium staff |
| `GET /staff/log?after=` | anyone (public rows), staff (all) | audit |
| `POST /organizer-requests`, `GET /organizer-requests` | player / staff | ask, list |
| `POST /organizer-requests/{id}/approve`, `.../deny` `{reason}` | staff | decide |

Bridge: no new routes. A follower reads the site's `GET /awards?after=` (the log
was made for this), keeps official, unrevoked awards in `account_marks`
(`RANK_LADDER.md`'s one mechanism for titles and marks) with source `site`, and
adds to the existing card answers:

- `points/me` and `cards/lookup`: `title { id, text, tier, icon }` for the worn
  award (the game sends the worn id with its card, as it sends the main), and
  for the own card `earned [...]`.
- Circuit rank on the card: `circuit_rank` (null when unranked), read from the
  site's ranking every 10 minutes.

Room tickets do not change in phases 1 to 3.

## 9. What the game shows

- **Player card** (own and others'): the worn official title on its tier plate
  and the worn icon, from the bridge; "Circuit #14" under the class plate when
  ranked. Others' titles show now, since only official awards are served.
- **Profile › Titles / Icons**: the real earned list, newest first, each with its
  event and date; locked kinds show their "how" line. Same wear actions as today.
- **Tournament screens**: each event row has an "Official · Weekly" or
  "Community" tag; an official event's page lists the points per place at the
  current entrant count. The player's own circuit points and rank on the
  Tournament home.
- **Rankings**: a Circuit tab beside the class board: current ranking, the season,
  all-time.
- **After a set** in an official event: nothing new. After an event: a toast for
  each official award earned, as the level toasts.

## 10. Phased rollout

1. **Official events and the circuit ranking (smallest useful slice).** Site:
   `official` on `Tournament`, `BRACKET_SITE_LEAD`, the officialize/revoke routes
   for the lead only, `staff_log`, the formula and the three computed lists,
   `official` on awards. Discord-contact text where "Invite needed" shows. No
   game change: the ranking lives on the site and in Discord posts.
2. **Series and seasons.** `Series` with auto-creation, season `starts_at` /
   `ends_at` / `finals`, circuit season close, the new award kinds, exhibitions.
3. **In the game.** Bridge follower into `account_marks`, title and circuit rank
   on card answers; the game's Titles tab from real awards, tags on Tournament
   screens, the Circuit tab.
4. **Stadium staff and organizer requests.** `staff` table and routes, the request
   form, notifier buttons, staff channel posts.
5. **Round robin and ladder** formats.

## 11. Open questions for the user

| Question | Default chosen |
|---|---|
| Base points 100 / 250 / 600 per tier, and the size steps? | as in §4 |
| Circuit season = calendar quarter, best 8? | yes |
| Decay: full for 90 days, 25% at 365, then gone; hidden after 120 days without a result? | yes |
| Fewer than 4 entrants count for nothing? | yes |
| Officialize only before `live` (lead may after, with a note)? | yes |
| May a stadium member officialize their own event? | no: another staff member must |
| Community awards wearable in the game, marked "Community"? | no, site profile only |
| A global community ladder? | no; a league's season is the community ladder |
| Who besides Katie is stadium staff at the start? | only the lead and Katie |
| Does the circuit rank ever feed the hidden rating (`SKILL_BADGE.md`)? | no; `RANK_LADDER.md`'s one-time proven-player seed by an operator stays the only link |
| Organizer requests: minimum Discord account age 30 days? | yes |
| Name: "Ember Circuit"? | yes |
