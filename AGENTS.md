# Bombast! — instructions for coding agents

## Start here
This is Jason Van Pelt's original physical board game adapted to digital play. The design conversation on December 15, 2026 established the decisions in this package. Read `BOMBAST-SPEC.md`, `docs/RULES.md`, `docs/DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/AI.md`, `docs/DEVTOOLS.md`, `docs/ROADMAP.md`, and `docs/DEPLOYMENT.md` before substantive work. The original tabletop document has been re-read for this handoff. `docs/OPEN-QUESTIONS.md` distinguishes remaining uncertainty from agreed behavior. The starter code is not the canonical rules implementation.

## First session
1. Inspect the selected folder, existing SVG and Git status. The owner reported `bombast-origianal-cards.svg` (spelling intentional) at the root. Never overwrite or regenerate that source; preserve existing files/history. Verify rather than assuming the current working directory.
2. Run `npm test`, install dependencies, run `npm run build` and `npm run dev`; test the interface in a browser, particularly a phone-sized viewport. Report actual results. Keep the lockfile once installed.
3. Extract one instance of every original vector symbol into normalized upright SVG assets, preserving geometry/colors; compare each against the source. Replace the temporary symbols. Verify the health cross is a plus, not an X. Do not ask Jason to manually isolate artwork unless there is a genuine technical obstacle.
4. Finish the v0.1 visual prototype and developer tools, then set up the approved public GitHub repository and Pages deployment if authenticated. Review every file before public commit; do not commit secrets, private notes or unrelated files. Verify the live URL. See deployment notes.
5. Incrementally implement the actual rule engine and tests. Do not present the movement sandbox as a full game.

## Non-negotiable design and engineering conventions
- Vanilla JavaScript ES modules and native Web Components for meaningful UI pieces; Vite. No frontend framework or backend dependency at this stage. Use light DOM where advantageous for geometry, CSS and effects.
- Deterministic, independently testable engine; seeded random draws, explicit actions and ordered events. Presentation and animations never decide gameplay results. Preserve tabletop rules and explicitly document exceptions. Use a separate RNG stream for bot decisions, not the authoritative dice/deck stream.
- All moves remain concealed until all active players commit. Dice resolves conflicts; do not use implementation/player-array ordering as a gameplay tiebreaker. Preserve category order and sequential portal choice. Immediate elimination.
- 7×7, max four digital players, 10 HP, portrait-first, one upright icon per tile, dimensional cubes, phase indicator, visible held cards. Original artwork is authoritative. Treat placeholder colors and mockup labels as provisional.
- Local-first bots using only public information. No LLM dependency, matchmaking or public lobby in this milestone. Future Firebase likely, but keep storage/transport behind interfaces.
- Include developer mode in test builds; exclude it from eventual production builds (not simply hide it). Never ship credentials or trust client state in online play.
- No production source maps; document crawler directives' limitations. Public repository and website are publicly accessible and copyable; no guarantee of secrecy or crawler exclusion.
- Keep milestones small and playable. Test rules, accessibility, mobile layout and state import. Update docs with agreed decisions; label proposed defaults and unresolved cases. Ask Jason about material rules ambiguities rather than inventing behavior, but continue work on unrelated components.
