# TODO

## Multiplayer

- [ ] Reproduce the intermittent delay reported in a two-phone hosted match. Compare both devices' diagnostics for the same revision, especially after confirming Mind Control or Portal, to measure time spent submitting, receiving, queued for playback, and rendering.
- [x] Replay unseen multiplayer actions in order on resume. Remember the last completed playback revision in the player's browser.
- [ ] Test async catch-up on separate devices. Cover reopening after one or more rounds, reconnecting during playback, and pausing for a Portal, Mind Control, or placement choice before continuing.
- [ ] Playtest private live matches with two to four players. Check invite links and manual codes, near-simultaneous commits, move privacy before reveal, rejoining mid-round, and consistent results across devices.

## Home screen

- [ ] Replace the Mode and Total players dropdowns with visible, touch-friendly choices. Make the selected mode and player count clear and keep both controls keyboard accessible.

## Preferences

- [ ] Add Light, Dark, and System appearance options. Follow the device theme by default and remember the player's override across sessions.

## Computer opponents

- [ ] Add AI difficulty levels to single-player setup. Save the selected level with the match and playtest how each level feels. Use the existing reactive bot as the baseline.
