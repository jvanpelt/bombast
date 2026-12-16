# Bombast!

Bombast! is a digital adaptation of the original tabletop strategy game. Privately commit a move, then resolve Health, Portal, Strategy, Weapons, and Mines in order. The last player alive wins.

## Play locally

Use Node 22.12 or newer.

```sh
npm ci
npm run dev
```

Choose **Single player** for one human versus one to three computer opponents, or **Pass & play** for two to four people sharing a device. Pass & play covers the board during handoffs and reveals choices after everyone commits. Both modes run locally and can resume a saved round or pending decision. Each browser has one local save slot.

## Development

```sh
npm test
npm run build
npm run build:playtest
```

The production build leaves out the developer tools. The playtest build includes board and player edits, queued dice, animation previews, and JSON state import/export. Both builds go in `dist/`. The Pages workflow runs the tests and publishes the playtest build when GitHub Pages is configured to use GitHub Actions.

The deterministic engine lives in `src/engine.js`. The working rules and source examples are in `docs/RULES.md`. See `AGENTS.md`, `BOMBAST-SPEC.md`, and `docs/ROADMAP.md` for the design and current milestones. The original Illustrator export remains local. The game uses the 16 derived vectors in `src/assets/cards/`.

Live and asynchronous multiplayer are later milestones.
