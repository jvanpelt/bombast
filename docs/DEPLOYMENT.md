# GitHub and deployment

## Owner approval and constraints
Public GitHub repository for early trusted-friend playtesting explicitly approved. Proposed name `bombast`. GitHub Pages static frontend preferred, no costs or backend at start. Public repo exposes readable code, rules and artwork; public Pages exposes delivered files, and links are not access control. A later private repo or obfuscation cannot recall earlier copies. Don't commit credentials, unrelated local files, private design-chat transcript, private source links or personal information. Review the exact staged files before publishing. The local Illustrator export and private source references are ignored. The app uses the extracted symbols under `src/assets/cards/`.

## Local startup
Use Node 22.12+ (Vite 7 requirements), `npm install`, `npm test`, `npm run dev`, `npm run build`, `npm run preview`. Keep the checked-in npm lockfile and use `npm ci` in CI. Inspect Git history/remotes before initialization or remote creation; don't overwrite. `vite.config.js` uses relative base for Pages project paths; test asset paths including extracted SVGs. The workflow in `.github/workflows/pages.yml` tests the game and deploys the playtest build on a push to main or manual run. The production build omits developer tools. GitHub Settings → Pages → Source → GitHub Actions. Verify workflow success and actual URL, typically account.github.io/bombast/. Check the GitHub Actions run for the deployed URL.

Test changes on `development` or a feature branch. Merge and push to `main` when ready to update the hosted game.

## Hosted multiplayer beta

GitHub Pages builds Multiplayer when the repository Actions variable `BOMBAST_FIREBASE_CONFIG` contains the Bombast Web app's public Firebase SDK configuration JSON. Keep `BOMBAST_BETA_HOST_KEY` in Firebase Secret Manager. A beta host link uses the game URL with `#beta=<host key>` and lets its recipient create matches. Match invites allow only invited guests to join. The Pages frontend is publicly reachable.

The Bombast Playtest project uses anonymous Firebase Authentication and a Firestore database in `us-central1`. Install backend dependencies with `npm ci --prefix firebase/functions`. Build the trusted callable with `npm run build:firebase`. Deploy the callable and Firestore rules with `firebase deploy --only functions,firestore:rules --project bombast-playtest` before enabling the Pages configuration. Deploying Functions requires the project's Blaze plan. Set up the host key with `firebase functions:secrets:set BOMBAST_BETA_HOST_KEY --project bombast-playtest`.

For emulator testing, place a disposable `BOMBAST_BETA_HOST_KEY` in the ignored `firebase/functions/.secret.local` file and export the same value as `BOMBAST_EMULATOR_HOST_KEY`. Run `npm run build:firebase` and then `firebase emulators:exec --project demo-bombast --only auth,firestore,functions 'node firebase/verify-emulator.mjs'`. The demo project exercises the callable and Firestore rules without touching hosted games.

## iPhone Home Screen

In Safari, open the hosted game and choose **Share → Add to Home Screen**. Turn on **Open as Web App** if shown, then tap **Add**. The manifest requests standalone display. Both the launch URL and icon paths are relative to the site's directory so they work under `/bombast/` and at the root of a domain.

`public/icons/bombast.svg` is the adjustable master extracted from the gray logo card in the Illustrator export. Its viewBox controls the padding around the mark. Export opaque square PNGs at 180 px for `apple-touch-icon.png` and at 192 and 512 px for the web app manifest when changing the artwork.

## Crawl/index exclusion
Owner asked to block ALL spiders/crawlers. Implement strongest available cooperative directives for static hosting, be clear about limitations. HTML already includes `noindex, nofollow, noarchive, nosnippet`; ensure every HTML entry has it. `public/robots.txt` has `User-agent: *` and `Disallow: /`. A project site serves it at `/bombast/robots.txt`, which is not the origin-root `/robots.txt` crawlers read. If the account controls root Pages site, coordinate `User-agent: *` / `Disallow: /bombast/` at root; don't inadvertently block unrelated sites. With dedicated custom domain, serve root robots file. Blocking crawl can prevent crawlers from seeing noindex; a disallowed URL may still appear in results. Some bots ignore both. GitHub repository indexing not controlled by site directives. No guarantee of blocking all crawlers or preventing discovery. Actual trusted-friends-only access requires authentication/access-controlled hosting; don't imply current public site private. Avoid sitemaps, public promotion, analytics or external links unnecessary for testing. Test actual served meta and root robots file if available; report limitations.

## Production (later)
Minified bundled output, source maps disabled; optionally obfuscate non-sensitive client code after testing impact on performance and debugging. Private source repo eventual choice, access-controlled hosting or alternate static host if desired. Use the production build to exclude developer tools. Keep source maps and credentials out of deployed artifacts. Trusted multiplayer server handles game authority, private commits, RNG, access rules. Firebase plan/billing to be reviewed when online development starts, not now.
