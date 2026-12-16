# Computer opponents and automated balancing

## Confirmed direction
Algorithmic computer opponents first. No LLM calls or paid model APIs, works offline. LLMs were discussed (Kimi via server proxy), but rejected as a runtime dependency for initial game. Design a common decision interface so alternate policies could be evaluated later without modifying engine. No assumption that an LLM is stronger for spatial/probability rules.

New solo games pair military titles with different character names for each bot. The pools in `src/local-game.js` include contemporary, historical, and international titles. Names stay with the game when it is saved. The draw uses its own seeded random stream, separate from move decisions, dice, and the deck.

## Fairness and input
Bot receives only public board, living positions, HP, public inventories, phase, legal moves/choices and optionally visible history. Never inspect human pending commitments or actual unseen deck order/future RNG. Use own seeded RNG stream for exploration or noise. For portal, forced displacement and Mind Control choose from legal destinations when asked; if bot is transported by control it chooses its own portal exit. Same legal actions and commitment flow as human. Validate responses regardless of policy.

## Difficulty roadmap
The playtest uses one reactive policy. When selectable difficulties are added, choose the level in new-game setup and save it with that match.

- Reactive (implemented): score legal nearby tiles by immediate effect and health need, with bounded variability. Exclude Mine tiles from voluntary moves. If all legal options are Mines, the bot stays on its own tile and resolves that card normally. A bot making a forced-placement decision for an opponent can still put that opponent on a Mine. Up to 9 moves including stay, or 25 with Long Jump, with fewer at edges.
- Medium / tactical: estimate opponent possible moves, weapon range, phase order, shields/rage, survival, vulnerable opponents, collision chance, future mobility. Weight immediate damage vs own health, acquisition value, elimination opportunities. Don't simply maximize card category score. Two-player dynamics differ naturally.
- Hard / strategic: sample opponents' commitments and plausible hidden deck/rolls, run independent cloned engine outcomes and rank candidates by expected utility (survival, win potential, damage, HP, future options). Start with one-round simulations; extend horizons if useful. Earlier illustration 100 outcomes/candidate was hypothetical, benchmark CPU on phone; consider Web Worker and bounded work budget. Simulations handle portal/control choices with bot policy, never mutate real state or consume real RNG. No claim of difficulty strength until playtested.
- Optional personality weights independent of difficulty: aggressive, defensive, opportunistic, evasive, balanced. Tune and test variety later, not new rules.

## Balancing and testing
Use headless seeded computer-only tournaments with fixed policy mixes and starting positions rotated. Track wins, length, damage by card, inventory use, Long Jump retention, corner bias, 2/3/4-player balance, strategy dominance and engine invariants. Keep seeds/config/results reproducible; compare distributions only after sufficient runs. This supplements real human playtesting, does not substitute for it. Start with tests for legal moves and fair state projection. The local game ships with a heuristic policy that uses public state, legal choices, and a separately seeded RNG. Headless tests run full games with two to four bots. Additional difficulty levels and balance reporting remain planned.

## Future LLM experiments only
If desired, a server-side adapter (e.g. Firebase function) may call a model with compact public state/legal actions and return validated structured decision. Never embed API key in client. Enforce strict quotas, deadline and algorithm fallback. Cost = decisions × (input tokens × input rate + output/reasoning tokens × output rate) / 1,000,000, plus function costs. Multiple bots × rounds × additional choices quickly increases requests; no fixed pricing commitment. Recheck model availability/rates then. Not needed for launch.
