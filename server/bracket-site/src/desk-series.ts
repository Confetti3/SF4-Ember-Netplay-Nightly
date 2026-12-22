// The desk's series dashboard (`#series/{id}`): the event on now, the
// calendar ahead with moving, skipping and bringing back a week, past
// events and regulars, what every event gets, Discord and pausing. Script
// only, run inside the desk page with `DASH_COMMON` (`desk-league.ts`).
export const SERIES_DASH = `
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const FORMAT_LINE = { single: "single elimination", double: "double elimination", swiss: "Swiss", round_robin: "round robin" };
/** The series' weekday and time in the organizer's zone, from its UTC schedule. */
function localSchedule(s) {
  const [h, m] = s.time.split(":").map(Number);
  const at = new Date(Date.UTC(2026, 0, 4 + (s.weekday ?? 0), h, m));
  return { weekday: at.getDay(), time: two(at.getHours()) + ":" + two(at.getMinutes()), day: s.every === "monthly" ? s.day : null };
}
/** A weekday and time in the organizer's zone, as the series keeps them: in UTC. */
function utcSchedule(weekday, time) {
  const [h, m] = time.split(":").map(Number);
  const at = new Date(2026, 0, 4 + weekday, h, m);
  return { weekday: at.getUTCDay(), time: two(at.getUTCHours()) + ":" + two(at.getUTCMinutes()) };
}
async function seriesDash(id) {
  dashStyles();
  const S = "/series/" + encodeURIComponent(id);
  const [d, leagueList] = await Promise.all([api("GET", S + "/dashboard"), api("GET", "/leagues")]);
  const s = d.series;
  const t = s.template;
  const league = leagueList.leagues.find((l) => l.id === s.league);
  const local = localSchedule(s);
  const when = s.every === "monthly" ? "Day " + s.day + " of each month, " + local.time + " your time" : (s.every === "biweekly" ? "Every other " : "") + WEEKDAYS[local.weekday] + (s.every === "biweekly" ? "" : "s") + " " + local.time + " your time";
  const KIND = { weekly: "Weekly series", biweekly: "Every two weeks", monthly: "Monthly series" };
  let html = '<div class="dash">' + (league ? '<a class="button ghost back" href="#league/' + encodeURIComponent(league.id) + '">← ' + esc(league.title) + '</a>' : '<a class="button ghost back" href="#">← Desk</a>')
    + '<div class="head"><div><div class="kicker"><span class="tag ember">' + KIND[s.every] + '</span>' + (s.paused ? '<span class="tag cancelled">Paused</span>' : "") + '<span class="note">' + esc(when) + ' · ' + FORMAT_LINE[t.format] + ', first to ' + t.games_to_win + '</span></div><h1>' + esc(s.title) + '</h1></div>'
    + '<button id="pause">' + (s.paused ? "Resume series" : "Pause series") + '</button><button id="settings">Settings</button><a class="button" href="/s/' + encodeURIComponent(id) + '">Series page</a></div>';
  const n = d.now;
  html += '<section class="panel hot" style="flex-direction: row; flex-wrap: wrap; gap: 20px; align-items: center"><div style="flex: 1 1 280px; display: flex; flex-direction: column; gap: 6px"><span class="small" style="font-weight: 600; letter-spacing: .1em">NOW</span>'
    + (n ? '<strong style="font-size: 24px">' + esc(n.title) + '</strong><span class="dim" style="font-size: 14px">' + esc(STATES[n.state]) + ' · ' + plural(n.players, "player") + (n.sets ? ' · ' + n.done + ' of ' + n.sets + ' sets done' : n.starts_at ? ' · starts ' + esc(day(n.starts_at) + " " + clockTime(n.starts_at)) : "") + '</span></div><div class="actions"><a class="button primary" href="#' + encodeURIComponent(n.id) + '">Run it</a><a class="button" href="/t/' + encodeURIComponent(n.id) + '">Bracket page</a></div>'
      : '<strong style="font-size: 20px">Nothing on right now</strong><span class="dim" style="font-size: 14px">' + (d.ahead[0] ? "Next: " + esc(d.ahead[0].title) + ", " + esc(day(d.ahead[0].starts_at)) : "No events made yet.") + '</span></div>')
    + '</section>';
  const opens = (w) => new Date(Date.parse(w.starts_at) - s.sign_ups_hours * 3600000);
  const week = (w) => {
    if (w.skipped !== null) return '<div class="wk off"><strong class="dim">' + esc(day(w.starts_at)) + '</strong><span style="color: var(--pending)">Skipped' + (w.skipped ? ": " + esc(w.skipped) : "") + '</span><span class="links"><button data-restore="' + esc(w.id) + '">Bring back</button></span></div>';
    const state = w.state === "sign_ups" || w.state === "check_in" ? '<span style="color: var(--success)">' + esc(STATES[w.state]) + '</span>' : '<span class="dim">' + (w.starts_at ? "Sign-ups open " + esc(day(opens(w).toISOString())) : "Planned") + '</span>';
    return '<div class="wk"><strong>#' + (w.n ?? "") + ' · ' + esc(day(w.starts_at)) + '</strong>' + state + (w.moved ? '<span style="color: var(--pending)">Moved to ' + esc(clockTime(w.starts_at)) + '</span>' : "") + (w.players ? '<span class="dim">' + plural(w.players, "player") + ' signed up</span>' : "")
      + '<span class="links"><a class="button" href="#' + encodeURIComponent(w.id) + '">Open</a><button class="ghost" data-move="' + esc(w.id) + '" data-at="' + esc(w.starts_at ?? "") + '">Edit time</button><button class="ghost" data-skip="' + esc(w.id) + '" data-title="' + esc(w.title) + '">Skip</button></span></div>';
  };
  html += '<section class="panel"><div class="bar"><h2>On the calendar</h2><span class="small">' + plural(s.weeks_ahead ?? (s.every === "monthly" ? 5 : 4), "week") + ' ahead, made by the series</span><button id="next">Add the next one now</button></div>'
    + (d.ahead.length ? '<div class="weeks">' + d.ahead.map(week).join("") + '</div>' : '<p class="note">' + (s.paused ? "Paused: the series makes no events until you resume it." : "The series makes its events within a minute.") + '</p>') + '</section>';
  const past = [...d.past].reverse();
  const most = Math.max(1, ...past.map((p) => p.players));
  const chart = past.length ? '<div class="chart" role="img" aria-label="Players per event, last ' + past.length + ': ' + past.map((p) => p.players).join(", ") + '">' + past.map((p, i) => '<i' + (i === past.length - 1 ? ' class="last"' : "") + ' style="height: ' + Math.round((p.players / most) * 100) + '%" title="' + esc(p.title) + ': ' + p.players + '"></i>').join("") + '</div><span class="small">Players per event, last ' + past.length + '</span>' : "";
  const pastCard = '<section class="panel wide"><h2>Past events</h2>' + chart + (d.past.length ? '<div class="table"><table><thead><tr><th>Event</th><th class="narrow-off">Date</th><th>Players</th><th>Winner</th><th></th></tr></thead><tbody>' + d.past.slice(0, 5).map((p) => '<tr><td>' + esc(p.title.replace(s.title + " ", "")) + '</td><td class="narrow-off">' + esc(day(p.starts_at)) + '</td><td>' + p.players + '</td><td><b>' + esc(p.winner ?? "–") + '</b></td><td><a class="button" href="/t/' + encodeURIComponent(p.id) + '">Results</a></td></tr>').join("") + '</tbody></table></div>' + (d.past.length > 5 ? '<p class="actions"><a class="button ghost" href="/s/' + encodeURIComponent(id) + '">All past events</a></p>' : "") : '<p class="note">No event finished yet.</p>') + '</section>';
  const gets = [
    FORMAT_LINE[t.format][0].toUpperCase() + FORMAT_LINE[t.format].slice(1) + ", first to " + t.games_to_win + (t.team ? ", " + t.team.size + "v" + t.team.size + " " + (t.team.mode === "crew" ? "crew battle" : "points") : ""),
    (t.cap ? "Up to " + t.cap + " players" : "Any number of players") + (t.check_in ? ", check-in " + s.check_in_minutes + " min before" : ", no check-in"),
    "Sign-ups open " + (s.sign_ups_hours % 24 ? s.sign_ups_hours + " hours" : plural(s.sign_ups_hours / 24, "day")) + " before",
    t.tier ? "Points tier: " + t.tier + (league ? " in " + league.title : "") : league ? "Counts for " + league.title : "Not in a league",
    t.description ? "Rules: " + t.description.split("\\n")[0].slice(0, 80) : "No rules text",
  ];
  const firstOpen = d.now && d.now.state !== "live" ? d.now : d.ahead.find((w) => w.state === "sign_ups" || w.state === "check_in");
  const getsCard = '<section class="panel"><div class="bar"><h2>Every event gets</h2><button id="template">Edit</button></div><ul class="plain">' + gets.map((g) => '<li>' + esc(g) + '</li>').join("") + '</ul><span class="small">A change applies to events not open yet' + (firstOpen ? "; you choose whether " + esc(firstOpen.title.replace(s.title + " ", "")) + " takes it too" : "") + '.</span></section>';
  const discord = '<section class="panel"><h2>Discord</h2><div class="line"><span class="dot' + (t.discord ? " on" : "") + '"></span><span class="grow">' + (t.discord ? "Posting to a Discord channel" : "Not posting to Discord") + '</span><button id="webhook">' + (t.discord ? "Change" : "Set up") + '</button></div><span class="small">Announcement, sign-ups, check-in pings, reminder, sets and podium.</span></section>';
  const regulars = '<section class="panel"><h2>Regulars</h2><span class="dim" style="font-size: 14px">' + (d.regulars.length ? d.regulars.map((r) => esc(r.name) + " " + r.events).join(" · ") : "Nobody yet.") + '</span></section>';
  $("desk").innerHTML = html + '<div class="cols">' + pastCard + '<div class="side">' + getsCard + discord + regulars + '</div></div></div>';

  const again = () => seriesDash(id);
  $("pause").onclick = async () => { await api("PATCH", S, { paused: !s.paused }); again(); };
  $("next").onclick = async () => { await api("POST", S + "/next"); again(); };
  for (const b of document.querySelectorAll("[data-skip]")) b.onclick = async () => {
    const f = await formDialog("Skip " + b.dataset.title + "?", "Its event is cancelled and the series does not make that week again. You can bring it back.", '<label style="flex-direction: column; align-items: stretch">Reason, shown on the calendar <input name="reason" maxlength="100" placeholder="holidays"></label>', "Skip this week");
    if (f) { await api("POST", S + "/skip", { tournament: b.dataset.skip, reason: f.reason.value }); again(); }
  };
  for (const b of document.querySelectorAll("[data-restore]")) b.onclick = async () => { await api("POST", S + "/restore", { tournament: b.dataset.restore }); again(); };
  for (const b of document.querySelectorAll("[data-move]")) b.onclick = async () => {
    const f = await formDialog("Move this week", "Your time, " + ZONE + ". Players see it in theirs; sign-ups and check-in follow the new start.", '<label style="flex-direction: column; align-items: stretch">Starts <input name="at" type="datetime-local" required value="' + esc(localInput(b.dataset.at)) + '"></label>', "Move");
    if (f) { await api("PATCH", T(b.dataset.move), { starts_at: new Date(f.at.value).toISOString() }); again(); }
  };
  $("webhook").onclick = async () => {
    const f = await formDialog("Discord channel", "Paste the channel's webhook (Channel settings, Integrations, Webhooks). Leave it empty to stop posting.", '<label style="flex-direction: column; align-items: stretch">Webhook <input name="hook" type="url" placeholder="https://discord.com/api/webhooks/…" autocomplete="off"></label>');
    if (f) { await api("PATCH", S, { template: { discord_webhook: f.hook.value.trim() || null } }); again(); }
  };
  $("template").onclick = async () => {
    const f = await formDialog("Every event gets", "Events not open yet take the change.", '<fieldset class="choice"><legend>Format</legend>' + Object.entries(FORMAT_LINE).filter(([v]) => !t.team || v === "single" || v === "double").map(([v, l]) => '<label><input type="radio" name="format" value="' + v + '"' + (t.format === v ? " checked" : "") + '> ' + l[0].toUpperCase() + l.slice(1) + '</label>').join("") + '</fieldset>'
      + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Every set first to <input name="games_to_win" type="number" min="1" max="10" required value="' + t.games_to_win + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Most players <input name="cap" type="number" min="2" max="1024" placeholder="any" value="' + (t.cap ?? "") + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Points tier <input name="tier" pattern="[A-Za-z0-9_-]{1,64}" placeholder="none" value="' + esc(t.tier ?? "") + '"></label></div>'
      + '<label><input name="check_in" type="checkbox"' + (t.check_in ? " checked" : "") + '> Check-in before the bracket</label>'
      + '<label style="flex-direction: column; align-items: stretch">Rules <textarea name="description" rows="4" maxlength="4000">' + esc(t.description ?? "") + '</textarea></label>'
      + (firstOpen ? '<label><input name="apply_open" type="checkbox"> ' + esc(firstOpen.title) + ' takes it too (its sign-ups are open)</label>' : ""));
    if (!f) return;
    await api("PATCH", S, { template: { format: f.format.value, games_to_win: Number(f.games_to_win.value), cap: f.cap.value ? Number(f.cap.value) : null, tier: f.tier.value || null, check_in: f.check_in.checked, description: f.description.value }, apply_open: !!f.apply_open?.checked });
    again();
  };
  $("settings").onclick = async () => {
    const f = await formDialog("Series settings", "Times are yours, " + ZONE + ". New events follow them; the ones made keep their dates until you move them.", '<label style="flex-direction: column; align-items: stretch">Title <input name="title" maxlength="90" required value="' + esc(s.title) + '"></label>'
      + (s.every === "monthly" ? "" : '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Day <select name="weekday">' + WEEKDAYS.map((w, i) => '<option value="' + i + '"' + (i === local.weekday ? " selected" : "") + '>' + w + '</option>').join("") + '</select></label><label style="flex-direction: column; align-items: stretch; flex: 1">Time <input name="time" type="time" required value="' + local.time + '"></label></div>')
      + '<div class="row" style="gap: 12px"><label style="flex-direction: column; align-items: stretch; flex: 1">Weeks ahead <input name="weeks_ahead" type="number" min="1" max="12" value="' + (s.weeks_ahead ?? (s.every === "monthly" ? 5 : 4)) + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Sign-ups open, hours before <input name="sign_ups_hours" type="number" min="1" max="720" value="' + s.sign_ups_hours + '"></label><label style="flex-direction: column; align-items: stretch; flex: 1">Check-in, minutes before <input name="check_in_minutes" type="number" min="5" max="1440" value="' + s.check_in_minutes + '"></label></div>'
      + '<label style="flex-direction: column; align-items: stretch">League <select name="league"><option value="">None</option>' + leagueList.leagues.filter((l) => ME.admin || l.organizers.includes(ME.discord)).map((l) => '<option value="' + esc(l.id) + '"' + (l.id === s.league ? " selected" : "") + '>' + esc(l.title) + '</option>').join("") + '</select></label>');
    if (!f) return;
    const at = f.weekday ? utcSchedule(Number(f.weekday.value), f.time.value) : {};
    await api("PATCH", S, { title: f.title.value, ...at, weeks_ahead: Number(f.weeks_ahead.value), sign_ups_hours: Number(f.sign_ups_hours.value), check_in_minutes: Number(f.check_in_minutes.value), league: f.league.value || null });
    again();
  };
}
`;
