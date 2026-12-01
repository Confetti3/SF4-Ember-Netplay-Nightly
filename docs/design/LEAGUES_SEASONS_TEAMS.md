# Leagues, seasons, series and teams

Status: design, built in part (see "Built"). Extends `BRACKET_SITE.md` §4
(Leagues) and §15 (awards) and `TOURNAMENT_CIRCUIT.md` §2 (series). Code in
`server/bracket-site/`. Nothing here changes the game, the helper or the
bridge.

A league is a community's competition over time: a series of weekly events,
a season that adds them up, a close that hands out titles and freezes the
table, and teams for events where crews play crews. Every match is still one
player against one player in Ember, played and reported by the connector as
today.

## 1. What the pros do, and what Ember copies

| Practice | Source | Ember |
|---|---|---|
| Points per placement from a table per event tier, with a default for any lower finisher | start.gg leagues (help.start.gg/en/articles/13766319) | `Season.points`, and `Season.tiers` for a heavier table per tier (major, finals) |
| Only a player's best N results count | CPT World Warrior regions (best 3, liquipedia.net/fighters/Capcom_Pro_Tour/2026/World_Warrior/Mexico); TWT 2026 (top 4 Master, top 2 Challenger, bandainamcoent.com TWT rules) | `Season.best_of` (built) |
| Manual point adjustments, public, with a reason and an event | start.gg leagues | `Season.adjustments` |
| Top of the table qualifies for a finals event; a last chance qualifier fills the rest | CPT regional finals top 8 (sf.esports.capcom.com/cpt/rules/), TWT LCQ | `Season.finals { tournament, qualify }`: at close the top N enter the finals, seeded by the table |
| Ties broken by a stated, fixed order: head-to-head, then a strength measure (Buchholz / Sonneborn-Berger), then a last fixed key | FIDE tie-break rules, Swiss systems (en.wikipedia.org/wiki/Tie-breaking_in_Swiss-system_tournaments) | `Season.tiebreakers`, a fixed list (§4) |
| Ratings with an uncertainty that grows while inactive, reset or softened each season | Glicko-2 (glicko.net/glicko/glicko2.pdf); SF6 Master Rate resets per phase | Later (§8): the season table is the ladder; no rating in this phase |
| Team events: winner stays on, the loser's team sends its next player | KOF 3v3 team format (snk-corp.co.jp KOF XV manual), SSF2X 3v3 at Evo France 2025, Japanese Tekken team events | `team.mode = "crew"` (kachinuki) |
| Team events as the sum of individual sets, team points to each player | start.gg team events (points to each member, alternates 0) | `team.mode = "points"`, points to members who played |

Not copied: health carried over between kachinuki games (Ember plays each
set as a fresh match; the KOF meter carry has no USF4 equivalent), rating
decay (no rating yet), regional splits (one community per league).

## 2. Data model

All documents are JSON in SQLite, as tournaments and leagues are now.

```ts
interface League { id; title; organizers: string[]; seasons: Season[]; feed? }   // exists

interface Season {                       // exists; new fields marked +
  id; title; points: Record<string, number>; best_of: number | null; closed_at?;
  + starts_at?: string; ends_at?: string;  // an event counts if it finished inside
  + tiers?: Record<string, Record<string, number>>; // a tier's own table ("major": {...})
  + min_entrants?: number;                 // smaller events give no points; 4 for a new season
  + tiebreakers?: Tiebreaker[];            // after points; default below
  + adjustments?: { discord; name; points; reason; by; at; tournament? }[];
  + finals?: { tournament: string; qualify: number };
  + final?: Standing[];                    // the table frozen at close
}

interface Series {                       // new table `series`
  id; title; league: string | null; season: string | null; organizers: string[];
  every: "weekly" | "biweekly" | "monthly"; weekday?: 0..6; day?: 1..28; time: "HH:MM" (UTC);
  first?: string;                          // no event starts before this
  weeks_ahead?: number; made_until?: string; sign_ups_hours: number; check_in_minutes: number;
  template: { games_to_win; format; cap; check_in; tier?; team?; discord_webhook? };
  next_n: number; paused: boolean; made: string[];   // its tournaments, in order
}

interface Team {                         // new table `teams`
  id; name; tag?: string;                  // tag: up to 5 letters, shown in brackets
  captain: string;                         // a Discord ID; may manage the team
  members: { discord; name; role: "starter" | "sub" }[];
  created_at;
}

interface Tournament {                   // exists; new fields marked +
  + series?: { id: string; n: number };
  + tier?: string;                         // which of the season's tables
  + team?: { size: number; mode: "crew" | "points" };
  + teams?: TeamEntry[];                   // the teams entered, roster frozen
  + ties?: Tie[];                          // one per decided-or-open team set
}
```

In a team tournament `sets` is the bracket of teams (entries are team IDs),
`entrants` is every player of every entered team (each with `team`), and the
1v1 sets the connector plays are the ties' legs.

## 3. Series: recurring events

A series is a template and a schedule; each occurrence is an ordinary
tournament titled `{title} #{n}`, with `series { id, n }`.

- **Next start.** Weekly on `weekday` at `time` UTC; biweekly every second
  week from `first`; monthly on `day` (1 to 28, so every month has it).
- **Creation.** The site's clock (once a minute) keeps `weeks_ahead` weeks of
  events made (default 4, 5 for a monthly series so next month's is always
  there), so players see the calendar. It makes every missing start in
  order, each in `planned`. The next start is counted from `made_until`, the
  start of the last event made, never from the events themselves: editing,
  moving or cancelling one event leaves the next ones as they are.
- **Moves by the clock.** For a series event the clock opens sign-ups
  `sign_ups_hours` before start and check-in `check_in_minutes` before start
  (when `check_in`). Starting the bracket stays the organizer's (a weekly
  needs someone watching). Each move is logged with `by: "site"`.
- **Season.** The event counts for `series.season`, or, when null, for the
  league season whose `starts_at`..`ends_at` holds the event's start.
- **Editing.** Changing the template changes only events not yet made.
  `paused` stops creation; a missed week is simply not made.

States of a series: `active` or `paused`. A series is never deleted while it
has events; it is paused.

## 4. Seasons: points, standings, tiebreakers

Points: a finished (or archived) event of the season adds each player's
placement points from the table of its `tier` (or `points`), `*` for any
other finisher. Events with fewer than `min_entrants` players give none: a
new season starts with 4, so a bracket among a few friends earns nothing
(null turns it off; seasons made before keep what they had). The season's
page states the rule.
Only the best `best_of` results count. Adjustments add or take away points
after that, each listed publicly with its reason.

Placements are as today (single elimination 1, 2, 3, 5, 9, ...; double
1, 2, 3, 4, 5, 7, ...). In a team event every member who played at least one
leg gets the team's placement; a substitute who never played gets nothing.

Standings: points, then the tiebreakers in order, then name. The keys:

| Key | Means | Default order |
|---|---|---|
| `events_won` | events won in the season | 1 |
| `head_to_head` | sets won against the others tied on every key so far | 2 |
| `best_result` | the best single placement | 3 |
| `set_ratio` | sets won / sets played in the season's events | 4 |
| `game_diff` | games won minus games lost | 5 |

Name is the last key, so the order is always the same for the same results.
Head-to-head is taken among exactly the players tied, as FIDE's "direct
encounter". Buchholz is used inside a Swiss event's own standings (§9),
not across a season: season events are of different sizes and formats.

States of a season: `upcoming` (before `starts_at`), `running`, `ended`
(after `ends_at`, not closed: results no longer count, the organizer
closes it), `closed`. Computed from the dates and `closed_at`.

## 5. Closing a season

`POST /leagues/{id}/seasons/{season}/close`, one write:

1. **Lock.** `closed_at` is set; no later event or adjustment changes it.
2. **Archive.** The standings are computed once more and frozen in
   `final`; the standings route serves `final` from then on, so a later
   correction or deleted event never rewrites a finished season.
3. **Awards.** Season champion and season top 3 (exists), kept once.
4. **Finals.** With `finals`, the top `qualify` of `final` are entered into
   the finals tournament in table order (it must be before `live`), so
   points seeding there follows the table. A player already entered is
   skipped. The finals do not count for the season they close.
5. **News.** Each award and the qualifiers go to the league's feed, which
   the notifier posts.

Inactivity: a player with no counted result is not on the table. No decay in
a season; a new season starts every player at zero (as CPT and TWT do).
Withdrawals, disqualifications and no-shows follow the singles rules
(`play.ts`): every set left to a player who is out goes to their opponent
unplayed, with no scores. A disqualified player earns no season points from
the event; one who withdrew keeps the place they reached. A walkover counts
as no set in the season's set and game numbers. In a team event the same
goes for legs, and a team that can no longer field `size` players loses its
next tie unplayed.

## 6. Teams

**Roster.** A team has a captain and up to 15 members (10 players and 5
substitutes), each a starter or a
substitute. The captain (or an organizer) adds and removes members; any
member may leave. A player may be on several teams but enters a tournament
with one team only.

**Sign-up.** In a team tournament (`team { size, mode }`) the captain enters
the team: `POST /tournaments/{id}/teams { team }`. The roster is copied into
the tournament (roster lock: later roster changes do not change an entered
team) and needs at least `size` members. Each member is looked up for an
Ember ID as single entrants are. At the start, a team with fewer than `size`
linked players is dropped. Substitutes beyond `size` stay on the entry and
may play when the captain puts them in the order.

**Ties.** A team set is a tie. When both teams are known, each captain
submits an order of `size` players (`PUT .../ties/{set}/order`). Orders are
blind: neither is shown until both are in. An organizer may begin a tie
without a missing order; the team's entry order is used. Then the tie's
legs, each an ordinary first-to-`games_to_win` 1v1 set, are made:

- **Crew battle (kachinuki, `crew`).** Order 1 meets order 1. The winner
  stays on; the loser's team sends its next player. A team that runs out of
  players loses the tie. At most `2 × size − 1` legs. The tie's score is
  players remaining (as a crew battle's stocks): the winner's untouched
  players plus the one standing.
- **Points (`points`, the 2v2 and 3v3 of a 1v1 game).** Order *k* meets
  order *k*, all at once. The team with more legs won wins the tie. A level
  tie (2v2 at 1-1) goes to one more leg, the ace match, between each team's
  first player in its order. Score: legs won.

The connector sees only legs: in a team tournament `/ember/sets` lists the
legs, their entries are players, and its reports go to the legs. A decided
tie reports itself to the team bracket, which moves the team on as any set.
Leg IDs are `{set}-g{n}`, slugs as the connector wants them.

**Captain powers.** Enter and withdraw the team before `live`, submit the
order, change the roster outside a tournament. Organizers can do all of that
too, and begin a tie with a default order.

## 7. Routes

| Route | Who | Does |
|---|---|---|
| `POST /series`, `GET /series/{id}`, `PATCH /series/{id}` | organizer | a series and its template |
| `GET /series` | anyone | every series |
| `POST /series/{id}/next` | its organizers | make the next event now |
| `PATCH /leagues/{id}/seasons/{season}` | its organizers | dates, tiers, tiebreakers, finals, min entrants |
| `POST /leagues/{id}/seasons/{season}/adjustments` | its organizers | a points adjustment with a reason |
| `GET /leagues/{id}/seasons/{season}/standings` (exists) | anyone | gains state and tiebreak values; `final` once closed |
| `POST /leagues/{id}/seasons/{season}/close` (exists) | its organizers | lock, archive, awards, finals |
| `POST /teams`, `GET /teams/{id}`, `PATCH /teams/{id}` | signed in / captain | a team; the creator is its captain |
| `POST /teams/{id}/members`, `DELETE /teams/{id}/members/{discord}` | captain, or the member leaving | roster |
| `POST /tournaments/{id}/teams`, `DELETE /tournaments/{id}/teams/{team}` | captain or organizer | enter or withdraw |
| `PUT /tournaments/{id}/ties/{set}/order` | that team's captain, organizer | the order |
| `POST /tournaments/{id}/ties/{set}/begin` | organizer | begin with default orders |

Pages (short links beside the API, as `/t/{id}`): `/s/{series}` (next
event, past events and their winners), `/l/{league}/{season}` (the table,
adjustments, awards), `/team/{id}` (roster and events). The desk gets a Leagues tab: make a
series, make the next event, close a season, add an adjustment.

## 8. Later

- **Ratings.** Glicko-2 per player over every finished set on the site,
  rating periods of a week, so inactivity widens the deviation; shown as a
  provisional number until the deviation is under 110. Used for seeding
  only, never for titles. Not built: the season table is the ladder for now.
- **Team seasons.** Points to teams as well as players; a team table.
- **Promotion and relegation** between divisions of one league, once a
  league has more than one division of players.
- **Tag 2v2** (both players on one side of one match) needs the game to run
  a 2v2 match, which USF4 has no mode for. Not planned.

### What the game client would need later (not part of this work)

- The Tournament screen lists a series' next event and the player's season
  rank and points (read through the bridge from `GET /players/{discord}`).
- In a team tournament: the captain's order screen for a tie, and "your team
  is up, you are player 2" when a leg opens.
- The team tag beside the player's name on the versus screen and card.
- A season title worn like any other award (`TOURNAMENT_CIRCUIT.md` §5).

## 9. Swiss and round robin

A tournament's `format` may be `swiss` or `round_robin` as well as `single`
and `double`; its `group_rule { rounds, pools, cut, cut_format }` is set before the
start. Singles only: a team event stays single or double elimination.

**Sets.** Group sets are ordinary 1v1 sets in `tournament.sets`, marked
with `pool` (0 for Swiss, the pool for round robin) and a `label` ("Swiss
round 2", "Pool B, round 1"). IDs are `s{round}-{n}` and
`p{pool}-{round}-{n}`. So the connector, the desk, forfeits, no-shows,
DQ, withdraw and the attention list work on them unchanged. A group set's
result moves no one on; the site makes a pool's next round once every set
of its last round is decided (`tidy`).

**Swiss.** `rounds` defaults to ceil(log2(players)), never more than
players minus one. Round 1 is seed 1 against the first seed of the lower
half. Later rounds rank the players still in by the standings below and
pair within each score group, top half against bottom half, never the
same pair twice while another pairing exists (a full search with
backtracking; only if none exists is a rematch allowed). With an odd
count the bye goes to the lowest-ranked player who has had none, and
counts as a match won with no games: start.gg gives each round's bye to a
different player of the lowest score group and lets organizers set its
points; Challonge counts a bye as a win by default. A player who withdrew
or was disqualified is not paired again (start.gg does the same with a
dropped entrant); their open set is a walkover, and the rounds already
played stay in everyone's record, so opponents keep those wins.

**Round robin.** Players are spread over `pools` by snake seeding (1 2 2
1 ...), and each pool plays everyone once by the circle method: one fixed,
the rest turn one place a round. An odd pool sits one player out each
round; that bye is not a win. A player who leaves forfeits their sets
left, one walkover each as its round comes.

**Standings** (`GET /tournaments/{id}/standings`, and a table per pool on
the page): match wins (a Swiss bye counts), then Buchholz in Swiss (the
sum of the opponents' match wins in sets played) or head-to-head in round robin (sets
won against players level on wins), then set difference, game difference
and seed. A walkover is a set won and lost with no games.

**Byes and Buchholz.** A bye is a full match win in its player's own
record, at most one per player, but it is left out of Buchholz, as at
Magic and Pokémon: the player who had it has no opponent that round, and
everyone who met that player counts only the wins from sets played, not
the bye. FIDE's "virtual opponent" is not used: it needs a made-up score
for a player who never existed.

**Top cut.** With `cut`, once every round is played the best `cut`
players still in play an elimination bracket: `cut_format` `double` (the
default for a new event, the fighting game top 8, with a grand final
reset) or `single`; a rule from before the field existed plays single. Pool winners are
seeded first by record, then each lower place in the winners' pool order,
so no one meets a pool mate in its first round. Places: the cut's places
first (a double cut gives 1, 2, 3, 4, 5-6, 7-8, as the double format
does), then everyone else in overall standing; without a cut the
standing is the place. A season counts those places like any event's.

## Built

Season dates, tiers, minimum entrants, adjustments, configurable
tiebreakers, freeze on close and finals entry (`league.ts`, `season.ts`);
series and the clock (`series.ts`); teams, team sign-up, blind orders, crew
battle and points ties, legs through the connector (`team.ts`, `ties.ts`);
routes (`league-routes.ts`, `team-routes.ts`); pages (`league-page.ts`)
and the desk's Leagues tab; Swiss and round robin with pools, byes and a
top cut (`group.ts`, `group-page.ts`). Not yet: ratings, team seasons.
