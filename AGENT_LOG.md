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
