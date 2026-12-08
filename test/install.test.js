import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGitStatus } from "../mod/model.js";
import { adaptLayout } from "../scripts/layout.mjs";

const script = fileURLToPath(new URL("../scripts/install.mjs", import.meta.url));
const original = JSON.stringify({
  name: "Main",
  options: {
    pane_gaps: { default: "off" }, sidebar_button: { default: "rail" },
    space_marks: { default: "color" }, helpers: { default: "show" },
  },
  children: [{ id: "sidebar", children: [{ id: "sidebar-lists" }] }, { id: "work" }],
});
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
  const theme = join(dir, "themes/sidebar-charcoal.json");
  writeFileSync(stock, original);
  const install = (...args) => spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, HERDR_APP_HOME: dir }, encoding: "utf8",
  });
  assert.equal(install().status, 0);
  assert.deepEqual(readFileSync(theme), readFileSync(new URL("../themes/sidebar-charcoal.json", import.meta.url)));
  assert.equal(readFileSync(stock, "utf8"), original);
  assert.equal(JSON.parse(readFileSync(layout)).children[0].children[0].content.mod, "session-sidebar");
  const changed = JSON.parse(readFileSync(layout));
  assert.deepEqual(changed.options, { pane_gaps: { default: "off" }, sidebar_button: { default: "rail" } });
  changed.children[0].size = {px: 300};
  writeFileSync(layout, JSON.stringify(changed));
  assert.equal(install().status, 0);
  assert.deepEqual(JSON.parse(readFileSync(layout)), changed);
  const extension = join(dir, "mods/session-sidebar/local.js");
  writeFileSync(extension, "// User-owned sample file");
  assert.equal(install("--remove").status, 0);
  assert.equal(existsSync(layout), false);
  assert.deepEqual(readFileSync(theme), readFileSync(new URL("../themes/sidebar-charcoal.json", import.meta.url)));
  assert.equal(existsSync(join(dir, "mods/session-sidebar/.session-sidebar-theme")), false);
  assert.equal(existsSync(extension), true);
  assert.equal(readFileSync(stock, "utf8"), original);
});

test("reinstall removes only unused options from an existing sidebar layout", t => {
  const dir = fixture(t);
  for (const path of ["layouts", "mods"]) mkdirSync(join(dir, path));
  const stock = join(dir, "layouts/main.json");
  const layout = join(dir, "layouts/session-sidebar.json");
  writeFileSync(stock, original);
  const existing = adaptLayout(JSON.parse(original));
  existing.children[0].size = { px: 303 };
  existing.theme = { dark: "sidebar-charcoal", light: "paper" };
  existing.options.pane_gaps.default = "8";
  existing.options.sidebar_button.default = "hide";
  existing.options.custom = { default: "user-setting" };
  existing.options.helpers = { default: "folded", set: { folded: { work: { shown: false } } } };
  writeFileSync(layout, JSON.stringify({ ...existing, options: {
    ...existing.options, space_marks: { default: "letter" },
  } }));
  chmodSync(layout, 0o664);
  const install = () => execFileSync(process.execPath, [script], { env: { ...process.env, HERDR_APP_HOME: dir } });
  install();
  assert.deepEqual(JSON.parse(readFileSync(layout)), existing);
  if (process.platform !== "win32") assert.equal(statSync(layout).mode & 0o777, 0o664);
  assert.equal(readFileSync(stock, "utf8"), original);
  const formatted = JSON.stringify(existing);
  writeFileSync(layout, formatted);
  install();
  assert.equal(readFileSync(layout, "utf8"), formatted);
});

for (const [kind, createLink] of [["symbolic", symlinkSync], ["hard", linkSync]]) {
  test(`option cleanup refuses to replace a user-managed ${kind} layout link`, t => {
    const dir = fixture(t);
    for (const path of ["layouts", "mods"]) mkdirSync(join(dir, path));
    writeFileSync(join(dir, "layouts/main.json"), original);
    const target = join(dir, "custom.json");
    const existing = adaptLayout(JSON.parse(original));
    existing.options.helpers = { default: "folded" };
    const unchanged = JSON.stringify(existing);
    writeFileSync(target, unchanged);
    const layout = join(dir, "layouts/session-sidebar.json");
    createLink(target, layout);
    const run = spawnSync(process.execPath, [script], { env: { ...process.env, HERDR_APP_HOME: dir }, encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Not replacing a linked or non-regular layout/);
    if (kind === "symbolic") assert.equal(readlinkSync(layout), target);
    else assert.equal(statSync(layout).ino, statSync(target).ino);
    assert.equal(readFileSync(target, "utf8"), unchanged);
    assert.equal(existsSync(join(dir, "mods/session-sidebar")), false);
  });
}

test("reinstall and removal preserve pre-existing and user-edited themes", t => {
  for (const preExisting of [true, false]) {
    const dir = fixture(t);
    for (const path of ["layouts", "mods", "themes"]) mkdirSync(join(dir, path));
    writeFileSync(join(dir, "layouts/main.json"), original);
    const theme = join(dir, "themes/sidebar-charcoal.json");
    const local = preExisting
      ? readFileSync(new URL("../themes/sidebar-charcoal.json", import.meta.url), "utf8")
      : JSON.stringify({ background: "#101018" });
    const install = (...args) => execFileSync(process.execPath, [script, ...args], {
      env: { ...process.env, HERDR_APP_HOME: dir },
    });
    if (preExisting) writeFileSync(theme, local);
    install();
    if (!preExisting) writeFileSync(theme, local);
    install();
    assert.equal(readFileSync(theme, "utf8"), local);
    install("--remove");
    assert.equal(readFileSync(theme, "utf8"), local);
  }
});

for (const [kind, target] of [["dangling", "missing.json"], ["self-referencing", "sidebar-charcoal.json"]]) {
  test(`installation skips a ${kind} theme link without following it`, t => {
    const dir = fixture(t);
    for (const path of ["layouts", "mods", "themes"]) mkdirSync(join(dir, path));
    writeFileSync(join(dir, "layouts/main.json"), original);
    const theme = join(dir, "themes/sidebar-charcoal.json");
    symlinkSync(target, theme);
    execFileSync(process.execPath, [script], { env: { ...process.env, HERDR_APP_HOME: dir } });
    assert.equal(readlinkSync(theme), target);
    assert.equal(existsSync(join(dir, "mods/session-sidebar/.session-sidebar-theme")), false);
    assert.equal(existsSync(join(dir, "layouts/session-sidebar.json")), true);
  });
}

test("theme updates require an unchanged regular file from a previous install", t => {
  const dir = fixture(t);
  for (const path of ["layouts", "mods", "themes"]) mkdirSync(join(dir, path));
  writeFileSync(join(dir, "layouts/main.json"), original);
  const theme = join(dir, "themes/sidebar-charcoal.json");
  const receipt = join(dir, "mods/session-sidebar/.session-sidebar-theme");
  const old = JSON.stringify({ background: "#181818" });
  const bundled = readFileSync(new URL("../themes/sidebar-charcoal.json", import.meta.url), "utf8");
  const install = () => execFileSync(process.execPath, [script], { env: { ...process.env, HERDR_APP_HOME: dir } });
  install();
  writeFileSync(receipt, old);
  writeFileSync(theme, old);
  install();
  assert.equal(readFileSync(theme, "utf8"), bundled);
  assert.equal(readFileSync(receipt, "utf8"), bundled);
  writeFileSync(receipt, old);
  const edited = JSON.stringify({ background: "#202028" });
  writeFileSync(theme, edited);
  install();
  assert.equal(readFileSync(theme, "utf8"), edited);
  assert.equal(readFileSync(receipt, "utf8"), old);
  rmSync(theme);
  writeFileSync(join(dir, "themes/linked.json"), old);
  symlinkSync("linked.json", theme);
  install();
  assert.equal(readlinkSync(theme), "linked.json");
  assert.equal(readFileSync(theme, "utf8"), old);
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

test("layout separates the sidebar and replaces its list without editing the source", () => {
  const input = { name: "Herdr", children: [{ id: "sidebar", children: [{ id: "top" }, { id: "sidebar-lists" }, { id: "footer" }] }, { id: "work" }] };
  const result = adaptLayout(input);
  assert.equal(input.name, "Herdr");
  assert.equal(input.divider, undefined);
  assert.deepEqual(result.divider, { width: 1, color: "border" });
  assert.equal(result.children[0].children[1].content.mod, "session-sidebar");
  assert.deepEqual(result.children[0].children[0], input.children[0].children[0]);
  assert.deepEqual(result.children[1], input.children[1]);
  assert.throws(() => adaptLayout({}));
});
