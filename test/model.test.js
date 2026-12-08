import test from "node:test";
import assert from "node:assert/strict";
import { sessions, groupedSessions, parseGitStatus, probeAll } from "../mod/model.js";

const now = new Date(2026, 11, 8, 16).getTime();
const ts = (day, hour = 9) => new Date(2026, 11, day, hour).getTime();
const tab = (id, at, extras = {}) => ({ id, name: id, named: true, changed_at: at, ...extras });
const groups = (rows, opts = {}) => groupedSessions(rows, { now, ...opts });
const list = (result, group) => result[group].map(row => row.tab.id);
const base = [
  { id: "a", name: "Web", machine: null, tabs: [
    tab("today", ts(8)), tab("yesterday", ts(7)), tab("d3", ts(6)), tab("old", ts(5)),
    tab("active", ts(5), { status: "working" }), tab("needs", ts(5), { status: "blocked" }),
    tab("put-away", ts(5), { settled: true }), tab("favorite", ts(5)),
  ] },
  { id: "lab/a", name: "Lab", machine: "lab", tabs: [tab("lab/a/t1", ts(8, 15))] },
];

test("urgent and settled groups take priority over the three-day view filter", () => {
  const rows = sessions(base, [], new Map(), now);
  const result = groups(rows, { pinned: new Set(["favorite", "active"]) });
  assert.deepEqual(list(result, "Needs you"), ["needs"]);
  assert.deepEqual(list(result, "Working"), ["active"]);
  assert.deepEqual(list(result, "Pinned"), ["favorite"]);
  assert.deepEqual(list(result, "Today"), ["lab/a/t1", "today"]);
  assert.deepEqual(list(result, "Yesterday"), ["yesterday"]);
  assert.deepEqual(list(result, "Older"), ["d3"]);
  assert.deepEqual(list(result, "Settled"), ["put-away"]);
  assert.deepEqual(list(groups(rows, { recentOnly: false }), "Older"), ["d3", "favorite", "old"]);
});

test("project and machine filters intersect; search can find hidden old sessions", () => {
  const rows = sessions(base, [], new Map(), now);
  assert.deepEqual(list(groups(rows, { selected: new Set(["a"]), machine: "lab" }), "Today"), []);
  assert.deepEqual(list(groups(rows, { query: "web old", machine: null }), "Older"), ["old"]);
  assert.deepEqual(list(groups(rows, { selected: new Set(["a", "lab/a"]) }), "Today"), ["lab/a/t1", "today"]);
  assert.deepEqual(list(groups(rows, { muted: new Set(["active"]) }), "Working"), []);
});

test("native observation, restart fallback and representative agent preserve session identity", () => {
  const s = { id: "a", tabs: [tab("1", null, { named: false, index: 1 }), tab("2", ts(7))] };
  const a = [{ tab: "1", status: "idle", seq: 9, title: "Idle" }, { tab: "1", status: "working", seq: 1, title: "Fix" }];
  const rows = sessions([s], a, new Map([["1", ts(6)], ["2", ts(5)]]), now);
  assert.deepEqual(rows.map(r => [r.title, r.at, r.status]), [["Fix", ts(6), "working"], ["2", ts(7), undefined]]);
});

test("Git counts rename, conflict and untracked records without counting a rename's old path", () => {
  const sample = ["# branch.head main", "# branch.ab +2 -3", "1 .M something", "2 R. new-path", "? old-path", "u UU conflicted", "? new", ""].join("\0");
  assert.deepEqual(parseGitStatus(sample), { dirty: 4, ahead: 2, behind: 3 });
  assert.deepEqual(parseGitStatus("# branch.head (detached)\0"), { dirty: 0, ahead: null, behind: null });
});

test("Git probes are bounded and stop publishing if the sidebar closes", async () => {
  let active = 0;
  let peak = 0;
  let stop = false;
  const results = [];
  await probeAll([1, 2, 3, 4, 5, 6], async target => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 2));
    --active;
    return target;
  }, (_target, result) => { results.push(result); stop = results.length === 2; }, () => stop);
  assert.equal(peak, 3);
  assert.deepEqual(results, [1, 2]);
});

test("a split tab stays Working while another pane is already Done", () => {
  const split = [{ id: "a", name: "Web", machine: null, tabs: [tab("split", ts(8), { status: "done" })] }];
  const panes = [{ tab: "split", status: "done", seq: 3 }, { tab: "split", status: "working", seq: 1 }];
  let rows = sessions(split, panes, new Map(), now);
  assert.deepEqual(list(groups(rows), "Working"), ["split"]);
  panes[1].status = "blocked";
  rows = sessions(split, panes, new Map(), now);
  assert.deepEqual(list(groups(rows), "Needs you"), ["split"]);
  assert.deepEqual(list(groups(rows), "Working"), []);
});

test("after restart, an old remembered idle tab does not jump into Today", () => {
  const restored = [{ id: "a", name: "Web", machine: null, tabs: [tab("idle", null, { status: "idle" })] }];
  const rows = sessions(restored, [], new Map([["idle", ts(5)]]), now);
  assert.deepEqual(list(groups(rows), "Today"), []);
  assert.deepEqual(list(groups(rows, {recentOnly:false}), "Older"), ["idle"]);
});
