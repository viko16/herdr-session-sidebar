import { mkdir, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { adaptLayout, name } from "./layout.mjs";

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

async function owned(path) {
  const raw = await read(path);
  if (raw === null) return false;
  if (path === layout && JSON.parse(raw).children?.some(node => node.id === "sidebar" &&
    node.children?.some(child => child.id === "sidebar-lists" && child.content?.mod === name))) return true;
  throw new Error(`An unrelated layout already exists: ${path}`);
}

async function atomic(path, source) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, source, { flag: "wx" });
  try { await rename(tmp, path); } finally { await rm(tmp, { force: true }); }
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
  const current = await read(themePath);
  if (current === null) {
    await mkdir(themeDir, { recursive: true });
    await writeFile(themePath, palette, { flag: "wx" });
  } else if (previous !== null && current === previous && current !== palette) {
    await atomic(themePath, palette);
  } else {
    return;
  }
  await atomic(themeReceipt, palette);
}

async function main() {
  const remove = options.length === 1 && options[0] === "--remove";
  if (options.length && !remove) throw new Error("Usage: node scripts/install.mjs [--remove]");
  const hasLayout = await owned(layout);
  const hasMod = await installedMod();
  if (remove) {
    for (const file of hasMod ? ["main.js", "model.js", "mod.json"] : []) {
      await rm(join(mod, file), { force: true });
    }
    if (hasMod) {
      const previous = await read(themeReceipt);
      if (previous !== null) {
        if (await read(themePath) === previous) await rm(themePath, { force: true });
        await rm(themeReceipt);
      }
      const left = await readdir(mod);
      if (left.length === 1 && left[0] === ".session-sidebar-owned") {
        await rm(join(mod, ".session-sidebar-owned"));
        await rmdir(mod);
      }
    }
    if (hasLayout) await rm(layout);
    console.log("Session Sidebar removed. Other layouts and app settings were left alone.");
    return;
  }
  const input = await read(join(home, "layouts", "main.json"));
  if (!input) throw new Error("Open Herdr once to seed its built-in layout, then try again.");
  const data = JSON.stringify(adaptLayout(JSON.parse(input)), null, 2) + "\n";
  const files = await Promise.all(["model.js", "main.js", "mod.json"].map(async file => [file, await readFile(join(source, file))]));
  if (!hasMod) {
    await mkdir(mod);
    await writeFile(join(mod, ".session-sidebar-owned"), marker, { flag: "wx" });
  }
  for (const [file, contents] of files) await atomic(join(mod, file), contents);
  if (!hasLayout) await atomic(layout, data);
  await installTheme();
  console.log('Installed Session Sidebar. To try it: herdr-app do layout.switch \'{"name":"session-sidebar"}\'');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
