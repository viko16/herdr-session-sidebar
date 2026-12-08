# Herdr Session Sidebar

A session-first sidebar for [Herdr App](https://github.com/herdrdev/herdr-app).
Filter live tabs across spaces while keeping the built-in terminal, tabs bar,
Files, Changes, keyboard shortcuts, and layout switcher.

- Filter by machine and one or more spaces. Click the magnifier or use
  **Find a session in the sidebar** in the command palette to search by
  title, space, machine, or agent name.
- See **Needs you** and **Working** first. Other open tabs go under **Today** or
  **Older** using local time. Empty groups are hidden.
- Click a row to switch to its tab. Close a tab in Herdr to remove it from the list.
- Project chips show changed paths and commits ahead or behind the local
  upstream ref. The sidebar never fetches. It probes local spaces by default;
  selecting a remote machine also queries Git on that machine.

## Install

Requires Node.js 20+ and a Herdr App installation. Open Herdr once to seed its
default layout, then run from this checkout:

```sh
npm run install:layout
herdr-app do layout.switch '{"name":"session-sidebar"}'
```

The installer creates a separate **Session Sidebar** layout from your installed
`main.json`. It does not switch layouts or change your normal settings. Pass
`HERDR_APP_HOME` to target a different Herdr profile.

The layout keeps **Pane gaps** and **Sidebar button**. Reinstalling removes the
unused native-list options (**Space marks** and **Helpers**) from this layout
without resetting its other options.

The same command installs **sidebar-charcoal**, an optional dark theme. To use it
in the active layout, choose it in Settings → Look or run:

```sh
herdr-app do app.theme --name sidebar-charcoal
```

Reinstalling preserves same-named files or links you installed yourself, as well
as local edits to the installed palette. Uninstalling leaves `sidebar-charcoal`
in place so other layouts can keep using it.

Switch back and remove the layout and mod with:

```sh
herdr-app do layout.switch '{"name":"main"}'
npm run install:layout -- --remove
```

This is a view over open Herdr tabs, not a chat-history importer. Recent activity
reflects Herdr's reported state changes, not the last message in a transcript.
The mod stores tab IDs and observed timestamps in Herdr's
local mod storage. It does not read agent histories or upload data.

## Development

```sh
npm test
herdr-app check mod
```

Use a separate Herdr profile for testing layout changes. The installer expects a
Herdr `main` layout with a `sidebar-lists` block; it refuses to modify the layout
if that structure has changed.
