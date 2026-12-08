# Project guidance

- Use Herdr's shipped Mod API and generate the layout from the target machine's built-in main layout.
- Keep mod decisions testable in model.js; do not add agent transcript reads or shell interpolation.
- Verify with npm test, herdr-app check mod, and a separate Herdr profile for GUI changes.
- Keep validation screenshots, fixture paths and process notes outside the repository.
