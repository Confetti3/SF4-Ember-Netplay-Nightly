// The testers' own reports on the guide pages (`qa/`): a signed-in tester marks
// each test pass, fail or blocked with a note, sees their own marks, and an
// admin reads everyone's, per test, on the admin desk's "Test results".
import type { IncomingMessage } from "node:http";

import { fail, readJson, type Json, type Route } from "./http.ts";
import { allTests, BUILD } from "./qa/index.ts";
import { ROLES, TEST_ID } from "./qa/shared.ts";
import type { Actor } from "./server.ts";
import type { QaResult, Store } from "./store.ts";

export interface QaContext {
  store: Store;
  signedIn: (request: IncomingMessage) => Actor;
  now: () => string;
}

const RESULTS = ["pass", "fail", "blocked"] as const;
const MAX_NOTE = 1000;
/** A build label: "Build 11", "11-rc2". */
const BUILD_LABEL = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;

export function qaRoutes({ store, signedIn, now }: QaContext): Route[] {
  const tests = allTests();
  const tester = (request: IncomingMessage) => {
    const who = signedIn(request);
    return who.discord ? { discord: who.discord, name: who.name ?? who.discord } : fail(400, "sign in with Discord to report");
  };
  const buildOf = (value: unknown) => (value === undefined || value === null || value === "" ? BUILD : typeof value === "string" && BUILD_LABEL.test(value) ? value : fail(400, "build is a short label"));
  const known = (id: string) => (TEST_ID.test(id) ? tests.get(id) : undefined) ?? fail(404, `no test ${id}`);

  return [
    // Your own results, every build.
    ["GET", /^\/qa\/mine$/, (request) => [200, { build: BUILD, results: store.qaOf(tester(request).discord).map(({ test, result, note, build, at }) => ({ test, result, note, build, at })) }]],
    [
      "PUT",
      /^\/qa\/results\/([A-Z][0-9]{1,3})$/,
      async (request, [id]) => {
        const who = tester(request);
        const body = await readJson(request);
        const test = known(id!);
        const result = RESULTS.find((each) => each === body.result) ?? fail(400, "result is pass, fail or blocked");
        if (body.note !== undefined && typeof body.note !== "string") fail(400, "note is text");
        const note = ((body.note as string | undefined) ?? "").trim();
        if (note.length > MAX_NOTE) fail(400, `the note is at most ${MAX_NOTE} characters`);
        const row: QaResult = { ...who, test: test.id, role: test.role, build: buildOf(body.build), result, note, at: now() };
        store.qaSet(row);
        return [200, { test: row.test, result, note, build: row.build, at: row.at }];
      },
    ],
    [
      "DELETE",
      /^\/qa\/results\/([A-Z][0-9]{1,3})$/,
      (request, [id], url) => {
        const who = tester(request);
        const test = known(id!);
        store.qaClear(who.discord, test.id, buildOf(url.searchParams.get("build")));
        return [200, {}];
      },
    ],
    // Admins: per test, counts and notes, newest report first.
    [
      "GET",
      /^\/qa\/results$/,
      (request, _, url) => {
        const who = signedIn(request);
        if (!who.admin && !who.operator) fail(403, "only admins may read the test results");
        const role = url.searchParams.get("role") || undefined;
        if (role && !(ROLES as readonly string[]).includes(role)) fail(400, `role is one of ${ROLES.join(", ")}`);
        const build = url.searchParams.get("build") || undefined;
        const rows = store.qaAll(role, build);
        const byTest = new Map<string, QaResult[]>();
        for (const row of rows) byTest.set(row.test, [...(byTest.get(row.test) ?? []), row]);
        const answer = [...byTest].map(([id, list]) => {
          const test = tests.get(id);
          const counts = { pass: 0, fail: 0, blocked: 0 };
          for (const row of list) counts[row.result]++;
          return {
            test: id,
            role: list[0]!.role,
            title: test?.title ?? id,
            later: !!test?.later,
            counts,
            last: list[0]!.at,
            reports: list.map(({ name, discord, result, note, build, at }) => ({ name, discord, result, note, build, at })),
          };
        });
        // Newest report first; the tests nobody reported follow, so a gap shows.
        answer.sort((a, b) => b.last.localeCompare(a.last) || a.test.localeCompare(b.test));
        const unreported = [...tests.values()]
          .filter((test) => !byTest.has(test.id) && (!role || test.role === role))
          .map(({ id, title, role: own, later }) => ({ test: id, role: own, title, later: !!later }));
        return [200, { build: BUILD, builds: store.qaBuilds(), tests: answer, unreported } satisfies Json];
      },
    ],
  ];
}
