# Usage

One row per agent session. In Gemini CLI, type `/stats` before you quit and copy the input and output tokens. Copilot shows credits instead of tokens: write those in the credits column. The free tier charges nothing, so record what the session **would cost at the provider's published list price**, and note once below the table which price list you used. Leave the cost empty for rows that only show credits.

| Date | Tool | Input tokens | Output tokens | Credits (if no tokens) | List-price cost |
|2026-11-04|gemini CLI|1791|33|---|$0.000144|
|2026-11-04|gemini CLI|0|0|---|0.0|
|2026-11-04|gemini CLI|22962|45|---|$0.004628|
| 2026-11-20 | Codex (analysis) | — | — | — | — |
| 2026-11-20 | Codex (Exercise 2 documentation) | — | — | — | — |
| 2026-12-13 | Codex (Exercise 3 backend and verification) | — | — | — | — |
| 2026-12-13 | Codex (Exercise 3 React UI and browser tests) | — | — | — | — |
| 2026-12-13 | Codex (Exercise 3 Google, recommendations and MCP) | — | — | — | — |

Token, credit and cost figures for the Codex sessions were unavailable.

## Run Study Groups locally

Use Node.js 22.9+ and Docker Compose. CI uses Node 22.x. In Windows PowerShell use `npm.cmd` where `npm.ps1` is blocked.

```powershell
npm.cmd ci
npm.cmd run db:generate
# For a new Compose volume only. Keep the same password for subsequent runs.
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
$env:DATABASE_URL = "postgresql://study_groups:$($env:POSTGRES_PASSWORD)@127.0.0.1:55432/study_groups"
docker compose up -d --wait db
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run build
npm.cmd start
```

For the already-created local container, reuse its password without displaying it. Run the following in a fresh PowerShell session.

```powershell
$containerEnv = docker inspect study-groups-121326020-db-1 --format '{{json .Config.Env}}' | ConvertFrom-Json
$env:POSTGRES_PASSWORD = ($containerEnv | Where-Object { $_ -like 'POSTGRES_PASSWORD=*' }).Substring(18)
$env:DATABASE_URL = "postgresql://study_groups:$([uri]::EscapeDataString($env:POSTGRES_PASSWORD))@127.0.0.1:55432/study_groups"
npm.cmd run build
npm.cmd start
```

Express serves the Vite build at `http://127.0.0.1:3000/`. Run the build before starting Express. Set `PORT` to override the listening port. If 55432 is occupied on a fresh setup, set `POSTGRES_PORT` and update the database URL to match. The seed contains three subjects, a sample group and a study session. Register your own account from the UI.

For frontend development, leave Express running and start Vite in another terminal. Vite proxies `/api` and `/health` so the browser uses the same origin for its server session.

```powershell
# Omit BACKEND_URL if Express uses the default port 3000.
$env:BACKEND_URL = 'http://127.0.0.1:3010'
npm.cmd run dev:web
```

Open `http://127.0.0.1:5173/`. For deployment, build with `npm run build`, set `NODE_ENV=production` and run `npm start` behind HTTPS so the Secure session cookie works.

| Method and path | Request or result |
| --- | --- |
| GET `/health` | PostgreSQL health |
| POST `/api/auth/register`, `/api/auth/login` | JSON with `email` and `password`; login sets the session cookie |
| GET `/api/auth/me`, POST `/api/auth/logout` | Current account and session revocation |
| GET `/api/subjects`, `/api/groups`, `/api/groups/mine` | Catalogue, optional `subjectId` / `format` filters, and own groups |
| GET, PATCH, DELETE `/api/groups/:id` | Details, partial update and organizer deletion |
| POST `/api/groups` | `title`, `subjectId`, `format`, `capacity` |
| POST `/api/groups/:id/members`, DELETE `/api/groups/:id/members/me` | Join and leave |
| PUT `/api/groups/:id/organizer` | `userId` of a current member |
| POST `/api/groups/:id/sessions` | `startsAt`, `endsAt` (ISO 8601 with timezone), `format`, `location` for `IN_PERSON` or `link` for `ONLINE` |
| PUT, DELETE `/api/groups/:id/sessions/:sessionId` | Organizer edits or cancels an existing meeting |

Send the login cookie with protected requests. The production environment uses a Secure cookie.

```powershell
npm.cmd test
$testUri = [UriBuilder]::new($env:DATABASE_URL)
$testUri.Path = '/study_groups_test'
$env:TEST_DATABASE_URL = $testUri.Uri.AbsoluteUri
npm.cmd run test:integration
npm.cmd run coverage
npx.cmd playwright install chromium
npm.cmd run test:web
node mcp-server/check.mjs -- node mcp-server/server.js
node checks/ex2.mjs
node checks/ex3.mjs
```

Without `TEST_DATABASE_URL`, `npm test` reports a skip for the PostgreSQL suite. The explicit integration command requires the variable. Each integration run applies the migration to a new `test_*` schema, isolated from demo records. The test schema remains available for inspection.

For a fresh local installation, create the separate database once with `docker compose exec db createdb -U study_groups study_groups_test`. The current local container already has that database. Use the existing demo database only for normal app execution.

The browser suite builds the frontend and starts Express on port 3101 with a separate seeded PostgreSQL schema. It saves the four catalogue-state screenshots and two recommendation screenshots under `test-results/web/`. Test accounts and groups are created through the real API.

On Windows, the Exercise 3 checker may report `spawnSync npm ENOENT` because it launches `npm` directly. Run `npm.cmd test` to verify the suite itself.

## Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/auth/overview), select or create a project. Under **Google Auth Platform → Branding**, set the app name, support email and developer contact.
2. Under **Audience**, choose **External** and use **Testing** for the demo. Add the Google account you will use under **Test users**. Under **Data Access**, use the basic `openid` and email scopes.
3. Under **Clients → Create client**, choose **Web application**. Add the exact **Authorized redirect URI** for each origin used. Vite uses `http://localhost:5173/api/auth/google/callback`. Express on its default port uses `http://localhost:3000/api/auth/google/callback`. For a deployed app use its HTTPS origin followed by `/api/auth/google/callback`. Use the same hostname in the browser as in the configured callback.
4. Copy the client ID and client secret into the backend's environment or the host's secret manager. Set `GOOGLE_CALLBACK_URL` to the exact registered URI for this backend and restart Express. Vite forwards the callback to Express when using the Vite origin.
5. To connect a Google account with the same email as an existing profile, first sign in locally. Open **Профил**, enter the current local password and select **Свържи Google**. After Google confirms the link, sign out and verify that **Вход с Google** opens the same profile.

The flow uses signed Google ID token verification, PKCE, a nonce and single-use state bound to the browser. Linking also requires the same active local session that confirmed the password. Automated tests simulate Google; use a real test user to verify the provider end to end. [Google OpenID Connect documentation](https://developers.google.com/identity/openid-connect/openid-connect)

## Recommendations

Set `OPENAI_API_KEY` in the backend's environment or secret manager and `OPENAI_MODEL` to a model available to that API project with Responses API Structured Outputs support. Restart Express. In the catalogue, choose a discipline and optionally a format and Sofia time range. Check the consent box for the specific request if you want to send structured preferences and candidate meeting times to the provider.

The adapter sends the discipline name, format, preferred hours and at most twenty candidates with temporary IDs and their next meeting times. The request uses `store: false`. User IDs, emails, group titles, links and locations stay in the app. A three-second deadline, unavailable credentials, an invalid reply or stale availability trigger deterministic local ranking. The tests use fake model clients and make no paid requests. [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses/create)

## Project MCP tools

Run the app's migrations, then provision a token for an existing account in the same shell in which you launch the stdio server. The first command generates an environment value without printing it.

```powershell
$env:MCP_TOKEN = node -p "require('node:crypto').randomBytes(32).toString('base64url')"
npm.cmd run mcp:token -- set user@example.com
npm.cmd run --silent mcp
```

Replace the sample email with the account to authorize. For an MCP client launched separately, inject the same `MCP_TOKEN` and `DATABASE_URL` via its private environment. Run `npm.cmd run mcp:token -- revoke user@example.com` to disable the credential. Setting a new token replaces the old token for that account. The database holds only its SHA-256 hash and seven-day expiry.

`search_study_groups` accepts optional `subjectId` and `format`; `list_my_study_groups` takes no arguments; `join_study_group` accepts `groupId`. Each acts on the account resolved from the token. The lecture tools continue to work without a project token.

## Dependency audit

The four npm entries arise from two advisories, `deepmerge-ts <8.0.0` and `effect <=3.22.0`, propagated through `@prisma/config` and `prisma`. The current lock retains Prisma even for `--omit=dev` through the optional peer of `@prisma/client`. npm suggests Prisma 7.10.1, but that release still declares Effect 3.20.0. Test a matched Prisma CLI/client upgrade on an isolated branch with a supported patched Effect, regenerate the client, verify migration parity and run the complete PostgreSQL and browser suites before deployment. An upstream Prisma release pinning both corrected packages avoids a transitive override. [DeepmergeTS advisory](https://github.com/advisories/GHSA-ggr8-5vv4-36mx), [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw), [Prisma v7 upgrade guide](https://www.prisma.io/docs/orm/more/upgrade-guides/upgrading-versions/upgrading-to-prisma-7)
