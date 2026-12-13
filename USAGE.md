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
| 2026-12-13 | Codex (Exercise 4 Docker, CI and deployment readiness) | — | — | — | — |
| 2026-12-13 | Codex (public Render verification and CI) | — | — | — | — |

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

On 2026-12-13 the deployment operator confirmed successful Google sign-in in Microsoft Edge on the public Render site. Chrome displayed a Safe Browsing warning during sign-in, and its cause remains unknown. If it recurs, stop at the warning and record the displayed hostname and path without query parameters. Check the affected URL in the [Google Safe Browsing report](https://transparencyreport.google.com/safe-browsing/search?url=study-groups-vwg1.onrender.com) and, if you own the Search Console property, review its [Security Issues report](https://support.google.com/webmasters/answer/9044101).

## Recommendations

Set `OPENAI_API_KEY` in the backend's environment or secret manager and `OPENAI_MODEL` to a model available to that API project with Responses API Structured Outputs support. Restart Express. In the catalogue, choose a discipline and optionally a format and Sofia time range. Check the consent box for the specific request if you want to send structured preferences and candidate meeting times to the provider.

On 2026-12-13 the deployment operator confirmed a successful live `gpt-6-luna` request after consenting in the public catalogue. The UI displayed “Предложения от модела” and OpenAI Usage reported 181 tokens. The input/output breakdown and actual charge were not supplied. See [READINESS.md](READINESS.md#model-in-production) for the list-price example.

The adapter sends the discipline name, format, preferred hours and at most twenty candidates with temporary IDs and their next meeting times. The request uses `store: false`. User IDs, emails, group titles, links and locations stay in the app. The request has an eight-second deadline and a 512-token output limit. For `gpt-6-luna` it sets `reasoning.effort` to `none`. Unavailable credentials, timeout, invalid replies and stale availability trigger deterministic local ranking. The tests use fake model clients and make no paid requests. [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

After deploying the diagnostic change, open the Render web service's **Logs**, select **Live tail**, and search for `openai_recommendation_fallback`. Submit one recommendation with consent and at least one eligible group. Each failure produces one compact event with a reason and elapsed time. When available, it includes the HTTP status, an allowlisted OpenAI error code or parameter, request ID, incomplete reason and token counts. The event excludes API keys, prompts, model output and free-text error messages. [Render runtime logs](https://render.com/docs/logging)

| Log reason or fields | What to check |
| --- | --- |
| `http_error`, 401 or 403 | Render key, API project and model permissions. |
| `http_error`, 404 or `model_not_found` | Model ID and access for the project associated with the key. |
| `http_error`, 429 | `insufficient_quota` indicates a quota or billing issue. `rate_limit_exceeded` indicates a rate limit. |
| `http_error`, 400 | Read the safe `errorCode` and `errorParam` fields for an unsupported option or schema error. |
| `timeout` or `network_error` | Check provider latency or connectivity. A timeout ends the local wait. |
| `response_not_completed` | `incompleteReason` distinguishes a token cap from content filtering when supplied. |
| `refusal`, `missing_output_text`, `invalid_output_json`, `invalid_response` | The provider response could not be used. |
| `invalid_candidate_ids`, `stale_candidates` | Output validation or the availability recheck rejected the ranking. |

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

## Deploy on Render Free with Neon Free

The public instance is [Study Groups](https://study-groups-vwg1.onrender.com). On 2026-12-13, the HTTPS health route, home page, static assets, registration, local login, catalogue and group detail, local recommendations and logout were checked on the live service. The operator confirmed successful Neon migrations, live Google sign-in in Microsoft Edge and a live `gpt-6-luna` recommendation reported as 181 tokens in OpenAI Usage. The cause of the Chrome Safe Browsing warning during Google sign-in remains unknown. The unchanged Exercise 4 checker passed all 34 checks in Linux, including the public URL checks. See [READINESS.md](READINESS.md) for measured results.

1. In the [Neon Console](https://console.neon.tech), create a **Free** project. Choose a region near the Render service and create a database for the public demo, for example `study_groups`. Open **Connect**, select its branch, database and role, and copy the **direct** TLS connection string. Keep the provider's SSL parameters. Keep `study_groups_test` in local or CI PostgreSQL. [Neon connection instructions](https://neon.com/docs/connect/connect-from-any-app)
2. From the approved release checkout, install the locked dependencies and run the migrations once using the direct Neon URL. The optional seed creates the public demo catalogue. In PowerShell, enter the URL into that process without echoing it.

   ```powershell
   npm.cmd ci
   $env:DATABASE_URL = [Net.NetworkCredential]::new('', (Read-Host 'Neon direct URL' -AsSecureString)).Password
   npm.cmd run db:migrate
   # Optional, to show sample subjects and a group on the public demo.
   npm.cmd run db:seed
   Remove-Item Env:DATABASE_URL
   ```

   Run future migrations as a release step before deploying new code. Render's Free web tier does not include its managed pre-deploy command. [Render deploy steps](https://render.com/docs/deploys)
3. In Render choose **New → Web Service**, authorize the GitHub repository, select the approved deployed branch, choose **Docker** and **Free**, use the repository root and `./Dockerfile`, and set the health-check path to `/health`. Disable auto-deploy during initial setup if migrations are run manually. Express serves the HTML, bundled assets and API from one hostname. [Render web services](https://render.com/docs/web-services)
4. Configure Render environment values with the table in [READINESS.md](READINESS.md). Use `HOST=0.0.0.0`, `NODE_ENV=production` and Render's `PORT` (default 10000). Set `TRUST_PROXY=1` for direct use behind Render's ingress and verify forwarded headers after deployment. Put the TLS Neon URL in the Render dashboard as `DATABASE_URL`. A pooled URL is available in Neon if runtime connections require it; continue to use the direct URL for release migrations.
5. After Render assigns the hostname, register the exact public HTTPS URI ending in `/api/auth/google/callback` in Google and set `GOOGLE_CALLBACK_URL` to it. Set provider credentials only in the backend environment. Google is disabled when its configuration is absent. Recommendations work locally without OpenAI configuration.
6. Deploy only the approved revision. Check the public HTTPS `/health` and `/`, and test login and the catalogue from a real browser. Record the measured timings, OAuth and provider results, then put the verified origin without trailing slash in `course.json` and run `node checks/ex4.mjs`.
