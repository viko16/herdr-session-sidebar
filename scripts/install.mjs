import { chmod, lstat, mkdir, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { adaptLayout, name, pruneUnusedSidebarOptions } from "./layout.mjs";

const home = resolve(process.env.HERDR_APP_HOME ?? join(homedir(), ".config", "herdr-app"));
const layout = join(home, "layouts", `${name}.json`);
const mod = join(home, "mods", name);
const source = fileURLToPath(new URL("../mod/", import.meta.url));
const themeFile = "sidebar-charcoal.json";
const themeDir = join(home, "themes");
const themePath = join(themeDir, themeFile);
// Keep the installed palette to distinguish our copy from a user's theme or edits.
const themeReceipt = join(mod, ".session-sidebar-theme");
const marker = "herdr-session-sidebar\n";
const options = process.argv.slice(2);

async function read(path) {
  try { return await readFile(path, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function installedLayout() {
  const raw = await read(layout);
  if (raw === null) return null;
  const current = JSON.parse(raw);
  if (current.children?.some(node => node.id === "sidebar" &&
    node.children?.some(child => child.id === "sidebar-lists" && child.content?.mod === name))) return current;
  throw new Error(`An unrelated layout already exists: ${layout}`);
}

async function atomic(path, source, mode) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, source, { flag: "wx", mode: mode === undefined ? undefined : 0o600 });
  try {
    if (mode !== undefined) await chmod(tmp, mode);
    await rename(tmp, path);
  } finally { await rm(tmp, { force: true }); }
}

async function installedMod() {
  const names = await readdir(mod).catch(error => { if (error.code === "ENOENT") return null; throw error; });
  if (!names) return false;
  if (await read(join(mod, ".session-sidebar-owned")) !== marker) {
    throw new Error(`An unrelated mod already exists: ${mod}`);
  }
  return true;
}

async function installTheme() {
  const palette = await readFile(new URL(`../themes/${themeFile}`, import.meta.url), "utf8");
  const previous = await read(themeReceipt);
  await mkdir(themeDir, { recursive: true });
  try {
    await writeFile(themePath, palette, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (previous === null || previous === palette) return;
    try {
      if (!(await lstat(themePath)).isFile() || await read(themePath) !== previous) return;
    } catch (error) {
      if (["ENOENT", "EACCES", "EPERM"].includes(error.code)) return;
      throw error;
    }
    await atomic(themePath, palette);
  }
  await atomic(themeReceipt, palette);
}

async function main() {
  const remove = options.length === 1 && options[0] === "--remove";
  if (options.length && !remove) throw new Error("Usage: node scripts/install.mjs [--remove]");
  const current = await installedLayout();
  const hasMod = await installedMod();
  if (remove) {
    for (const file of hasMod ? ["main.js", "model.js", "mod.json"] : []) {
      await rm(join(mod, file), { force: true });
    }
    if (hasMod) {
      // The theme is profile-wide and may still be used by another layout.
      await rm(themeReceipt, { force: true });
      const left = await readdir(mod);
      if (left.length === 1 && left[0] === ".session-sidebar-owned") {
        await rm(join(mod, ".session-sidebar-owned"));
        await rmdir(mod);
      }
    }
    if (current) await rm(layout);
    console.log("Session Sidebar removed. Themes, other layouts, and app settings were left alone.");
    return;
  }
  let next;
  if (current) {
    next = pruneUnusedSidebarOptions(current);
  } else {
    const stock = await read(join(home, "layouts", "main.json"));
    if (!stock) throw new Error("Open Herdr once to seed its built-in layout, then try again.");
    next = adaptLayout(JSON.parse(stock));
  }
  const updateLayout = next !== current;
  let layoutMode;
  if (updateLayout) {
    const entry = await lstat(layout).catch(error => { if (error.code === "ENOENT") return null; throw error; });
    if (entry && (!entry.isFile() || entry.nlink > 1)) throw new Error(`Not replacing a linked or non-regular layout: ${layout}`);
    if (entry) layoutMode = entry.mode & 0o777;
  }
  const files = await Promise.all(["model.js", "main.js", "mod.json"].map(async file => [file, await readFile(join(source, file))]));
  if (!hasMod) {
    await mkdir(mod);
    await writeFile(join(mod, ".session-sidebar-owned"), marker, { flag: "wx" });
  }
  for (const [file, contents] of files) await atomic(join(mod, file), contents);
  if (updateLayout) await atomic(layout, JSON.stringify(next, null, 2) + "\n", layoutMode);
  await installTheme();
  console.log('Installed Session Sidebar. To try it: herdr-app do layout.switch \'{"name":"session-sidebar"}\'');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
