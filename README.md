# D-CONNECT (Next.js 15 · App Router · TypeScript · Tailwind · Prisma/PostgreSQL)

Complete project package. If your GitHub repo already has package.json / package-lock.json / tsconfig.json / next.config.mjs, KEEP YOUR OWN and merge only the folders you need (the `unzip` workflow never overwrites existing files).

## Run (needs Node 22+ and a PostgreSQL URL; no network was available to me, so none of this has been executed by me)
1. `cp .env.example .env` and fill DATABASE_URL, SESSION_SECRET, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
2. `npm install`  (creates package-lock.json; commit it)
3. `npx prisma validate && npx prisma generate`
4. `npx prisma db push`   (first time only; refuses data-losing changes; for a versioned history use `npx prisma migrate dev --name init` and commit prisma/migrations)
5. `npm run db:seed`  (creates the first admin; never promotes an existing account)
6. `npm run dev` → http://localhost:3000   |   production: `npm run build && npm start`
Checks: `npm run typecheck`, `npm run lint`, `npm run test:unit`, and (with the app + DB running) `INTEGRATION_BASE_URL=http://localhost:3000 npm run test:integration`.

## What exists
Login/register/logout, Rider booking + cancel, Captain online (GPS) + accept + complete, Admin users/bookings/live captains, Tamil/English switch (login, register, and the header of Rider/Captain/Admin), butterfly animation after a CONFIRMED login, Google Maps links (no key needed).
Server rules: role checks on every API call, atomic accept, one active duty per captain, GPS must be fresh (<=60 s, database time), rider sees only their own captain while ACCEPTED, max 10 admin rows (locked transaction), rate limits, open-redirect protection.

## Not built
Chat, call, SOS, payments/webhooks, OTP/passkeys, Firebase, Android APK, document upload, captain approval workflow, the 10-state duty lifecycle (needs a schema migration), embedded map.

## Known trade-offs
Sessions are stateless 7-day JWTs (sign-out clears the cookie; disabling a user blocks immediately). In-memory rate limiting (single instance). Registering an existing email returns a 409 (reveals that the email exists). package.json versions use caret ranges chosen without network access.

## Branding, startup and duty alert (web/PWA version; there is NO Android/Flutter code in this project)
- Approved logo master: `public/dconnect-logo.svg` (exactly as supplied; opaque `#050B14` background with rounded corners). Derived files: `public/dconnect-mark*.svg` (simplified D for small sizes), `public/dconnect-logo-transparent.svg/.png` (separate transparent variant; verified alpha=0 at the corners; its wordmark is light, so use on dark backgrounds only), PNG icons `icon-192/512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-48.png`.
- Startup: `public/manifest.webmanifest` + icons + `#050B14` background. When an Android user taps "Add to Home screen", Chrome shows its own silent launch screen (icon on that colour) and opens the app as soon as the page loads. There is no splash delay, no sound and no custom splash code. (This only applies after the app is installed from the browser; in a normal browser tab there is no splash.)
- Wordmark font: the SVG asks for Rajdhani/Syncopate. If a device lacks them the browser falls back to a generic sans-serif; to lock the look, convert the text to outlines later.
- Captain "new duty" alert: `lib/dutyAlert.ts` (rules) + `lib/tone.ts` (short 3-beep tone made in code, no audio file) + `app/captain/page.tsx`. Rings only for a duty that appears AFTER the first poll while the captain is online with no active duty; once per duty; at most 3 rings 4 s apart; stops when the duty is accepted/cancelled/expired, the captain goes offline or busy, or sound is turned off. A visual banner always shows.
- "Notification sound ON/OFF": switch on the Captain page, saved in the browser (`lib/soundPref.ts`, default ON). It does not change the phone's sound settings, and the phone's Silent / Do Not Disturb still win.
- Limits (honest): the tone plays only while this page is open and the screen is on (browsers also need one tap first, which "Go online" provides). Ringing when the app is closed or the phone is locked needs Web Push or a native app with notification channels; neither is built. This app has no per-captain offers yet: a "new duty" is a new open booking visible to an online captain.
- `android-assets/` holds launcher PNGs (mdpi..xxxhdpi) and `ic_dconnect_splash_logo.png` for a FUTURE native Android app. Nothing in this project uses them, no Android build exists, and they have not been tested on a device.

## Generate the npm lockfile on GitHub

This ZIP intentionally does not contain a fabricated `package-lock.json`. After the project files and this workflow are committed to your working branch, open **Actions → lockfile → Run workflow** and select that same branch. The workflow uses GitHub's runner to resolve the real npm dependency versions, runs `npm ci --dry-run` to check lockfile consistency, and commits only `package-lock.json` if it changed. This workflow has not been executed as part of preparing this ZIP; its success must be confirmed in GitHub Actions.

## Verification workflow (GitHub Actions: "Verify Build & Prisma")
Actions > Verify Build & Prisma > Run workflow. It runs install, Prisma validate/generate, type check, lint, unit tests, creates tables in a DISPOSABLE PostgreSQL, seeds the admin, builds, then runs the integration tests against the running app. It does not stop at the first failure: open the run's "Summary" for the table and download the "logs" artifact. Skipped integration tests are reported as a warning and are not passes. The baseline migration SQL for the current schema is produced as `logs/baseline-migration.sql`.

## Tested rule modules in lib/ (not yet wired into routes or the schema)
`dutyFlow.ts` (12-state lifecycle rules), `gps.ts` (LIVE/STALE/OFFLINE/UNKNOWN + accuracy), `commission.ts` (integer-paise split, 5% cap), `authz.ts`, `authTokens.ts`, `documents.ts`, `earnings.ts`, `matching.ts`. They have unit tests (70 unit tests pass in total in my sandbox). Using them in the app needs a schema migration (new statuses, offers table, approval/KYC fields, GPS accuracy column), which is the next stage after the Verify workflow is green.
