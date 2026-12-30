# NexOps AI

Multi-tenant business management SaaS, built as a modular monolith: a React/Vite frontend and a Node.js/Express API in one npm-workspaces repository.

> **Features:** accounts and secure sessions, multiple businesses with team roles, products, inventory with stock alerts, customers, orders, finance and analytics, a Facebook Messenger unified inbox with live updates and automatic scanning (or manual sync), and AI reply suggestions, auto-pilot and an inventory assistant.

## Requirements

- Node.js **24 LTS or newer** (developed and verified on 26; see `.nvmrc`)
- npm 10+ (ships with Node)
- Git

## Setup

```bash
npm install
cp backend/.env.example backend/.env     # Windows PowerShell: Copy-Item backend/.env.example backend/.env
```

Edit `backend/.env` in your editor. It is git-ignored. Fill in `DATABASE_URL`, `DIRECT_DATABASE_URL`, `TEST_DATABASE_URL` (the example file explains each one) and two random secrets, `JWT_ACCESS_SECRET` and `CSRF_SECRET` (the file explains how to generate them), then run `npm run db:migrate`. Never paste secrets into chat, issues or shell commands that are saved in history.

## Commands (run from the repository root)

| Command                 | What it does                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`           | Starts backend (http://localhost:4000) and frontend (http://localhost:5173) together. Ctrl+C stops both.                                   |
| `npm run dev:backend`   | Backend only, restarts on changes in `backend/src`.                                                                                        |
| `npm run dev:frontend`  | Frontend only; `/api` requests are proxied to the backend.                                                                                 |
| `npm run lint`          | ESLint plus a Prettier formatting check.                                                                                                   |
| `npm run lint:fix`      | Auto-fixes lint and formatting issues.                                                                                                     |
| `npm test`              | Backend (Vitest + Supertest) and frontend (Vitest + Testing Library) tests.                                                                |
| `npm run test:db`       | SQL integration tests against the isolated local Postgres test database (`TEST_DATABASE_URL`). Fails if it is not configured.              |
| `npm run db:migrate`    | Applies pending migrations via `DIRECT_DATABASE_URL`. `-- --status` only lists them; `-- --allow-remote` is required for a non-local host. |
| `npm run build`         | Production build of the frontend into `frontend/dist`.                                                                                     |
| `npm run test:e2e`      | Playwright tests. Resets and migrates the `TEST_DATABASE_URL` database, then starts both servers. Do not run it alongside `test:db`.       |
| `npm run start:backend` | Runs the backend without file watching.                                                                                                    |

Playwright needs a browser the first time: `npx playwright install chromium`. If an application-control policy blocks the downloaded browser (as on the current development machine), run the suite against installed Microsoft Edge instead: `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` (PowerShell: `$env:PLAYWRIGHT_CHANNEL='msedge'; npm run test:e2e`). The UI tests save screenshots to `screenshots/phase-04/` (git-ignored).

Open http://localhost:5173 after `npm run dev` and create an account. Create a business or accept a pending invitation on Your businesses. Switch workspaces from the sidebar. Operational modules awaiting implementation show labelled sample data.

To put the site online (Render and Neon), see [docs/DEPLOY.md](docs/DEPLOY.md).

## Repository layout

```
backend/              Express API (ESM)
  src/app.js          App factory (no port opened; imported by tests)
  src/server.js       Process entry: env loading, listen, graceful shutdown
  src/config/         Environment validation (Zod)
  src/middleware/     Request context, security, error handling
  src/modules/        Feature modules (auth, businesses, operations, messenger, ai, storefront, webchat, …)
  src/routing/        Route registry (public allowlist, access levels)
  src/shared/         Errors, logger, security helpers
  tests/              Vitest + Supertest tests
frontend/             React + Vite app
  src/app/            Router, route states, navigation, role permissions (UX only)
  src/layouts/        Auth layout and business shell (sidebar, topbar, switcher)
  src/features/       One folder per page
  src/shared/         Reusable UI components and helpers
  src/preview/        Sample data for the preview (single fixture module)
  src/lib/            Single API client
NexOps_Commerce_22/   Commerce design reference and phase pack (not built)
database/migrations/  SQL migrations (0001–0035)
tests/e2e/            Playwright end-to-end tests
scripts/dev.mjs       Runs both dev servers together
docs/                 Deployment guide and Commerce docs (architecture, progress, release checklist)
```

## Documentation

- [docs/DEPLOY.md](docs/DEPLOY.md): putting the site online with Render and Neon
- [docs/commerce/ARCHITECTURE.md](docs/commerce/ARCHITECTURE.md): Commerce structure and conventions
- [docs/commerce/PROGRESS.md](docs/commerce/PROGRESS.md): phase-by-phase progress and test evidence
- [docs/commerce/RELEASE_CHECKLIST.md](docs/commerce/RELEASE_CHECKLIST.md): release gates, security review and known limits
- [docs/commerce/RUNBOOK.md](docs/commerce/RUNBOOK.md): operating and rollback procedures
- [NexOps_Commerce_22/DESIGN.md](NexOps_Commerce_22/DESIGN.md): storefront design reference
