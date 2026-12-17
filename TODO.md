# TODO

## Multiplayer

- [ ] Verify recovery from a delayed Firestore feed on phones. One cellular trace showed a commit accepted in 273 ms, with its Firestore revision arriving about 41 seconds later alongside three subsequent revisions.
- [x] Replay unseen multiplayer actions in order on resume. Remember the last completed playback revision in the player's browser.
- [ ] Test async catch-up on separate devices. Cover reopening after one or more rounds, reconnecting during playback, and pausing for a Portal, Mind Control, or placement choice before continuing.
- [ ] Playtest private live matches with two to four players. Check invite links and manual codes, near-simultaneous commits, move privacy before reveal, rejoining mid-round, and consistent results across devices.

## Home screen

- [ ] Replace the Mode and Total players dropdowns with visible, touch-friendly choices. Make the selected mode and player count clear and keep both controls keyboard accessible.

## Tutorial

- [x] Prototype a one-round tutorial using the game board, pieces, and cards. The tabletop rulebook’s **Example Game Play** section is linked in `docs/LOCAL-SOURCES.md`.
- [ ] Playtest the optional **How to play** entry with first-time players. Check whether one guided round is enough to choose and commit a move in the first real game.

## Board effects

- [ ] Prototype a circular blast that expands from the weapon tile inside a fixed mask shaped like the damage area.

## Preferences

- [ ] Add Light, Dark, and System appearance options. Follow the device theme by default and remember the player's override across sessions.

## Computer opponents

- [ ] Add AI difficulty levels to single-player setup. Save the selected level with the match and playtest how each level feels. Use the existing reactive bot as the baseline.

## Code quality

- [ ] Review the code for correctness and maintainability. Refactor areas where the review identifies a clear benefit, with tests for any behavior at risk.
