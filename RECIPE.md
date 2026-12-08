# Session Sidebar

Put open tabs from every Herdr workspace in one sidebar, without replacing the
native terminal, tabs, Files, or Changes. Close a tab and its entry goes away.
The session list takes inspiration from Alma's sidebar.

![Session Sidebar](preview.png)

## Install or update

1. Read the target computer's Herdr `AGENTS.md` in its active configuration
   directory (`HERDR_APP_HOME`, or `~/.config/herdr-app` by default), and
   inspect the layout, mod, and optional theme before copying anything. The
   packaged layout was tested on Herdr App 0.1.20 for macOS and uses its
   built-in mods and icons. Tell the user that the mod runs Git for status
   badges, including on a remote machine only when explicitly selected.
2. For a fresh install, copy `layouts/session-sidebar.json` and
   `mods/session-sidebar/` to the matching locations in that configuration.
   Do not replace an unrelated layout, mod, or linked file. Copy
   `themes/sidebar-charcoal.json` only if the user asks for it, without
   overwriting an existing palette.
3. To update an existing copy, compare its files with the bundle, using the
   previously installed version as a baseline when available. Keep local
   layout and mod edits; ask before replacing a file if you cannot separate
   those edits from an update. Do not rewrite Main, app settings, layout
   state, or keyboard shortcuts.
4. Run `herdr-app check` on the installed mod and report the result. Change
   the active layout or its theme only if the user asks. If activating, open
   **Session Sidebar** through the layout switcher; **Main** remains available.

## What you see

- A left sidebar with a machine picker when more than one machine is available,
  a search button, and workspace chips. Chips can show changed paths and
  commits ahead or behind the local upstream ref.
- Below the chips: **Needs you**, **Working**, **Today**, and **Older**. Hide
  empty groups. Each tab row has a program or terminal icon, title, and
  status or activity time. The selected tab follows the native selection.
- Use the host theme's colors. At full width, draw compact 32 px rows and
  separate activity groups with whitespace. The folded rail shows icons and
  status markers. Charcoal is an optional dark theme, not a requirement.

## How it behaves

Use open tabs, never transcript files. Pick the most urgent live agent on a
tab: blocked sessions go to **Needs you**, working sessions to **Working**,
and other tabs group before or after local midnight. Order each group by the
latest observed activity first. Selecting a row switches to its native space
and tab. Machine, workspace, and text filters apply together; the search
includes open tabs of any age. There is no pin, mute, snooze, or archive layer.

Keep the active layout's **Pane gaps** and **Sidebar button** choices. The
native **Space marks** and **Helpers** settings do not apply to this list.

## Built from

Start with Herdr App 0.1.20's Main layout. Keep the `sidebar` node and the
native `sheet-side` header and footer; put the `session-sidebar` mod in
`sidebar-lists`. Keep the Main work area, with `sheet-tabs`, `sheet-pane`,
`files`, and `changes`, and place a one-pixel divider between it and the
sidebar. The bundled build lives at `layouts/session-sidebar.json` and
`mods/session-sidebar/`.

Use the shipped Herdr layout, space, agent, and command APIs with GPUI Kit.
Store only tab IDs and observed timestamps in the mod's local storage.
Git badges run `git status` in workspace directories, using the local
upstream ref without fetching. The default view probes local workspaces;
explicitly selecting a remote machine also runs Git on that machine.

## Development checks

When developing UI changes, switch to `session-sidebar` in a separate test
profile. Check selection and the folded rail, then switch back to `main`.
A normal install or update ends after checking the installed mod; it does not
require opening the app or switching layouts.
