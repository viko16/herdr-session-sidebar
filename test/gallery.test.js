import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Gallery package wires the sidebar into the bundled layout", () => {
  const layout = JSON.parse(read("layouts/session-sidebar.json"));
  const sidebar = layout.children.find(node => node.id === "sidebar");
  assert.equal(layout.title, "Session Sidebar");
  assert.deepEqual(Object.keys(layout.options).sort(), ["pane_gaps", "sidebar_button"]);
  assert.equal(sidebar.children.find(node => node.id === "sidebar-lists").content.mod, "session-sidebar");
  assert.equal(JSON.parse(read("mods/session-sidebar/mod.json")).place, "none");
  assert.ok(read("mods/session-sidebar/main.js").length);
  assert.ok(read("mods/session-sidebar/model.js").length);
});

test("Gallery package includes a recipe, PNG preview, and optional palette", () => {
  assert.match(read("RECIPE.md"), /^# Session Sidebar\b/);
  const preview = readFileSync(new URL("../preview.png", import.meta.url));
  assert.equal(preview.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.match(JSON.parse(read("themes/sidebar-charcoal.json")).background, /^#[0-9a-f]{6}$/i);
});
