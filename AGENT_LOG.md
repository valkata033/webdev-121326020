# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

<!-- Copy this block for each session:

## YYYY-MM-DD · <short title>
- Goal:
- Delegated:
- Checkpoints:
- Went wrong:
- Changed by hand:

-->

## 2026-11-20 · Repository analysis

- Reviewed the course template, the Exercise 1 MCP server and the Exercise 2 check.
- Baseline: 10 of 30 structural checks passed. The main gaps were the specification, agent instructions and session records.
- Proposed the Study Groups architecture and first slice.

## 2026-11-20 · Exercise 2 documentation

- Recorded the approved stack, separate study sessions, organizer rules, explicit account linking, OpenAI recommendations with fallback and three project MCP tools.
- Wrote 14 acceptance criteria and documented the commands, planned conventions and example environment variables.
- The first check after editing passed 31 of 32 checks. The checker counted the slice description as a criterion, so the description now uses the supported slice prefix.
- Project implementation remains pending.

## 2026-12-13 · Exercise 3 backend, stage 1

- Reviewed the specification and course checks, then implemented PostgreSQL schema, Express routes, service rules and the Prisma data layer.
- Chose Express 5 and Prisma 6. The backend tests passed on Node 24.15.0 and on the CI major version, Node 22.24.0, locally. PostgreSQL 16 uses loopback port 55432. Docker showed an existing MySQL container on port 3308.
- Used a group-row lock in a PostgreSQL transaction to keep capacity, membership and organizer changes consistent. The parallel HTTP test allocated the last seat exactly once.
- The Prisma engine download needed network approval. The migration and seed ran on the new PostgreSQL container. All nine in-scope acceptance tests passed over HTTP against PostgreSQL.
- Smoke-tested the running backend through health, registration, login, catalogue, logout and session rejection. The full npm suite passed with 12 backend test results, including the integration suite's parent test.
- Exercise 1 passed 12/12 and Exercise 2 passed 32/32. The unchanged Exercise 3 check passed 8/18 on Windows. The direct npm invocation returned ENOENT, and the remaining failures concern the unimplemented model, project MCP and their acceptance tests, plus Google authentication traceability.
- Local coverage with PostgreSQL was 100% in services and 95.67% overall by lines. Without a test database, overall line coverage was 41.18%, below the unchanged CI threshold.
- Google OAuth, the model feature, project MCP tools and React remain future work. The lecture MCP tools and teacher checks were preserved.

## 2026-12-13 · Exercise 3 frontend, stage 2

- Implemented the Bulgarian React and Vite frontend against the existing Express API. The Vite proxy and Express production build both use the same-origin session cookie.
- Added participant labels to group details and organizer-only editing and cancellation of meetings. The existing PostgreSQL schema supports the changes without a new migration.
- Browser verification caught a navigation race that could hide the logout confirmation. Keeping the confirmation in session UI state resolved it. Tests also wait for the registration heading before filling controls shared with the login screen.
- All four Chromium scenarios passed. They verified catalogue loading, empty, error and success states, viewport widths of 380, 768 and 1280 pixels, and keyboard sign-in, joining and sign-out. The suite writes four screenshots to the ignored test results directory.
- Verified Vite on port 5173 and Express on port 3010 against the demo database. The PostgreSQL suite passed 12 test results; the existing checks reported 12/12 for Exercise 1, 32/32 for Exercise 2 and 8/18 for Exercise 3 on Windows.
- npm audit reported four high-severity findings in the existing Prisma CLI dependency tree. An audit-recommended major Prisma upgrade and hosted CI database provisioning remain outside this stage.

## 2026-12-13 · Exercise 3 integrations, stage 3

- Implemented Google OIDC and explicit linking with state, nonce, PKCE and password reauthentication. Added the Google controls and verified collision, replay, revoked-session and same-account linking behavior against PostgreSQL with an injected provider.
- Added the OpenAI Responses adapter, separate consent for each selected request, timeout and current-availability verification. Tests injected responses, errors and timeouts. No Google or OpenAI production credentials or network calls were used in provider tests.
- Added the three project MCP tools over the study service. Tested real stdio calls, scoped authorization, credential rotation and revocation, tampered arguments and duplicate membership.
- Created the separate `study_groups_test` database and retained the demonstration data. Prisma generation initially encountered a DLL lock from running local backends; it passed after the prior processes stopped.
- On Windows Exercise 3 reported 17/18 because of its direct npm invocation. Linux Node.js 22 with PostgreSQL passed Exercises 1, 2 and 3 at 12/12, 32/32 and 18/18 without checker edits. The backend suite and Chromium suite passed with 23 and 5 test results respectively.
- Backend coverage with a test database reached 100% service lines, branches and functions, and 96.18% overall by lines. Hosted CI still needs a PostgreSQL test connection for the complete gate. Reviewed both Prisma transitive advisories and documented why the audit-suggested version alone does not clear both.

## 2026-12-13 · Exercise 4 local production verification

- Built the multi-stage Linux Node.js 22 image and ran it as UID 1000 on an overridden container port. Applied migrations and seed only in an isolated schema in `study_groups_test`. Smoke-tested the health route, HTML and built assets, protected catalogue, login cookie flags and logout.
- Configured temporary PostgreSQL 16 service containers for GitHub Actions test and coverage jobs. Both local coverage gates passed in Linux. Hosted CI still awaits a push.
- The first Chromium layout audit found a mobile shift during session loading. Separated the loading screen from the authenticated shell and aligned the catalogue skeleton with its first row. The Linux browser run measured less than 0.005 observed shift at the three requested widths, with zero first-card displacement. The touch-target and waterfall tests passed, and six Playwright screenshots are stored in the repository.
- Linux results were 12/12 for Exercise 1, 32/32 for Exercise 2, 18/18 for Exercise 3, 28/29 for Exercise 4, and 7/7 for Playwright. Exercise 5 remains 3/6 and the combined pre-defence check 4/7.
- Documented verified local behavior, Render/Neon setup, pricing assumptions and open production checks in `READINESS.md`. The real HTTPS origin, Google/OAuth and OpenAI calls remain pending.
