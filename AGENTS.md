# Project guidance

- Use Herdr's shipped Mod API. Distribute the complete layout, mod, and optional theme as Gallery files.
- Keep mod decisions testable in model.js; do not add agent transcript reads or shell interpolation.
- Verify with `npm test`, `herdr-app check mods/session-sidebar`, and a separate Herdr profile for GUI changes.
- Keep validation screenshots, fixture paths and process notes outside the repository. The public `preview.png` must use synthetic sessions.
