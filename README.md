# Herdr Session Sidebar

A session-first sidebar for [Herdr App](https://github.com/herdrdev/herdr-app).
See which open tabs need you across workspaces without changing Herdr's
terminal, tabs, Files, or Changes. The session list takes inspiration from
Alma's sidebar.

![Session Sidebar in dark mode with sample workspaces and sessions](preview.png)

- Filter by machine and one or more spaces. Click the magnifier or use
  **Find a session in the sidebar** in the command palette to search by
  title, space, machine, or agent name.
- See **Needs you** and **Working** first. Other open tabs go under **Today** or
  **Older** using local time. Empty groups are hidden.
- Click a row to switch to its tab. Close a tab in Herdr to remove it from the list.
- Project chips show changed paths and commits ahead or behind the local
  upstream ref. The sidebar never fetches. It probes local spaces by default;
  selecting a remote machine also queries Git on that machine.

This is a view over open Herdr tabs, not a chat-history importer. Recent activity
reflects Herdr's reported state changes, not the last message in a transcript.
The mod stores tab IDs and observed timestamps in Herdr's local mod storage.
It does not read agent histories or upload data.

## Tell your agent

> Install or update Session Sidebar from https://github.com/viko16/herdr-session-sidebar
> on this computer. Read its RECIPE.md and my local Herdr docs first. Preserve
> my layouts and customizations, verify the installed mod, and don't activate
> the layout or change my theme unless I ask.

Tested on Herdr App 0.1.20 for macOS. The repository includes the complete
layout and mod, plus the optional **Charcoal** dark theme.

## Development

```sh
npm test
herdr-app check mods/session-sidebar
```

Use a separate Herdr profile for testing layout changes.

## License

Licensed under [Apache 2.0](LICENSE). The bundled layout adapts
[Herdr App 0.1.20's Main layout](https://github.com/herdrdev/herdr-app/blob/v0.1.20/defaults/layouts/main.json):
it replaces the native sidebar list, drops two options specific to that list,
and adds a divider and title. Herdr's built-in mods and icons are not bundled.
