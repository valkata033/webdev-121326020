# Study Groups deployment readiness

## Live URL

The public deployment is [Study Groups on Render](https://study-groups-vwg1.onrender.com), with Express and React at one origin and Neon PostgreSQL. `course.json` records this address. The deployment operator confirmed that the Neon migrations applied successfully. Follow the [deployment instructions](USAGE.md#deploy-on-render-free-with-neon-free).

**How I checked:** On 2026-12-13 the public HTTPS origin returned 200 from `/health`, `/`, both bundled assets and a direct group URL. The health payload was `{"status":"ok"}` and the page title was `Study Groups · ТУ-София`. A synthetic account registered and signed in over HTTPS. The authenticated API returned three subjects, two groups, group details and an empty personal group list. Local recommendations returned 200. Logout returned 204 and the old cookie returned 401. The synthetic account remains in the hosted database with its session revoked.

## Environment variables

| Variable | Where | Value or purpose |
| --- | --- | --- |
| `HOST` | Runtime | `0.0.0.0` inside Docker and Render. Local Node defaults to loopback. |
| `PORT` | Runtime | Render's assigned port. Docker default is 3000. |
| `NODE_ENV` | Runtime | `production` for the public Express service. |
| `TRUST_PROXY` | Runtime | `1` for the single trusted hop on a direct Render ingress path. Defaults to off when run directly. |
| `DATABASE_URL` | Backend secret | Neon TLS connection string on Render. Use the direct URL for release migrations. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Backend configuration | OAuth credentials in hosting settings and the exact public HTTPS callback URI. Google stays disabled while these are absent. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Backend configuration | Private API key and a Responses model with Structured Outputs. Local ranking remains available without them. |
| `MCP_TOKEN` | Private stdio client environment | Scoped, expiring credential for an account. |
| `TEST_DATABASE_URL` | CI and local tests | Separate PostgreSQL database for test schemas. |
| `POSTGRES_PASSWORD`, `POSTGRES_PORT`, `BACKEND_URL` | Local development | Docker Compose database credentials/port and Vite proxy target. |

**How I checked:** Compared the template with the Express entry point, Compose file, Vite proxy, provider adapters and CI workflow. The local image ran as UID 1000 on Node.js 22.24.0 and listened on the overridden port. Hosted GitHub Actions passed all four jobs (`test`, `coverage`, `mcp`, `spec`) on deployment commit `447f554`. [GitHub Actions run](https://github.com/valkata033/webdev-121326020/actions/runs/49130304381)

## When things fail

- An unavailable database makes the running backend's health check return 503. If startup cannot connect to PostgreSQL, the app exits before listening.
- Catalogue failures show a message and a retry control. A missing, timed-out or invalid model answer falls back to local ranking.
- Render and Neon Free can idle. A controlled public cold-start measurement is pending.

**How I checked:** The catalogue browser scenario interrupted one HTTP request and then retried against the real API. AC-13 and the browser recommendation test exercised the timeout and local result using a simulated model. Database failure behavior was checked in the server and health-handler code.

## Four states of the catalogue

| State | Evidence |
| --- | --- |
| Loading | [Catalogue skeleton](docs/screenshots/catalogue-loading.png) while Playwright delays a request |
| Empty | [No matches](docs/screenshots/catalogue-empty.png) after filtering |
| Error | [Network error and retry](docs/screenshots/catalogue-error.png) after interrupting one request |
| Success | [Matching group](docs/screenshots/catalogue-success.png) returned by PostgreSQL |

**How I checked:** Seven browser tests passed in Linux. They used the production build and a separate, seeded PostgreSQL schema. The first card stayed at the skeleton's position at 380, 768 and 1280 px. The sums of observed layout shifts in Linux were 0.00000, 0.00405 and 0.00266 respectively. The tested interactive controls measured at least 44 × 44 CSS pixels. See the [UI checklist](docs/UI.md).

## Request waterfall

One local Chromium navigation with an existing session, no artificial network delay. Values are relative to navigation start.

| Request | Start (ms) | Response complete (ms) |
| --- | ---: | ---: |
| `/` | 0.0 | 2.2 |
| JavaScript bundle | 5.1 | 10.7 |
| CSS bundle | 5.2 | 9.9 |
| `/api/auth/me` | 51.5 | 55.6 |
| `/api/subjects` | 92.1 | 97.8 |
| `/api/groups` | 92.2 | 99.7 |

**How I checked:** The Playwright waterfall test printed navigation/resource timings from Chromium. The subject and group fetches begin together after session validation. Separately, a sequential public HTTPS smoke run measured response headers at 307 ms for `/health`, 94 ms for `/`, 167 ms for the JS asset, 379 ms for CSS, 126 ms for subjects and 80 ms for the catalogue. Those samples combine network and server time and do not establish cold-start latency.

## Security checks

- Production emits `Secure`, `HttpOnly` and `SameSite=Lax` for the browser session. OAuth callback URLs come from explicit configuration. Public HTTPS and the cookie attributes were verified through Render. Internal forwarded-header handling was reviewed in configuration.
- Test coverage exercises login, logout, local-session binding during Google linking, MCP credential expiry and organizer-only writes. Production dependencies still include the four existing high-severity Prisma audit entries documented in [USAGE.md](USAGE.md#dependency-audit).

**How I checked:** Inspected the public HTTPS login response header and checked unauthorized access, authenticated access and old-cookie rejection after logout. Reviewed the trusted-hop setting against [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/) and [Render web service documentation](https://render.com/docs/web-services).

## Known gaps by risk

1. **High — dependency advisories.** The current Prisma CLI tree has two upstream advisories reported as four high-severity findings. A compatible remediation has not been validated.
2. **Medium — Chrome Safe Browsing warning during Google sign-in.** On 2026-12-13, the deployment operator confirmed a successful live Google sign-in in Microsoft Edge and reported a Safe Browsing warning in Chrome. The exact blocked URL and the cause are still unknown.
3. **Medium — cold starts.** Response samples exist for the running public service. A controlled cold-start measurement is still open.

**How I checked:** The Docker install reported the existing audit findings. The public OAuth start endpoint returned a redirect to `accounts.google.com` with the HTTPS callback on the Render origin. Google's public report displayed “No available data” for the homepage, OAuth start and callback. The Edge sign-in and Chrome warning are operator observations. There was no controlled idle interval before the public smoke run. [Google Safe Browsing report](https://transparencyreport.google.com/safe-browsing/search?url=study-groups-vwg1.onrender.com)

## Model in production

With per-request consent the app sends the discipline name, format/time preferences and up to 20 candidates with temporary IDs plus next meeting times. Emails, account IDs, real group IDs, titles, links and locations stay in the app. The adapter requests `store: false`. Missing settings, timeout, 429 or invalid candidates trigger deterministic local fallback. Availability is checked again after the model returns.

On 2026-12-13 the deployment operator confirmed a successful live recommendation with `gpt-6-luna` after consenting to the provider request. The public UI displayed “Предложения от модела” and OpenAI Usage reported **181 tokens**. The input/output breakdown and actual charge were not supplied.

The published standard rates for `gpt-6-luna` on 2026-12-13 were $0.10 per million uncached input tokens and $0.50 per million output tokens. An illustrative split of 160 uncached input and 21 output tokens would cost **$0.0000265**. This split is an assumption for the pricing example, and the actual charge remains unknown. [Model capabilities and prices](https://developers.openai.com/api/docs/models/gpt-6-luna)

**How I checked:** The live result and token count come from the deployment operator's observation of the public interface and OpenAI Usage. AC-13 and AC-14 use a simulated client for a timeout, invalid candidate IDs and a group that becomes full. Playwright captured [waiting](docs/screenshots/recommendations-loading.png) and the [local result after a simulated timeout](docs/screenshots/recommendations-local.png).

## MCP in production

The project tools are stdio tools. They get an account from `MCP_TOKEN`, which is stored as a hash and expires after seven days. Search, personal group list and join use the same services as HTTP. A separately launched authorized MCP client can be configured with a database connection and a token for the intended account. No public MCP HTTP endpoint is planned.

**How I checked:** Exercise 1 verifies the lecture protocol and tools. AC-8 starts the stdio process, verifies authorized calls and rejects reused membership and revoked credentials against the test database. Execution with the hosted Neon database is pending.
