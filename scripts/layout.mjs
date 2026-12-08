export const name = "session-sidebar";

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
  return result;
}
