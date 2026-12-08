# Herdr Session Sidebar

A session-first sidebar for [Herdr App](https://github.com/herdrdev/herdr-app).
Filter live tabs across spaces while keeping the built-in terminal, tabs bar,
Files, Changes, keyboard shortcuts, and layout switcher.

- Filter by machine and one or more spaces. Search by session title, space,
  machine, or agent name.
- See **Needs you**, **Working**, and **Pinned** above the recent list. It shows
  today and the preceding two calendar days by default. Search and **Any date**
  can find older open tabs.
- Hover a row to pin it, quiet its urgency in this sidebar, or use Herdr's
  native Settle action. Expand **Settled** to put a tab back into view.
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

Switch back and remove the layout and mod with:

```sh
herdr-app do layout.switch '{"name":"main"}'
npm run install:layout -- --remove
```

This is a view over open Herdr tabs, not a chat-history importer. Recent activity
reflects Herdr's reported state changes, not the last message in a transcript.
The mod stores tab IDs, observed timestamps and pin/quiet choices in Herdr's
local mod storage. It does not read agent histories or upload data.

## Development

```sh
npm test
herdr-app check mod
```

Use a separate Herdr profile for testing layout changes. The installer expects a
Herdr `main` layout with a `sidebar-lists` block; it refuses to modify the layout
if that structure has changed.
