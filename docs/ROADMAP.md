# Development roadmap and acceptance checks

Keep deployable milestones small; maintain docs and tests. No need for all unresolved edge cases to be settled before visual work. Do not rewrite physical mechanics for convenience.

## v0.1 — visual prototype
- Inspect folder/Git/SVG, preserve source, extract one upright icon/card; verify visually. Establish CSS design tokens from SVG, responsive 7×7 board, cube pieces, health/inventory panels, phase indicator, basic legal-move UI and home/player count. Add developer mode and basic effect preview.
- Run local browser and phone-sized layout checks: board fits portrait, buttons/taps/focus usable, occupied card icon readable, no horizontal overflow, resize and reduced-motion behavior, home/resume/dev controls functional.
- Install deps, build/test, public repo + GitHub Actions Pages if authorized/available. Confirm live deployment on phone. Clearly label movement sandbox, not full game. No network backend needed.

## v0.2 — deterministic rules engine
- Implement state/commands/events/serialization, seeded dice/deck, public projection; bot RNG separate. Full commitment state machine and reveal; collision dice and forced choices, category order with clockwise priority; all card mechanics, inventory consumption, replenishment, terminal state. Required choices pause/resume. Write tests for source examples, card invariants, long jump, portals, freezes, Mind Control chains, Shield/Rage and elimination. Resolve open rule questions with owner as encountered. Do not use animations to implement rules.
- Acceptance: complete headless game, deterministic replay, no hidden move leaks, card conservation, legal positions, no HP overflow, no arbitrary tiebreaks.

## v0.3 — local playable game (current)
- One human plus 1–3 bots, legal actions including pending choices; easy and tactical policies; difficulty UI as ready. Full play loop, pass & play privacy handoff; local robust versioned saves and results/rematch. User can play entire game without devtools or network.

The local engine covers card resolution and headless play. The browser supports single player, private Pass & Play, save/resume, results, and rematch. Difficulty selection remains part of refinement. The Pages workflow is prepared for public testing.

## v0.4 — gameplay refinement
- Event-driven card/dice animations, reduced motion/speed, sound controls, log/replay, refined UI/asset quality, automated tournament fixtures, hard bot simulations and optional personality weights. Test on actual iPhone and desktop; measure round pacing and balance. Keep original rules unless owner approves tuning.

## v0.5 — private multiplayer
- Re-evaluate Firebase cost/fit; trusted server game service, private commitments, authorization, reconnect, saved games. Identity, game invites, accept/decline, friends relationship model, live 2–4 and async 2. Timer and timeout policy explicit. No public rooms. Client cannot see hidden moves/deck or forge dice/HP. No server/API secret in bundle.

## v1.0 / later
Tutorial/help, accessibility and performance, leaderboard/stats, production devtools exclusion, optional obfuscation, private repo/hosting decision, packaging evaluation (iOS/Android via Capacitor; Steam desktop via Electron/Tauri). Future Quick Match automatically assembles random players without lobby interface if requested; optional expansion cards and alternative board/deck ratios later.
