# TODO

## Multiplayer

- [ ] Verify recovery from a delayed Firestore feed on phones. One cellular trace showed a commit accepted in 273 ms, with its Firestore revision arriving about 41 seconds later alongside three subsequent revisions.
- [ ] Test async catch-up on separate devices. Cover reopening after one or more rounds, reconnecting during playback, and pausing for a Portal, Mind Control, or placement choice before continuing.
- [ ] Test disconnect edge cases on phones. Cover brief signal loss, overlapping disconnects, and a player timing out while a choice or playback acknowledgment is pending.
- [ ] Playtest three- and four-player matches across devices. Check join codes, near-simultaneous commits, move privacy before reveal, and consistent results across devices.
- [ ] Add temporary storage and cleanup for online matches. Keep enough data for reconnecting, replaying missed rounds, and watching the finish. See [Multiplayer retention and Firebase costs](#multiplayer-retention-and-firebase-costs).
- [ ] Explore a desktop-sized version for up to 12 players. Decide whether it belongs in the same app or a separate edition.

### Multiplayer retention and Firebase costs

| Server data | What is stored today | Proposed removal policy |
| --- | --- | --- |
| Firestore `privateMatches/{matchId}` | Lobby roster, anonymous seat IDs and display names, current board and deck, random state, latest accepted commands and events, pending choices and playback acknowledgments, invite metadata, and the invitation for a requested rematch. | Remove unstarted lobbies 24 hours after creation, finished matches 24 hours after the result, and unfinished matches after 7 days without gameplay progress. A commit, required choice, or playback acknowledgment counts as progress. Viewing, polling, spectator joins, and reconnects leave the deadline alone. |
| Firestore `matchInvites/{digest}` | Lookup from the join-code digest to the match ID. New players have a 24-hour admission window. Seated players can still use the code to reclaim their seats after that window. | Keep the lookup until match expiration so rejoining still works. Delete it with the match. |
| Firestore `matchFeeds/{uid}/matches/{matchId}/updates/*` and `spectatorFeeds/{matchId}/{updates,viewers}/*` | One ordered snapshot stream per seat, a shared spectator stream after the first spectator joins, and viewer access grants. These support live play and missed-round replay. | Keep revisions and grants for the same window as the match. Delete all feed documents and grants explicitly during cleanup. |
| Realtime Database `lobbyPresence/{matchId}` and `lobbyAccess/{matchId}` | Small per-tab connection markers and per-identity access grants. A disconnect replaces the connection marker with a server timestamp. | Clear markers and revoke grants once the match ends. Sweep leftovers when an abandoned lobby or match expires. |

- [ ] Enforce expiration when opening a match or submitting an action, and show a clear expired-game message. Use a scheduled, retryable cleanup in bounded batches. Test that reconnect and replay still work before expiration, and that every associated record is removed afterward. Decide how to verify older records are stale before any production backfill or deletion.
- [ ] Review anonymous Firebase Auth identities separately. Browsers reuse them across matches to reclaim a seat. Match cleanup should keep identities usable for other matches. There is no leaderboard or account history that requires a permanent archive of match data.
- [ ] Measure live-match presence traffic and delayed-task usage. The server-side `onDisconnect` marker adds no application polling. At an assumed 100 KB of downloads per lobby, 10,000 lobbies use about 1 GB/month. Compare actual usage with the 360 MB daily download allowance and 1 GB storage allowance. Overage is $1/GB downloaded and $5/GB stored. [Firebase pricing](https://firebase.google.com/pricing) · [Realtime Database billing](https://firebase.google.com/docs/database/usage/billing)
- [ ] Check usage after roughly 50 online matches. Estimated first-month gameplay costs in Iowa are **about $0 for 50 matches**, **$3–$12 for 10,000 two-player matches**, and **$20–$50 for 10,000 four-player matches with one spectator each**. The model assumes 20 rounds per match, traffic spread over 30 days, and 100–300 ms of billable runtime per function call. It includes Firestore operations, initial storage and bandwidth, Cloud Functions, and lobby presence. Check the existing catch-up queries during long waits and spectator sessions, and measure replay storage. The site runs on GitHub Pages, and anonymous sign-in and routine logs are expected to fit their allowances. [Firestore pricing](https://cloud.google.com/firestore/pricing) · [Cloud Run pricing](https://cloud.google.com/run/pricing)
- [ ] Check Cloud Build and Artifact Registry usage independently of match volume. [Cloud Build pricing](https://cloud.google.com/build/pricing) · [Artifact Registry pricing](https://cloud.google.com/artifact-registry/pricing)

## Home screen

- [ ] Replace the Mode and Total players dropdowns with visible, touch-friendly choices. Make the selected mode and player count clear and keep both controls keyboard accessible.

## Game controls

- [ ] Relabel the **Commit move** button.

## Tutorial

- [ ] Playtest the optional **How to play** entry with first-time players. Check whether one guided round is enough to choose and commit a move in the first real game.
- [ ] Highlight **Commit move** after the player selects the Bomb in the tutorial.

## Board effects

- [ ] Prototype a circular blast that expands from the weapon tile inside a fixed mask shaped like the damage area.
- [ ] Add more card-action animations so effects are easier to follow on the board.
- [ ] Revisit how to show weapon reach during move selection. One option is a faint damage-area preview for the selected card.
- [ ] For Cluster Bomb, show the attacker’s die roll, then the opponents’ rolls.

## Preferences

- [ ] Add Light, Dark, and System appearance options. Follow the device theme by default and remember the player's override across sessions.

## Computer opponents

- [ ] Playtest how each AI level feels and tune the scoring.

## Code quality

- [ ] Review the code for correctness and maintainability. Refactor areas where the review identifies a clear benefit, with tests for any behavior at risk.
