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
$env:TEST_DATABASE_URL = $env:DATABASE_URL
npm.cmd run test:integration
npx.cmd playwright install chromium
npm.cmd run test:web
node mcp-server/check.mjs -- node mcp-server/server.js
node checks/ex2.mjs
node checks/ex3.mjs
```

Without `TEST_DATABASE_URL`, `npm test` reports a skip for the PostgreSQL suite. The explicit integration command requires the variable. Each integration run applies the migration to a new `test_*` schema, isolated from demo records. The test schema remains available for inspection.

The browser suite builds the frontend and starts Express on port 3101 with a separate seeded PostgreSQL schema. It saves the four catalogue-state screenshots under `test-results/web/`. Test accounts and groups are created through the real API.

On Windows, the Exercise 3 checker may report `spawnSync npm ENOENT` because it launches `npm` directly. Run `npm.cmd test` to verify the suite itself.
