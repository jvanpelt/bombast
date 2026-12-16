# Developer mode

Owner explicitly approved developer mode, having found it useful in earlier games. Build it from the start to reproduce game states, test edge cases and refine animations without playing full games.

## Controls
- Toggle developer panel for local/test build. Set individual board cells to any card or empty; place/move players; edit HP, held card quantities, names if useful. Validate constraints or clearly mark invalid scenario as a test fixture. Track selected player and cell.
- Dice overrides: random or deterministic queued values per roll (individual roll/actor where useful), RNG seed control. Avoid endless tie when forcing same die; show diagnostic, never treat prototype fallback as real rule. Support forcing high/low/parity and reproducing multiple dice sequences.
- Phase controls: pause between phases, advance one phase or event, reset round, view pending choices/commits only in authorized local debugging context. Preview effects without changing game state unless explicitly running engine action. Developer replay should distinguish previews from gameplay. The in-game speed preference also scales the missile preview.
- Inspect state and event log, deck/discard/board/inventory counts and invariant warnings. Import/export complete JSON with schema version, state, seed and history/choices where applicable. Reproduce friends' bugs exactly; validate file, no arbitrary executable content, sanitize user strings. Avoid importing private server state into ordinary clients.
- Later: scripted scenario fixtures and headless batch bot simulations, export summaries.

## Build boundary
`npm run dev` and `npm run build:playtest` include Developer mode under Menu in solo games. It opens in a full-screen dialog with its own board for cell selection, phase highlights, and missile previews. It supports board and player edits between rounds, queued dice that fall back to seeded rolls, and complete JSON save import/export. Board and inventory edits draw from the deck or discard. Round history is in Menu. Phase stepping, effect playback controls, and batch simulation tools remain planned.

Developer mode displays the app version from `package.json`. Use a patch increment for playtest refinements and a minor increment for larger milestones. `npm version patch --no-git-tag-version` updates the package and lockfile together without a release tag. The game-state and save-format versions track storage compatibility independently.

`npm run build` excludes the developer module at build time. The Pages workflow intentionally publishes the playtest build. Treat these controls as local fixtures and keep online game authority server-side when networking is added.
