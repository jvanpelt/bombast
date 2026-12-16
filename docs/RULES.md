# Bombast! — working rules for the digital adaptation

Source: original Bombast! tabletop rules, re-read December 15, 2026, plus decisions agreed in the design conversation. This is a detailed working specification, not a verbatim rulebook. The source document has not been changed. See `LOCAL-SOURCES.md` for the private reference link. Where the original leaves a case ambiguous, see `OPEN-QUESTIONS.md` rather than inventing a rule.

## 1. Setup and goal
- Last surviving player wins. All start with 10 health; 10 is the maximum. Digital max 4 players (minimum 2), standard 7×7 board. The original physical game supports up to six; larger/smaller boards and configurable card ratios are optional tabletop ideas, not in digital v1 scope.
- Shuffle the full deck, deal 49 cards face up. Place players in opposing corners (all four corners with four players); discard the starting tiles leaving empty spaces. Two players use opposite corners; three-player corner assignment is a prototype default to test.
- A board blank card is a real card with no effect, distinct from an empty space. Empty spaces are refilled after the round; not during resolution.
- Public information: face-up cards, positions, player colors/names, HP, held Shield/Rage/Long Jump. Hidden: pending movement choices until reveal, ordered remaining deck, future random rolls.

## 2. Round structure
1. Planning: each living player chooses a destination within one card radius, including diagonals or staying on their current space. Occupied cells may be selected because occupants may leave. Long Jump allows radius two (see §5). No inspecting opponents' pending moves. Tabletop uses five seconds after readiness; live digital likely longer; exact timer and timeout policy remain open. Early prototype untimed.
2. Commit: moves stay private until every living player commits, including bots. Show committed/waiting status only. Then reveal all moves together.
3. Resolve movement collisions before cards. See §3.
4. Resolve cards in the fixed category order: **Health → Portals → Strategy → Weapons → Mines**. Skip empty phases. For multiple players on same category, roll for highest to establish first player, then proceed clockwise among eligible players in that category. The digital seat order follows the original starting corners clockwise, independent of current piece positions. Preserve this rule when translating to automated play. The engine may pause for a required decision, e.g. portal destination, forced movement, then resume.
5. Each played card is removed, leaving the space empty. Remove all played/touched cards as specified for portals, Mind Control and freeze. Frozen player's unplayed landed card is removed per original example. A blank does nothing and is consumed as a landed card. Do not remove arbitrary traversed intermediate tiles during a Long Jump. Exact removal timing in complicated forced movement cases needs tests (§8).
6. Refill all empty cells from the deck at end of round; reshuffle discards when deck is exhausted (agreed interpretation). Held cards are not in discard until used or disarmed. Begin next round unless game over.

## 3. Dice and movement conflicts
Governing principle: a roll of the dice resolves conflicts. Highest roll wins when competing for a position, card or priority. Lowest roll loses for random victim selection (Missile, Pilfer, Freeze, Mind Control). Only tied contenders reroll until the relevant high or low result is unique; no arbitrary player-index tiebreaking in actual gameplay. Cluster Bomb uses parity, not highest/lowest; no reroll for equal parity.

If multiple players select the same destination, highest roll wins that cell; losers return to their previous cells. If a loser was staying in place, the winner chooses a new cell for that loser within a one-card radius (including diagonals) of the contested cell. That loser plays the new card as appropriate. If a fallback creates another contest, roll again. If a player loses the roll for their original cell, the winner of that roll chooses a neighboring placement for them. Choices use free cells within one card radius of the contested cell, and can place a player on a Mine. Resolve return claims before forced placements. When different players are owed placement decisions, they roll for first choice and then continue clockwise. The dice principle settles competition; it does not define what a card does or automatically resolve every sequencing ambiguity.

## 4. Portals
Landing on a portal allows transport to another unoccupied portal of the player's choice. If forced onto a portal, the transported player chooses, not the controller. Portal category priority is decided by dice first; players select destinations in order after priority has been established. Do not replace this with simultaneous competing destination claims: preserving the tabletop mechanic was explicitly requested. A destination is no longer available once occupied/used. No swapping or trading starting portals; remove both entry and exit cards when used.

Original explicit cases for two entrants: if only two portals are on the board, both stay on their respective portals; if three, priority winner uses the sole available destination, the other stays. If more, each chooses a distinct available exit. Apply sequentially with more entrants, verify edge cases. Earlier suggestion of optional preferred destination during planning is not a requirement; it may only be implemented if it preserves the ordered choice and current board state, never bypasses priority. Async may require an additional notification/turn prompt.

## 5. Card catalog and effects
All weapon damage is generally one HP to each affected opponent, or two with a Rage; Shield blocks one entire qualifying attack. Distances are Chebyshev/card radius (square including diagonals), not Manhattan. Weapon effects use positions at time of resolution, after applicable portals/strategy moves. Only living eligible players participate. Immediate elimination at zero, see §7.

| Category | Card | Count | Effect |
|---|---|---:|---|
| Health (dark red) | Health | 16 | Gain 1 HP, cap at 10. |
| Portal (green) | Portal | 12 | Choose another available portal, §4. |
| Strategy (blue) | Shield | 10 | Hold until next opponent weapon attack, including Pilfer; automatically block that attack and discard one Shield. Can protect in acquisition round; no mines or non-damaging strategies. |
| Strategy | Long Jump | 8 | Hold for future moves; extends legal range to radius 2 while held, consumes one only on attempted move outside radius 1, even if collision lost. May hold indefinitely, no explicit activation, no forced next-turn use. Does not grant an additional move or stack range. |
| Strategy | Rage | 10 | Automatically consume one on next weapon activation, doubling damage even if attack hits no one. No stacking. |
| Strategy | Disarm | 6 | Remove all opponents' held strategy cards, discard unused. |
| Strategy | Freeze | 10 | All living opponents roll, lowest frozen for current round; if they have not played, skip their card (remove it); if they already played, effect is wasted. |
| Strategy | Mind Control | 8 | All living opponents roll, lowest targeted. Controller moves target to a card within one-card radius. Controlled player plays that card; player chooses portal exit if forced to portal; both touched cards removed. Chains allowed and already-passed category resolves immediately (agreed interpretation). |
| Weapons (orange) | Grenade | 12 | Damage all opponents in radius 1. |
| Weapons | Bomb | 15 | Damage all opponents in radius 2. |
| Weapons | Nuke | 10 | Damage all opponents. |
| Weapons | Missile | 15 | Opponents roll, lowest hit; ties among lowest reroll. With two players remaining, the other is always the target. |
| Weapons | Laser | 12 | Damage all opponents in same row or column. |
| Weapons | Cluster Bomb | 15 | Attacker and opponents roll; damage opponents whose roll parity (odd/even) matches attacker. |
| Weapons | Pilfer | 8 | Lowest-rolling opponent transfers 1 HP to attacker (2 with Rage); blocked by Shield. Take as much as the victim can pay, up to the weapon damage. The attacker gains up to 10 HP and any excess is discarded. |
| Mines (red) | Mine | 8 | Landing player loses 1 HP, not an opponent weapon attack; Shield does not block. |
| Neutral | Blank / safe spot | 10 | No effect. |
| | **Total** | **185** | |

Deck provenance: original prose specifies the named card quantities above, with blank described in the cheat sheet. The trailing source tally lists alternative earlier/later values (Grenade 15/12, Bomb 12/15, Long Jump 10/8, Rage 8/10, Safe-spot 6/10). Using prose counts and 10 blank cards matches stated total 185 and current starter catalog. Do not silently change the ratios; verify with Jason if tuning or reconciling alternate quantities.

## 6. Held strategies and forced movement
- Public inventory with no fixed limit; duplicate Shield, Rage, Long Jump allowed. Consume at most one relevant card per triggering event. Multiple Shields protect distinct attacks; multiple Rage do not multiply one hit; multiple Long Jumps do not expand beyond radius 2. Shield triggers on actual opponent weapon attack; mine, Freeze, Mind Control, Disarm do not consume it.
- Long Jump is acquired for future planning, not current move. Any radius-1 move/stay keeps it. Radius-2 movement uses it even if destination contest lost. Forced radius-1 displacement is not voluntary Long Jump use.
- Mind Control can affect someone who already played (original example: health player moved to mine). A new card with a later category resolves in that category, one with an already-passed category resolves immediately; chain reactions allowed by agreement. Record original card state and touched/played cards so a card cannot activate twice merely due to revisiting a consumed cell. A controlled player who lands on another Strategy card joins the remaining clockwise rotation from the current player. They keep their existing place if already queued and can rejoin after having acted. A player frozen before acting still skips any subsequent forced card in that round. A Freeze that targets someone who already acted has no effect.
- Consume weapons and Rage even with no targets; damage only qualifying opponents. Disarm discards inventories.

## 7. Elimination and endgame
At 0 HP a player is eliminated immediately, forfeits any pending card play and cannot roll, choose or move in future phases. Their held cards go to the discard. An unplayed tile remains face up. The last survivor wins immediately when the final opponent is eliminated, even if the survivor has a Mine left to play. Two-player gameplay otherwise retains the same rules; dice victim selection with one opponent becomes predictable, cluster parity still random. The digital game should not add a two-player rules variant merely for convenience.

## 8. Rule acceptance examples
- Opposing commits concealed; both select same cell, higher wins, lower returns; a stayer is moved by winner. Tie reroll tests use queued rolls.
- Player at 9 HP on Health receives healing before weapon damage; at 10 stays capped. Health recipient can later be forced to a mine.
- Two portal entrants and only three portals: category roll winner uses third; loser stays. Four portals: choose exits in priority order. Two portals: no swapping. A controlled player chooses own portal exit.
- Player acquires Shield in strategy phase; Pilfer targets them later, consumes Shield, transfers no HP. Freeze before Nuke prevents Nuke and removes card. Freeze after target already acted wastes effect.
- Long Jump to any cell at Chebyshev distance 2 consumes one, even failed collision. Distance 1 keeps card; no jump beyond two.
- Rage plus weapon with no opponents in range consumes Rage. Two Rage still double, not quadruple. Multiple opponents can be hit with a single Rage.
- Cluster Bomb rolls matching parity, no highest/lowest tiebreak. Laser tests row and column, not diagonal. Grenade and Bomb include diagonals in range. Missile targets sole opponent automatically.
- Elimination mid-round stops that player's card. Refill only after all effects/required choices resolve; card conservation across deck/board/discard/held in normal play.

Original example rounds: (1) Orange gains health, Blue portals, Green mind-controls Orange onto Mine, Red cluster-bombs, then Orange takes mine damage if alive. (2) Blue wins strategy priority over Green, freezes Red on Nuke; Green acquires Shield; Orange Pilfers, Shield would protect Green if targeted; Red is targeted in example. Use these as regression fixtures. Original optional expansion idea “double jump/bonus move” (second move during resolution) is distinct from Long Jump and deferred.
