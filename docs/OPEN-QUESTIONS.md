# Open questions

The December 15 implementation decisions confirm that a winner can place a player who loses the roll for their original cell, Pilfer damages through a full-health attacker, a new Strategy card from Mind Control joins the clockwise rotation, and the final survivor wins immediately. The details are in `RULES.md`.

| Topic | Unresolved detail |
|---|---|
| Collision and forced movement | The local game offers unoccupied cells for displacement and Mind Control. Confirm whether a forced move should ever be allowed to challenge an occupied cell. Watch for unusual cascades in playtests. |
| Digital seats | The local game uses clockwise starting corners for category order. Review the three-player layout and order in playtesting. |
| Card consumption | An eliminated player's unplayed tile stays face up. A card touched or skipped by a player is consumed according to the effect. Confirm unusual combinations if they come up in playtesting. |
| Timing | Local games are untimed. Live timing, readiness, timeout policy, and reconnect behavior remain open. |
| Physical ratios | The build uses the agreed 185-card catalog. The original rulebook records alternate early ratios. |
| UI and balance | Review colors, typography, timing, player feedback, and bot strength on a physical phone once the playtest site is available. |
| Backend | Firebase is a candidate. Choose ownership, billing, authentication, and hosting before starting online work. |
