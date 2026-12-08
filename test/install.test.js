import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGitStatus } from "../mod/model.js";
import { adaptLayout } from "../scripts/layout.mjs";

const script = fileURLToPath(new URL("../scripts/install.mjs", import.meta.url));
const original = JSON.stringify({ name: "Main", children: [{ id: "sidebar", children: [{ id: "sidebar-lists" }] }, { id: "work" }] });
const fixture = t => {
  const dir = mkdtempSync(join(tmpdir(), "session-sidebar-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("install and removal preserve the stock layout, and reinstall keeps local layout tweaks", t => {
  const dir = fixture(t);
  for (const path of ["layouts", "mods"]) mkdirSync(join(dir, path));
  const stock = join(dir, "layouts/main.json");
  const layout = join(dir, "layouts/session-sidebar.json");
  writeFileSync(stock, original);
  const install = (...args) => spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, HERDR_APP_HOME: dir }, encoding: "utf8",
  });
  assert.equal(install().status, 0);
  assert.equal(readFileSync(stock, "utf8"), original);
  assert.equal(JSON.parse(readFileSync(layout)).children[0].children[0].content.mod, "session-sidebar");
  const changed = JSON.parse(readFileSync(layout));
  changed.children[0].size = {px: 300};
  writeFileSync(layout, JSON.stringify(changed));
  assert.equal(install().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(layout)), changed);
  const extension = join(dir, "mods/session-sidebar/local.js");
  writeFileSync(extension, "// User-owned sample file");
  assert.equal(install("--remove").status, 0);
  assert.equal(existsSync(layout), false);
  assert.equal(existsSync(extension), true);
  assert.equal(readFileSync(stock, "utf8"), original);
});

test("installer refuses to replace another mod with the same folder name", t => {
  const dir = fixture(t);
  mkdirSync(join(dir, "mods/session-sidebar"), { recursive: true });
  mkdirSync(join(dir, "layouts"));
  writeFileSync(join(dir, "layouts/main.json"), original);
  const foreign = join(dir, "mods/session-sidebar/main.js");
  writeFileSync(foreign, "untouched");
  const run = spawnSync(process.execPath, [script], { env: { ...process.env, HERDR_APP_HOME: dir }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /unrelated mod/);
  assert.equal(readFileSync(foreign, "utf8"), "untouched");
  assert.equal(existsSync(join(dir, "layouts/session-sidebar.json")), false);
});

test("real Git porcelain reports local dirty and ahead/behind counts", t => {
  const dir = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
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

test("layout changes only the built-in list slot and never edits the source", () => {
  const input = { name: "Herdr", children: [{ id: "sidebar", children: [{ id: "top" }, { id: "sidebar-lists" }, { id: "footer" }] }, { id: "work" }] };
  const result = adaptLayout(input);
  assert.equal(input.name, "Herdr");
  assert.equal(result.children[0].children[1].content.mod, "session-sidebar");
  assert.deepEqual(result.children[0].children[0], input.children[0].children[0]);
  assert.deepEqual(result.children[1], input.children[1]);
  assert.throws(() => adaptLayout({}));
});
