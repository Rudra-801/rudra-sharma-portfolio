# Rudra Sharma — Engineering Portfolio

A bespoke dark portfolio built with the existing HTML, CSS and JavaScript stack. Includes the supplied portrait, CSS 3D product surface, eight NEXZO feature selectors, accessible case-study dialogs, selected projects, engineering capabilities, education/journey and an isolated contact API.

Live Demo: Pending production deployment

GitHub: https://github.com/Rudra-801
LinkedIn: https://www.linkedin.com/in/rudra-sharma-468b87304/

## Local run

Requires Node.js 22 or newer.

```sh
npm ci
npm start
```

Open http://127.0.0.1:5500. `npm run dev` enables server restart on changes. No Firebase credentials are needed locally.

```sh
npm run check
npm test
```

## Contact storage

Copy `backend/.env.example` to `backend/.env` only when changing configuration.

- `CONTACT_STORE=local` (default): writes to ignored `backend/data/portfolio-contacts.json`. The UI explicitly identifies local preview submissions. No email is sent.
- `CONTACT_STORE=firebase`: requires a **new, separate portfolio** project ID in `PORTFOLIO_FIREBASE_PROJECT_ID`, plus an absolute path to that project's service-account JSON in `PORTFOLIO_FIREBASE_CREDENTIALS`. The credential project must match. Server-only Admin SDK writes to `portfolioContacts`.
- `CONTACT_STORE=mongodb`: preserves the existing MongoDB contact option, configured with `MONGODB_URI`.

Production refuses local contact storage. Cloud credentials must be stored outside the repository. No Firebase deployment has been performed. The NEXZO project is explicitly rejected by the portfolio contact configuration.

## Source map

- `index.html`, `style.css`: semantic layout, responsive design, reduced-motion styles and portrait composition.
- `script.js`: navigation, scroll choreography, highlight selection, dialogs and contact states.
- `projects-data.js`: centralized, source-grounded case-study and feature content.
- `assets/portraits/`: untouched uploaded original, person alpha-mask PNG and lossless WebP derivatives. Desktop uses an enlarged editorial crop of the real walking pose; mobile uses an upper-body crop of the same photograph. See `assets/portraits/SOURCE.md` for provenance.
- `assets/portrait-config.json`: source/crop provenance, dimensions and accessible description. The hero uses a static `<picture>` so browsers choose the appropriate asset immediately.
- `backend/server.js`: current Express entry point; validated contact API, safe public file serving and preserved demo API routes.
- `backend/contact-store.js`: isolated local/Firebase/MongoDB adapters.
- `backend/mongodb-server.js`: preserved original MongoDB server.
- `backend/native-server.js`, `backend/express-server.js`: retained legacy/demo implementations; do not deploy them as public entry points.
- `projects/`: original bundled project implementations preserved. These have independent service requirements.
- `tests/backend.test.js`: HTTP validation, persistence, failure behavior, private file blocking, configuration isolation and local-link checks.

## Render deployment preparation

The app requires a **Node/Express web service**; static-only hosting cannot run `/api/contact`. The Render Blueprint in `render.yaml` uses `npm ci` and `npm start`, sets `NODE_ENV=production`, binds to `0.0.0.0`, and checks `/health`. It selects the existing MongoDB adapter (`CONTACT_STORE=mongodb`). The `/health` endpoint checks HTTP process liveness; `/api/health` independently reports contact database readiness with HTTP 503 when unavailable. Contact writes never report success without persistence.

Before creating the Render service, create a **separate MongoDB Atlas database and database user** for this portfolio. Add the Render service's outbound IP addresses to the Atlas project's Network Access list. Add `MONGODB_URI` as a secret in the Render dashboard; never put its value in this repository, a commit, or chat. The Blueprint's `sync: false` declares the required secret without storing it in Git. Also ensure `backend/.env`, `.env`, private keys and credential files remain ignored; `git check-ignore` can verify local secret files before a commit.

A separate Atlas project, restricted database user and Render service now exist. The assigned Render URL is `https://rudra-sharma-portfolio.onrender.com`; it is not yet a verified live demo. Deployment is blocked until the owner resets/saves the Atlas password and saves the actual connection string in Render's secret `MONGODB_URI`. Do not select Firebase for this deployment. NEXZO's Firebase project and configuration are outside this portfolio deployment. Add production canonical metadata after the URL is healthy and tested. GitHub Pages cannot run the contact API.

## Authentic product evidence

The eight NEXZO highlights use distinct captures of the actual deployed application, with source pages and capture bounds documented in [SOURCES.md](assets/nexzo-evidence/SOURCES.md). Screenshots are cropped only; the portfolio does not reconstruct application UI or populate demonstration metrics. The assistant capture shows real tool controls, not an invented conversation. The progress capture contains the application's existing state, not adoption claims. Each frame links to its full-resolution capture and live source page.

The case study documents source-supported task state, personalization ranking, feedback and persistence. The architecture flow is a portfolio explanation, not an application screenshot. CodeCollab remains explicitly marked as in development with a staging link. InsightHub and GamePro previews are actual bundled application captures with demo content.

## Project boundaries

Opening a bundled project is separate from visiting the portfolio. NEXZO cloud/AI features require its own existing service configuration; the portfolio has no Firebase browser initialization and does not reuse those settings. NEXZO files and Firebase configuration are left unchanged. InsightHub authentication/publishing requires its own backend. CodeCollab is clearly in development. No employment, dates or success metrics were invented.

## Interaction and performance

CSS perspective provides spatial depth without a WebGL bundle or permanent render loop. Scroll work is requestAnimationFrame-throttled and only updates visible stages. Small screens flatten the product surface. Reduced-motion removes entrance transforms and smooth scrolling. Native selection, keyboard shortcuts, context menus and browser scrolling remain intact. Scrollbars are hidden with standard and vendor rules. Native dialog behavior provides focus trapping and Escape dismissal.

## Real photograph provenance

The current photograph is the user's uploaded `download(1).png` attachment, preserved byte-for-byte at `assets/portraits/rudra-original.png`. Background isolation uses a non-generative human segmentation mask; original RGB values are retained. No face, pose, hairstyle, proportions or clothing is generated or replaced. Production WebP assets use lossless encoding. A smaller mobile crop is selected with `<picture>` and responsive sources. The obsolete image-tool portrait and social preview depicting it were replaced.

## Verified project demo boundaries

- GamePro: `/projects/gamepro/index.html` — four browser games, functioning search/category filters and device-local launch counts. No invented XP, leaderboard players or win rates. The preview shows the bundled game library.
- InsightHub: `/projects/insighthub/index.html` — reading/search/bookmark demo using sample articles. Draft messages stay on the device and are explicitly not sent. Account/publishing services require the independent backend; the portfolio does not collect account passwords for an unavailable service.
- CodeCollab: in development; links to [staging](https://codecollab-rudra.web.app/) and GitHub.
- NEXZO: existing external live project; its infrastructure has not been modified.

## Project previews

View all projects includes Soundify, the Eternal Doom download site and six browser demos with sample data. The Eternal Doom repository distributes the preview. It does not contain the game source.

GitHub Actions captures nine bundled pages after project changes on main and checks the signed-out Eternal Doom and CodeCollab pages weekly. Run Refresh public project previews manually to update all eleven. The workflow commits WebP files only after all selected captures succeed. NEXZO uses separately reviewed evidence and is excluded. Local capture uses a clean browser and requires Python Playwright, Chromium and Pillow. Run python tools/capture_projects.py from the repository root.

### Soundify

[Open the web player](https://rudra-sharma-portfolio.onrender.com/projects/soundify/index.html). Express serves the web client and supports audio range requests. Demo tracks, browser imports, playlists and likes work without a server account. User music stays in the browser. External catalog services depend on provider availability. Spotify requires separate configuration. The contact database is independent.
