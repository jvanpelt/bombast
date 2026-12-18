# Computer opponents and automated balancing

## Confirmed direction
Algorithmic computer opponents first. No LLM calls or paid model APIs, works offline. LLMs were discussed (Kimi via server proxy), but rejected as a runtime dependency for initial game. Design a common decision interface so alternate policies could be evaluated later without modifying engine. No assumption that an LLM is stronger for spatial/probability rules.

New solo games pair military titles with different character names for each bot. The pools in `src/local-game.js` include contemporary, historical, and international titles. Names stay with the game when it is saved. The draw uses its own seeded random stream, separate from move decisions, dice, and the deck.

## Fairness and input
Bot receives only public board, living positions, HP, public inventories, phase, legal moves/choices and optionally visible history. Never inspect human pending commitments or actual unseen deck order/future RNG. Use own seeded RNG stream for exploration or noise. For portal, forced displacement and Mind Control choose from legal destinations when asked; if bot is transported by control it chooses its own portal exit. Same legal actions and commitment flow as human. Validate responses regardless of policy.

## Difficulty
Choose Easy, Normal, or Hard when starting a single-player game. The level is part of the saved match and carries over to a rematch. Older solo saves use Normal.

The browser remembers your last difficulty selection for new matches. A saved Mixed preference uses Normal for a one-bot game and comes back when you choose two or three bots.

- Easy ranks reachable cards by type. Seeded randomness breaks ties between equally ranked cards.
- Normal uses the original reactive scoring and is the default.
- Hard weighs visible weapon threats, potential targets, Shields, Rage, and elimination risk across opponents’ legal moves. It discounts Grenades and Lasers with zero reachable targets. It gives extra weight to Health when injured and scores positions by the useful cards they leave within reach on later turns.
- Mixed is available with two or three computer opponents. It assigns different levels to those seats at the start of the match. The assignments are saved, and a rematch draws them again.
- All levels exclude Mines from voluntary movement. A bot with only Mines in range stays on its current tile. It can still place an opponent on a Mine during a forced move.

Further difficulty tuning could use simulated rounds with sampled opponent moves, hidden draws, and dice, subject to a phone performance budget. Optional personality weights remain a separate idea.

## Balancing and testing
Use headless seeded computer-only tournaments with fixed policy mixes and starting positions rotated. Track wins, length, damage by card, inventory use, Long Jump retention, corner bias, 2/3/4-player balance, strategy dominance and engine invariants. Keep seeds/config/results reproducible and compare distributions after sufficient runs. Headless tests run full games with two to four bots. Difficulty balance still needs human playtesting.

## Future LLM experiments only
If desired, a server-side adapter (e.g. Firebase function) may call a model with compact public state/legal actions and return validated structured decision. Never embed API key in client. Enforce strict quotas, deadline and algorithm fallback. Cost = decisions × (input tokens × input rate + output/reasoning tokens × output rate) / 1,000,000, plus function costs. Multiple bots × rounds × additional choices quickly increases requests; no fixed pricing commitment. Recheck model availability/rates then. Not needed for launch.
