export const name = "session-sidebar";

const unusedOptions = ["space_marks", "helpers"];

export function pruneUnusedSidebarOptions(layout) {
  if (!layout.options) return layout;
  const inherited = unusedOptions.filter(id => Object.hasOwn(layout.options, id) && !layout.options[id]?.set);
  if (!inherited.length) return layout;
  const options = { ...layout.options };
  for (const id of inherited) delete options[id];
  return { ...layout, options };
}

export function adaptLayout(original) {
  const result = JSON.parse(JSON.stringify(original));
  const sidebar = result.children?.find(child => child.id === "sidebar");
  const position = sidebar?.children?.findIndex(child => child.id === "sidebar-lists");
  if (position === undefined || position < 0) {
    throw new Error("This Herdr main layout has no sidebar-lists block; leaving your layouts untouched.");
  }
  result.name = "Session Sidebar";
  result.divider ??= { width: 1, color: "border" };
  sidebar.children[position] = {
    id: "sidebar-lists",
    type: "block",
    size: { weight: 1 },
    content: { mod: name },
  };
  return pruneUnusedSidebarOptions(result);
}
