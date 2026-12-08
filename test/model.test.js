import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { sessions, groupedSessions, machineFilters, parseGitStatus, probeAll } from "../mods/session-sidebar/model.js";

const now = new Date(2026, 11, 8, 16).getTime();
const ts = (day, hour = 9) => new Date(2026, 11, day, hour).getTime();
const tab = (id, at, extras = {}) => ({ id, name: id, named: true, changed_at: at, ...extras });
const groups = (rows, opts = {}) => groupedSessions(rows, { now, ...opts });
const list = (result, group) => result[group].map(row => row.tab.id);

test("machine filters recover when a selected remote and its spaces disappear", () => {
  const known = [{ name: "lab", layout: "connecting" }];
  assert.deepEqual([...machineFilters([], known, "lab").available], [[null, "ready"], ["lab", "connecting"]]);
  assert.equal(machineFilters([], known, "lab").selected, "lab");
  assert.equal(machineFilters([{ machine: "lab" }], [], "lab").selected, "lab");
  assert.equal(machineFilters([], [], "lab").selected, undefined);
  assert.equal(machineFilters([], [], null).selected, null);
});
const base = [
  { id: "a", name: "Web", machine: null, tabs: [
    tab("today", ts(8)), tab("midnight", ts(8, 0)), tab("yesterday", ts(8, 0) - 1),
    tab("d3", ts(6)), tab("old", ts(5)), tab("much-older", new Date(2026, 9, 3).getTime()),
    tab("active", ts(5), { status: "working" }), tab("needs", ts(5), { status: "blocked" }),
    tab("inactive", ts(8, 10), { settled: true }),
  ] },
  { id: "lab/a", name: "Lab", machine: "lab", tabs: [tab("lab/a/t1", ts(8, 15))] },
];

test("live agent groups take priority over dates; open tabs follow normal grouping", () => {
  const rows = sessions(base, [], new Map(), now);
  const result = groups(rows);
  assert.deepEqual(Object.keys(result), ["Needs you", "Working", "Today", "Older"]);
  assert.deepEqual(list(result, "Needs you"), ["needs"]);
  assert.deepEqual(list(result, "Working"), ["active"]);
  assert.deepEqual(list(result, "Today"), ["lab/a/t1", "inactive", "today", "midnight"]);
  assert.deepEqual(list(result, "Older"), ["yesterday", "d3", "old", "much-older"]);
});

test("a closed tab does not appear even with a remembered timestamp and a matching search", () => {
  const closed = tab("closed", ts(8));
  const remembered = new Map([[closed.id, closed.changed_at]]);
  const space = { id: "a", machine: null, tabs: [closed] };
  assert.deepEqual(list(groups(sessions([space], [], remembered, now)), "Today"), ["closed"]);
  space.tabs = [];
  assert.deepEqual(list(groups(sessions([space], [], remembered, now), { query: "closed" }), "Today"), []);
});

test("project and machine filters intersect; search includes older sessions", () => {
  const rows = sessions(base, [], new Map(), now);
  assert.deepEqual(list(groups(rows, { selected: new Set(["a"]), machine: "lab" }), "Today"), []);
  assert.deepEqual(list(groups(rows, { query: "web old", machine: null }), "Older"), ["old", "much-older"]);
  assert.deepEqual(list(groups(rows, { selected: new Set(["a", "lab/a"]) }), "Today"), ["lab/a/t1", "inactive", "today", "midnight"]);
});

test("search matches the visible title of an unnamed terminal and the local machine label", () => {
  const rows = sessions([{ id: "a", name: "Web", machine: null,
    tabs: [tab("shell", ts(8), { named: false, index: 2 })] }], [], new Map(), now);
  assert.equal(rows[0].title, "Web · Terminal 2");
  assert.deepEqual(list(groups(rows, { query: "terminal 2" }), "Today"), ["shell"]);
  assert.deepEqual(list(groups(rows, { query: "this mac", localMachineLabel: "This Mac" }), "Today"), ["shell"]);
  assert.deepEqual(list(groups(rows, { query: "this computer" }), "Today"), ["shell"]);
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
  assert.deepEqual(list(groups(rows), "Older"), ["idle"]);
});

test("real Git porcelain reports local dirty and ahead/behind counts", t => {
  const dir = mkdtempSync(join(tmpdir(), "session-sidebar-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: devNull });
  const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "tracked"), "base\n");
  git("add", "tracked");
  git("commit", "-qm", "base");
  git("branch", "upstream");
  git("branch", "--set-upstream-to=upstream");
  git("switch", "-q", "upstream");
  git("commit", "--allow-empty", "-qm", "upstream");
  git("switch", "-q", "main");
  git("commit", "--allow-empty", "-qm", "local");
  writeFileSync(join(dir, "tracked"), "changed\n");
  writeFileSync(join(dir, "untracked"), "extra\n");
  const output = git("--no-optional-locks", "status", "--porcelain=v2", "--branch", "--ahead-behind", "-z", "--untracked-files=normal");
  assert.deepEqual(parseGitStatus(output), { dirty: 2, ahead: 1, behind: 1 });
});
