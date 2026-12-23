// What the desk offers the signed-in user from their own side: their standing
// teams, and the people of the events they manage, so a co-organizer, player
// or streamer is picked by name and no Discord user ID is typed.
import { fail, type Route } from "./http.ts";
import type { Context } from "./league-routes.ts";

export interface Person {
  discord: string;
  /** Their name as last entered in one of those events, else the one they signed in with; null when the site has neither. */
  name: string | null;
  /** Organizes one of the asker's events, leagues or series. */
  organizer: boolean;
}

export function meRoutes(context: Context & { names: () => Map<string, string> }): Route[] {
  const { store } = context;
  return [
    [
      "GET",
      /^\/me\/teams$/,
      (request) => {
        // Theirs only: the standing teams they are on, the finished events whose team they may still keep, and where to form one.
        const me = context.signedIn(request).discord ?? fail(400, "who? (X-Discord-User)");
        const all = store.all();
        const teams = store.teams().flatMap((team) => {
          const mine = team.members.find((each) => each.discord === me);
          if (!mine && team.captain !== me) return [];
          const role = team.captain === me ? "captain" : mine!.invited ? "invited" : "member";
          return [{ id: team.id, name: team.name, tag: team.tag ?? null, size: team.size ?? null, role, members: team.members.filter((each) => !each.invited).length }];
        });
        const keep = all
          .filter((t) => t.state === "finished" || t.state === "archived")
          .flatMap((t) => (t.teams ?? []).filter((team) => team.captain === me && !team.standing && !team.kept).map((team) => ({ tournament: t.id, title: t.title, team: team.id, name: team.name })));
        const open = all.filter((t) => t.team && t.state === "sign_ups").map((t) => ({ id: t.id, title: t.title, starts_at: t.starts_at, size: t.team!.size }));
        return [200, { teams, keep, open }];
      },
    ],
    [
      "GET",
      /^\/me\/people$/,
      (request) => {
        // Only people the asker reads on their own desk already: of what they manage, never the site's whole list.
        const who = context.signedIn(request);
        if (!who.organizer) fail(403, "only organizers may");
        const people = new Map<string, Person>();
        const person = (discord: string) => people.get(discord) ?? people.set(discord, { discord, name: null, organizer: false }).get(discord)!;
        const events = store.all().filter((each) => context.manages(who, each));
        for (const event of events) for (const entrant of event.entrants) person(entrant.discord).name = entrant.name;
        for (const managed of [...events, ...store.leagues().filter((each) => context.manages(who, each)), ...store.allSeries().filter((each) => context.manages(who, each))]) {
          for (const discord of managed.organizers) person(discord).organizer = true;
        }
        if (who.discord && who.name) person(who.discord).name ??= who.name;
        // An organizer who plays in none of them: by the name the site has seen, only for the people already in the answer.
        const seen = context.names();
        for (const each of people.values()) each.name ??= seen.get(each.discord) ?? null;
        return [200, { people: [...people.values()].sort((a, b) => Number(!a.name) - Number(!b.name) || (a.name ?? "").localeCompare(b.name ?? "")) }];
      },
    ],
  ];
}
