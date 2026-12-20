# Experience and visual design

## Intent
Fast, graphic, faithful to the physical game. The physical artwork is the visual reference for the digital game. The game should feel like a designer board game brought to life with arcade energy, not realistic violence. Minimal permanent interface; board-centric feedback.

## Board and artwork
- Portrait-first iPhone 17 target, responsive desktop/tablet. Standard 7×7 square cards with narrow gutters (~4 CSS px/points as a first design experiment; actual device sizing to verify). Earlier estimate ~50 pt per tile on phone with margins; don't assume exact screen dimensions. Prioritize practical tap targets and readability, avoid horizontal scrolling; support keyboard/focus and accessible names. Keep square aspect and enough space for phases and panels. Larger screens may use extra area rather than stretching excessively.
- The physical cards are 2-inch squares with rotated symbols in opposite corners. Digital tiles use one centered, upright symbol. The 16 assets in `src/assets/cards/` come from one corner of each card in `bombast-origianal-cards.svg`. Health is an upright plus. The blank tile uses its border without a symbol. Keep the local source unmodified.
- Card border colors come from the Illustrator export. Health is dark red, Portal green, Strategy blue, Weapons orange, Mines red, and Blank neutral gray. Player colors remain provisional. Use shape and labels alongside color.
- Dimensional cube pieces contrast with flat iconography. On occupied card, shrink/displace card icon to corner so both remain visible. Separate board tiles from piece overlays where animation benefits; no layout jump. Allow tapping cube or destination as sensible; select legal radius, current choice, and commit. Staying is legal. Long Jump extended ring visually distinct and explains consumption.
- Four player panels: two above, two below in phone layout. The first row shows the name and player status. The second row shows two rows of five health cubes on the left and held Strategy cards on the right. Screen readers announce the exact HP. Matching cards share one icon with a quantity. Inventory follows the tabletop rules, with duplicates and no fixed hand limit.
- Wide landscape layouts move the player panels alongside the board, with held cards below health. Phase tabs and the status bar align to the board above it. Commit and Menu sit below it in a five-column and two-column split.

## Screen flow
Home uses icon choices for **Multiplayer**, **Vs Computer**, and **Pass & Play**, with full-width buttons for starting, learning, resuming, and joining. **Vs Computer** shows choices for one to three computer players and their difficulty. **Pass & Play** shows two to four total players.
- Friends: create a private multiplayer lobby and share its invite code with up to three guests. The join field adds dashes while typing. The host starts with the players present once at least one guest has joined. Players and spectators use the same code, and spectators can still join after play begins. In-app invitations and public matchmaking are deferred.
- Pass & Play: shared device hands off privately, commits revealed only when all have chosen. Need privacy handoff UI and no accidental disclosure. Distinct mode, not sequential revealed moves.
- Results show the winner and eliminated players. **Rematch** starts a fresh local game in Single Player or Pass & Play. In Multiplayer, the first player to choose **Rematch** hosts a fresh lobby and the other players can choose **Rematch** to join it. Home is available from the Menu.
- The phase tabs sit at the top of the game screen. Menu opens a full-screen dialog with Save current game above Preferences, Home, Round history, and Developer mode in solo playtest builds. The browser remembers Game speed. Fast is the default. The initial timing scales for Slow, Medium, Fast, and Super are 1.6×, 1.25×, 1×, and 0.65× the Fast timings. The menu is available between playback sequences, and a speed change applies to the next sequence.
- Set Player name in Menu → Preferences. In multiplayer, the updated name appears for players and spectators and stays with the seat after reconnecting. The browser remembers names set in solo or multiplayer for future games. In Pass & play, the current player can set their name for that match. A blank name restores that player's default.

## Planning and phase indicator
- Tap a destination to preview it, then choose **Commit move**. Other players see who is ready. The current digital playtests use untimed planning and reveal moves together when every living player has committed.
- Resolve phases visibly: Health → Portal → Strategy → Weapons → Mine (actual category labels/colors). Highlight the current phase in white, then briefly pause before showing its roll or first action; skip categories with no events. Automate rolls and card play; never require acknowledgement unless an actual choice is needed. Preserve sequential portal choice after priority; show available exits. Mind Control and displaced stayer use legal target selection. Dice results and targeted opponent visible after roll.
- Reveal committed destinations together, then show dice, movements, and card actions in order. Show the acting cube, played card, and short bold action statement in that order. Temporarily enlarge the acting cube and card over the center of their board square. The source tile empties under the lifted card, and the grid stays fixed. Played cards leave empty spaces until refill. Show the action at its source cube. Trace the affected area or targets on the board before applying impacts. Show damage, healing, and blocks on the affected cubes as the health and inventory panels update. Playback advances automatically and stops at required choices. The round history remains available afterward.
- During a roll, each rolling cube becomes a matching-color die on its board square. Dice rolling in the same group start tumbling at random offsets within half a second at Fast speed, then reveal their results together. An outline marks the deciding roll or the opponents whose parity matches the Cluster Bomb attacker. Tied dice reroll while the other faces hold. With reduced motion, a question mark appears until the results appear. When a card automatically targets the sole surviving opponent, show the card reveal and target effect directly.

## Animations
CSS, SVG and native Web Animations API (WAAPI) preferred. Canvas particles or GSAP optional only if justified. Layering: base cards, player cubes, non-intercepting effects overlay, feedback (dice, damage, announcements). Geometry based on responsive tile centers. Engine events determine HP, dice, and order. Game speed scales playback and board animations. Reduced motion retains announcements and timing with static cues. Replay is deferred. Design effects for small screens and avoid blocking long sequences. Timing examples are provisional.

| Event | Visual direction |
|---|---|
| Move/reveal | Reveal all committed destinations together. During a contest, show the cubes sharing the card and rolling side by side before settling on their resolved spaces. Only tied dice reroll. |
| Missile | Target reticle (~200ms), stylized projectile arcs/trail (~400ms), impact burst/shake (~250ms), floating −1/−2 and HP segment update (~350ms); ~1.2s total illustrative. Shield changes hit effect. |
| Laser | Red row and column beams with affected opponents visible. |
| Grenade/Bomb | Expanding red shockwave over the affected cells within radius 1 or 2. |
| Nuke | Board-wide stylized wave, avoid intense strobing. |
| Cluster Bomb | The attacker rolls first. Their die stays visible as opponents roll, and the status names the parity that gets hit. Small bursts play together on matching targets. |
| Pilfer | Health cube travels from target to attacker (only successful transfer). |
| Mine | Local blast on landing player's tile. |
| Shield | Protective field absorbs one hit and shatters, held icon disappears. |
| Freeze | Translucent ice around cube; clear skipped card feedback. |
| Mind Control | Pulse around target, controlled cube slides to selected tile. |
| Portal | Shrink/vortex and reappear at selected portal, entry/exit consumed. |
| Health | Upright cross and +1, restore segment (cap respected). |
| Rage / Jump / Disarm | Clear held-card acquisition, usage or removal feedback; visual style to iterate. |
| Elimination | Distinct cube exit and panel status, skip unplayed action. |

Audio: brief distinctive card sounds, later mute/volume controls and reduced motion. No asset licensing assumptions. Developer panel should trigger effects in isolation. Avoid changing gameplay state during purely visual previews.
