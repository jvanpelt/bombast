# Bombast! — development specification

**Owner** Jason Van Pelt

**Decision baseline** December 15, 2026

**Status** Local playable milestone with single player and Pass & Play.

## Product vision
Faithful digital adaptation of Bombast!, an original fast-paced strategy board game. Last player standing wins. Players simultaneously commit moves, then the board resolves their health, portals, strategy, weapons and mines. Short bursts of graphic arcade animation make the rules understandable. Preserve the strategic richness of the physical game while automating dice, card order and bookkeeping.

## Confirmed product decisions
| Area | Decision |
|---|---|
| Board | 7×7 square tiles with small gutters; 2–4 players digitally (physical game supports more). |
| Visuals | Original vector artwork, one upright symbol per tile, no duplicated corner symbols; dimensional colored cubes. |
| Player UI | Name/color, 10 health segments, public held strategy cards, minimal controls. |
| Round | Private simultaneous commitment, reveal only after all active players have committed; dice for competition, then original category order. |
| Portals | Dice-based category priority before sequential destination choice; cannot choose an occupied or already-used destination; no swapping. |
| Held cards | Multiple copies allowed; Shield and Rage auto-consume at their respective triggers; Long Jump extends range to two and consumes on attempted move outside normal range. |
| Elimination | Immediate at zero health; no subsequent card activation. |
| Game modes | Single player (algorithmic bots), pass & play, live private multiplayer, asynchronous private two-player games. |
| Social | Invitations and saved games; future accounts, friend relationships, leaderboards. No public lobby browser or random matchmaking now. |
| Platform | Responsive mobile-first web app, desktop/tablet support; eventual iOS/Android and Steam desktop distribution. |
| UI | Native Web Components with vanilla JS, HTML, CSS, SVG; phase indicator and event-driven animations. |
| Engine | Independent deterministic ES modules, testable without browser/backend. |
| Bots | Algorithmic, future difficulty/personality and simulation; no paid AI requirement. |
| Storage | Local first; IndexedDB intended for robust saves; likely Firebase later. |
| Hosting | Public GitHub repository initially authorized for friend testing; GitHub Pages; search-engine exclusion precautions. |
| Developer tools | Include from start; deterministic setup, inspection, animation preview, state export/import, later stepping and simulations. |

## Canonical reading order
- `docs/RULES.md`: complete working rule specification based on tabletop source plus agreed digital interpretations.
- `docs/DESIGN.md`: mobile layout, player interactions, navigation, animation direction and asset handling.
- `docs/ARCHITECTURE.md`: deterministic engine, persistence, networking and future protection.
- `docs/AI.md`: local bot design, fairness, difficulty, balancing.
- `docs/DEVTOOLS.md`: development and reproducibility controls.
- `docs/DEPLOYMENT.md`: GitHub, Pages, crawler caveats, production build considerations.
- `docs/ROADMAP.md`: incremental milestones and acceptance checks.
- `docs/OPEN-QUESTIONS.md`: remaining rule/implementation decisions and prototype gaps.
- `AGENTS.md`: first-session workflow and agent conventions.

The tabletop rulebook was re-read on December 15, 2026; a source link is in the ignored local reference file `docs/LOCAL-SOURCES.md`. Later confirmed decisions in this spec take precedence over older exploratory suggestions (especially portal preselection, Long Jump and bot APIs). Mockup dimensions, color approximations, timing and branding copy are design hypotheses, not final art direction. The repository name `bombast`, Vite, and initial one-human/three-bot setup are agreed development starting points. The local game renders the extracted card artwork, resolves full rounds, and can restore pending choices. The gameplay milestones are tracked in `docs/ROADMAP.md`.
