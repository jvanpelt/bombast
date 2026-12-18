# TODO

## Multiplayer

- [ ] Verify recovery from a delayed Firestore feed on phones. One cellular trace showed a commit accepted in 273 ms, with its Firestore revision arriving about 41 seconds later alongside three subsequent revisions.
- [x] Replay unseen multiplayer actions in order on resume. Remember the last completed playback revision in the player's browser.
- [ ] Test async catch-up on separate devices. Cover reopening after one or more rounds, reconnecting during playback, and pausing for a Portal, Mind Control, or placement choice before continuing.
- [ ] Let the host create a multiplayer lobby without choosing a player count. Up to three guests can join. Once at least one guest has joined, the host clicks **Start game** to begin with the players present.
- [ ] Hide the invite-link option for now and make join codes the only visible invitation method.
- [ ] Generate join codes with letters only so they’re easier to enter.
- [ ] Playtest private live matches with two to four players. Check invite links and manual codes, near-simultaneous commits, move privacy before reveal, rejoining mid-round, and consistent results across devices.
- [ ] Add a view-only mode for a TV or shared display. Show the public board and game playback while players use their phones as controllers. Support spectators without assigning them player seats.
- [ ] Explore a desktop-sized version for up to 12 players. Decide whether it belongs in the same app or a separate edition.

## Home screen

- [ ] Replace the Mode and Total players dropdowns with visible, touch-friendly choices. Make the selected mode and player count clear and keep both controls keyboard accessible.

## Game controls

- [ ] Relabel the **Commit move** button.

## Tutorial

- [x] Prototype a one-round tutorial using the game board, pieces, and cards. The tabletop rulebook’s **Example Game Play** section is linked in `docs/LOCAL-SOURCES.md`.
- [ ] Playtest the optional **How to play** entry with first-time players. Check whether one guided round is enough to choose and commit a move in the first real game.
- [ ] Highlight **Commit move** after the player selects the Bomb in the tutorial.

## Board effects

- [ ] Prototype a circular blast that expands from the weapon tile inside a fixed mask shaped like the damage area.
- [ ] Add more card-action animations so effects are easier to follow on the board.
- [ ] Revisit how to show weapon reach during move selection. One option is a faint damage-area preview for the selected card.

## Preferences

- [ ] Add Light, Dark, and System appearance options. Follow the device theme by default and remember the player's override across sessions.

## Computer opponents

- [x] Add Easy, Normal, Hard, and Mixed to single-player setup and save difficulty assignments with the match.
- [ ] Playtest how each AI level feels and tune the scoring.

## Code quality

- [ ] Review the code for correctness and maintainability. Refactor areas where the review identifies a clear benefit, with tests for any behavior at risk.
