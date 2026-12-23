// The Join button of a set being played through Ember: the match link the
// Discord message carries (`ember_protocol::play::play_url`), on the bracket's
// set card and in the public page's "Now and next" list, and the desk's link.
//
// The link names the match, not a seat. The bridge gives a match's room only
// to a player whose signed-in Ember ID is one of its two fighters; anyone else
// may at most watch, when the organizer's connection lets link holders watch,
// and a watcher has no table actions.
import { setLabel, status, type BracketSet } from "./bracket.ts";
import { matchPage } from "./ember-link.ts";
import { isDouble } from "./group.ts";
import { playedSets } from "./league.ts";
import { byHand, byTime, type Tournament } from "./tournament.ts";

const BRIDGE_ID = /^brg_[A-Za-z0-9_-]{1,64}$/;
const MATCH_ID = /^emt_[A-Za-z0-9-]{1,64}$/;

/** The match link of `ember_match` on the bridge `bridgeId`, as the Discord message has it; null when either is not one. */
export function playUrl(bridgeId: string | undefined, ember_match: string | undefined): string | null {
  return bridgeId && ember_match && BRIDGE_ID.test(bridgeId) && MATCH_ID.test(ember_match) ? `${matchPage()}${bridgeId}/${ember_match}` : null;
}

/** A 1v1 set (or a team event's leg) being played through Ember: both players known, not decided, its Ember match made, no test player. */
export const playable = (set: BracketSet) => !set.winner && status(set) === "open" && !!set.ember_match && !byHand(set) && !!set.entries[0] && !!set.entries[1];

/** The set `ember` has to play now (a team event's: their leg): one being played through Ember, else the first with both players known, one on hold last. */
export function currentSet(tournament: Tournament, ember: string): BracketSet | undefined {
  const sets = playedSets(tournament).filter((set) => !set.winner && set.entries.includes(ember) && set.entries.every((entry) => entry));
  return sets.find(playable) ?? sets.find((set) => !set.held) ?? sets[0];
}

/** Who reads a tournament's JSON: their Ember ID in it, and whether they are its staff (an organizer or a streamer). */
export interface Viewer {
  ember: string | null;
  staff: boolean;
  /** Staff only as the streamer of this stream table (0 to 3): some things they read for their own table's sets alone. */
  table?: number;
}

/**
 * The match link a set carries in the JSON for `viewer`: only its own
 * fighters and the event's staff get one, so set rooms stay private to
 * whoever holds the link; none for an anonymous reader.
 */
export function linkFor(set: BracketSet, viewer: Viewer | undefined, bridgeId: string | undefined): string | null {
  if (!viewer || !playable(set)) return null;
  return viewer.staff || (!!viewer.ember && set.entries.includes(viewer.ember)) ? playUrl(bridgeId, set.ember_match) : null;
}

/** What the page links a set to: who sees which button. */
export interface Linking {
  bridgeId?: string;
  /** The viewer's Ember ID, when they signed in and are in the event. */
  me: string | null;
  /** The viewer is staff (an organizer or a streamer) and the organizer's connection lets link holders watch. */
  watch: boolean;
}

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The button for one played set (never orange: the side panel holds the page's one): Join for its own player, Watch for others when watching is open, else none. */
function button(set: BracketSet, link: Linking, small: boolean): string {
  const url = playable(set) ? playUrl(link.bridgeId, set.ember_match) : null;
  if (!url) return "";
  const size = small ? " small" : "";
  if (link.me && set.entries.includes(link.me)) return `<a class="button play${size}" href="${esc(url)}">Join your match</a>`;
  return link.watch ? `<a class="button ghost play${size}" href="${esc(url)}">Watch</a>` : "";
}

/**
 * The button under a bracket set card. In a team event the card is a tie:
 * the viewer's own leg being played, else (when watching is open) the leg
 * being played.
 */
export function cardButton(tournament: Tournament, set: BracketSet, link: Linking): string {
  if (!tournament.team) return button(set, link, true);
  const legs = (tournament.ties ?? []).find((tie) => tie.set === set.id)?.legs.filter(playable) ?? [];
  const leg = legs.find((each) => !!link.me && each.entries.includes(link.me)) ?? legs[0];
  return leg ? button(leg, link, true) : "";
}

/** The sets being played and those about to be, the viewer's own first, with their buttons; empty when there are none. */
export function nowAndNext(tournament: Tournament, link: Linking, name: (id: string | null) => string): string {
  if (tournament.state !== "live") return "";
  const mine = (set: BracketSet) => !!link.me && set.entries.includes(link.me);
  const sets = playedSets(tournament)
    .filter((set) => !set.winner && status(set) === "open" && set.entries[0] && set.entries[1])
    .sort((a, b) => Number(mine(b)) - Number(mine(a)) || Number(b.underway) - Number(a.underway) || byTime(a.open_since, b.open_since))
    .slice(0, 8);
  if (!sets.length) return "";
  const rows = sets.map((set) => {
    const state = set.underway ? '<span class="tag live">Playing</span>' : set.held ? '<span class="tag">Held</span>' : '<span class="tag planned">Up next</span>';
    return `<li${mine(set) ? ' class="me"' : ""}><span class="who"><span class="faint">${esc(setLabel(set, tournament.rounds, isDouble(tournament)))}</span><b>${name(set.entries[0]!)} vs ${name(set.entries[1]!)}</b></span>${state}${button(set, link, false)}</li>`;
  });
  return `<div class="group"><header><h2>Now and next</h2></header><ul class="next" aria-label="Sets now and next">${rows.join("")}</ul></div>`;
}

/** The look of the buttons and the list, on top of the public page's. */
export const MATCHES_CSS = `
.rounds tr.go td { padding: 6px; max-width: none; }
.rounds tr.go .play { display: flex; width: 100%; }
.button.small { min-height: 36px; padding: 4px 10px; font-size: 13px; }
@media (pointer: coarse), (max-width: 640px) { .button.small { min-height: 44px; } }
.next { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.next li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.next li.me { box-shadow: inset 3px 0 0 var(--ember); padding-left: 14px; }
.next .who { display: flex; flex-direction: column; flex: 1 1 200px; min-width: 0; }
.next .who b { overflow-wrap: anywhere; }
@media (max-width: 600px) { .next .play { width: 100%; } }
`;
