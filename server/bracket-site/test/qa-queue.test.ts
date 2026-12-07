// The check-off page's local queue (src/qa/check-queue.ts): what is kept, what is dropped, and who wins.
import assert from "node:assert/strict";
import { test } from "node:test";

import { renderCheck } from "../src/qa/check.ts";
import { QUEUE_SCRIPT } from "../src/qa/check-queue.ts";
import { REGISTRY } from "../src/qa/index.ts";

type Entry = { result: string | null; note: string; at: number; send: boolean };
type Queue = { all(): Record<string, Entry>; get(id: string): Entry | null; put(id: string, entry: Entry): void; drop(id: string, at?: number): void };
const { queueOpen, decide } = new Function(`${QUEUE_SCRIPT}\nreturn { queueOpen, decide };`)() as {
  queueOpen(storage: unknown, key: string): Queue;
  decide(entry: Entry | null, row: { at: string } | null): string;
};

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};
const entry = (over: Partial<Entry> = {}): Entry => ({ result: "fail", note: "x", at: 1000, send: true, ...over });
const row = (ms: number) => ({ at: new Date(ms).toISOString() });

test("entries survive a new page (a new queue on the same storage) and go when dropped", () => {
  const storage = memoryStorage();
  queueOpen(storage, "k").put("A1", entry());
  const again = queueOpen(storage, "k");
  assert.deepEqual(again.get("A1"), entry());
  assert.deepEqual(Object.keys(again.all()), ["A1"]);
  again.drop("A1");
  assert.equal(again.get("A1"), null);
  assert.equal(storage.data.size, 0, "an empty queue leaves no key behind");
});

test("queues of another account, role or build are separate", () => {
  const storage = memoryStorage();
  queueOpen(storage, "Build 11|player|Ann").put("P1", entry());
  assert.equal(queueOpen(storage, "Build 11|player|Bob").get("P1"), null);
  assert.equal(queueOpen(storage, "Build 11|admin|Ann").get("P1"), null);
});

test("dropping with the time of what was sent keeps a newer change made meanwhile", () => {
  const queue = queueOpen(memoryStorage(), "k");
  queue.put("A1", entry({ at: 2000, note: "newer" }));
  queue.drop("A1", 1000);
  assert.equal(queue.get("A1")?.note, "newer");
  queue.drop("A1", 2000);
  assert.equal(queue.get("A1"), null);
});

test("storage that throws or holds garbage falls back to memory", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
  const queue = queueOpen(broken, "k");
  queue.put("A1", entry());
  assert.equal(queue.get("A1")?.note, "x");
  assert.equal(queueOpen(null, "k").all() && Object.keys(queueOpen(null, "k").all()).length, 0);
  const junk = memoryStorage();
  junk.data.set("k", "{not json");
  assert.deepEqual(queueOpen(junk, "k").all(), {});
});

test("the newer of the queued entry and the server's mark wins", () => {
  assert.equal(decide(null, row(5000)), "none");
  assert.equal(decide(entry({ at: 2000 }), null), "send", "the server has nothing");
  assert.equal(decide(entry({ at: 2000 }), row(1000)), "send", "the server's mark is older");
  assert.equal(decide(entry({ at: 2000 }), row(3000)), "drop", "a mark made later elsewhere is kept");
  assert.equal(decide(entry({ result: null, at: 2000 }), row(1000)), "send", "taking a mark back is sent");
  assert.equal(decide(entry({ result: null, at: 2000 }), null), "drop", "nothing to take back");
  assert.equal(decide(entry({ result: null, at: 2000 }), row(3000)), "drop");
});

test("a half-typed note with no mark comes back, unless the server has a mark by then", () => {
  const draft = entry({ result: null, note: "half a thou", send: false });
  assert.equal(decide(draft, null), "draft");
  assert.equal(decide(draft, row(500)), "drop", "an older mark from another device: the draft has no mark to send");
  assert.equal(decide(draft, row(5000)), "drop");
});

test("the check-off page carries the queue, keyed by build, role and account", () => {
  const html = renderCheck(REGISTRY.guides.player, REGISTRY, { name: "Ann", signIn: true, here: "/desk/qa/player/check" });
  assert.match(html, /"account":"Ann"/);
  assert.match(html, /function queueOpen\(/);
  assert.match(html, /\["ember-qa", CK\.build, CK\.role, CK\.account\]/);
  assert.match(html, /decide\(entry, row\)/);
  for (const script of [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]) new Function(script[1]!);
});
