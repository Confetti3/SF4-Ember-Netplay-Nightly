// The admin desk's "Test results" section (admin-page.ts): per test the counts
// and the testers' notes, filtered by role and build, newest first. It runs in
// the admin page's script and uses its helpers ($, api, esc, tag, when, route).
export const QA_RESULTS_VIEW = `const QA_ROLES = [["", "All roles"], ["admin", "Admin"], ["organizer", "Organizer"], ["streamer", "Streamer"], ["player", "Player"], ["spectator", "Spectator"]];
const QA_MARK = { pass: "live", fail: "bad", blocked: "planned" };
async function qa(params) {
  const q = new URLSearchParams(params);
  const o = await api("GET", "/qa/results?" + q);
  const role = q.get("role") || "";
  const build = q.get("build") || "";
  const reports = (t) => t.reports.map((r) => '<li>' + tag(QA_MARK[r.result], r.result) + ' <b>' + esc(r.name) + '</b> <span class="note">' + esc(r.build) + ' · ' + esc(when(r.at)) + '</span>' + (r.note ? '<br>' + esc(r.note) : "") + '</li>').join("");
  const row = (t) => '<tr><td><b>' + esc(t.test) + '</b></td><td>' + esc(t.title) + (t.later ? ' ' + tag("planned", "Later") : "") + '</td>'
    + '<td style="white-space: nowrap">' + tag("live", t.counts.pass + " pass") + ' ' + tag("bad", t.counts.fail + " fail") + ' ' + tag("planned", t.counts.blocked + " blocked") + '</td>'
    + '<td><ul style="margin: 0; padding-left: 18px">' + reports(t) + '</ul></td></tr>';
  $("section").innerHTML = '<div class="row"><label class="stack">Role <select id="qa-role">' + QA_ROLES.map(([k, l]) => '<option value="' + k + '"' + (role === k ? " selected" : "") + '>' + l + '</option>').join("") + '</select></label>'
    + '<label class="stack">Build <select id="qa-build"><option value="">All builds</option>' + o.builds.map((b) => '<option value="' + esc(b) + '"' + (build === b ? " selected" : "") + '>' + esc(b) + '</option>').join("") + '</select></label></div>'
    + (o.tests.length ? '<div class="table"><table><thead><tr><th>Test</th><th>Title</th><th>Results</th><th>Reports, newest first</th></tr></thead><tbody>' + o.tests.map(row).join("") + '</tbody></table></div>' : '<p class="note">Nobody has reported here yet.</p>')
    + (o.unreported.length ? '<p class="note">Not reported yet: ' + o.unreported.map((t) => esc(t.test)).join(", ") + '</p>' : "");
  const go = (key, value) => { if (value) q.set(key, value); else q.delete(key); location.hash = "qa" + (q.toString() ? "?" + q : ""); };
  $("qa-role").onchange = (e) => go("role", e.target.value);
  $("qa-build").onchange = (e) => go("build", e.target.value);
}
`;
