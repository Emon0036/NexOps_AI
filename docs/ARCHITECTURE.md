# Architecture

NexOps AI is a **modular monolith**: one backend process and one frontend app in a single npm-workspaces repository with one lockfile.

## Runtime topology

```
Browser ──► Vite dev server :5173 ──/api + /socket.io──► Express API :4000
            (production: reverse proxy, same origin; WebSocket upgrade enabled)
```

The browser talks to one origin. Locally, Vite proxies `/api` to the backend. In production a reverse proxy does the same, so auth cookies can be same-site and `SameSite=Lax`. CORS is configured only for the single `APP_ORIGIN`, as a fallback.

## Backend (`backend/`)

| Path                            | Responsibility                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server.js`                 | Loads `backend/.env` if present, validates config (fails closed), starts the HTTP server, authenticated Socket.IO and bounded webhook worker, and shuts them down on SIGINT/SIGTERM.                                                                                                                                                                                                |
| `src/app.js`                    | `createApp({ config, logger, db, extraRoutes })` builds the Express app without listening. The exact Meta callback gets bounded raw-body parsing before JSON middleware; all routes still use the registry.                                                                                                                                                                         |
| `src/routing/registerRoutes.js` | The route registry: every route declares `public`, `authenticated` or `business` access (plus a capability). Builds the middleware chain per route, asserts the public allowlist and records the route inventory.                                                                                                                                                                   |
| `src/config/env.js`             | `loadConfig(env)` validates environment variables with Zod and returns a frozen config object.                                                                                                                                                                                                                                                                                      |
| `src/config/database.js`        | Parses one set of MySQL settings (`DB_*` or `TEST_DB_*`): verified TLS by default, plain TCP only for a local host.                                                                                                                                                                                                                                                                 |
| `src/db/pool.js`                | `createDatabasePool` (mysql2 pool: UTC, strict SQL mode, utf8mb4, BIGINT/DECIMAL as strings), `pingDatabase`, `withTransaction`.                                                                                                                                                                                                                                                    |
| `src/db/migrator.js`            | Forward-only SQL migration runner with checksummed history and a named lock. CLI: `backend/scripts/migrate.js`.                                                                                                                                                                                                                                                                     |
| `src/db/testDatabaseGuard.js`   | Refuses any test-database target that is not local, not `*_test`, or the app database.                                                                                                                                                                                                                                                                                              |
| `src/middleware/`               | `requestContext` (request ID and access log), `security` (Helmet, CORS, rate limit), `csrf` (Origin and signed CSRF checks), `auth` (`requireAuth`, `resolveBusinessMembership`, `requirePermission`), `validate` (strict Zod), `errorHandlers` (404 and central error envelope).                                                                                                   |
| `src/modules/<feature>/`        | One folder per feature, containing routes, service and repository files as needed. Includes `webhooks` (signed Meta intake and durable worker), `messenger` (encrypted Page channels and inbox sync/reply), `metaOAuth` (owner Facebook login and Page selection), `ai` (provider adapter, tenant-scoped context, prompt/response validation, settings and knowledge), and `audit`. |
| `src/realtime/socket.js`        | Cookie/session authentication, origin checks, active inbox membership authorization, bounded business rooms and periodic revocation checks.                                                                                                                                                                                                                                         |
| `src/shared/`                   | Cross-cutting helpers: `AppError`, logger, and `security/` (role capabilities, passwords, tokens, cookies).                                                                                                                                                                                                                                                                         |

Middleware order: request context → security headers → CORS → API rate limit → cookie parser → raw body parser for `/api/v1/webhooks/meta` (1 MiB) → JSON body parser (100 KB) → Origin + CSRF check for unsafe methods except the signed Meta callback → `/api/v1` registry routes → 404 → error handler.

Per route (from the registry): `requireAuth` (JWT + active session in MySQL) → `resolveBusinessMembership` (business routes; 404 if not an active member) → `requirePermission` (403) → route rate limits → `validate` → handler.

### Conventions

- ESM, async/await, named functions, JSDoc on contracts.
- Throw `AppError(status, code, message, details?)` for expected failures. Any other error becomes a sanitized 500.
- Inject dependencies (`config`, `logger`, `db` pool) through factory parameters instead of importing globals, so the app stays testable.
- Do not add a layer (controller/service/repository) until it does real work.

## Frontend (`frontend/`)

| Path                      | Responsibility                                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.jsx`            | React root, fonts and global CSS.                                                                                                                                                                                                                 |
| `src/index.css`           | Tailwind v4 and the design tokens (light/dark). See [DESIGN.md](DESIGN.md).                                                                                                                                                                       |
| `src/app/`                | Router (`routes.jsx`, lazy pages in `pages.js`), route states (not found, forbidden, error), navigation model, role permissions (UX only) and the business context.                                                                               |
| `src/layouts/`            | Auth layout and the business shell: sidebar, topbar, breadcrumbs, business switcher, account menu, mobile drawer, preview banner.                                                                                                                 |
| `src/shared/ui/`          | Reusable accessible components (buttons, fields, cards, tables, tabs, modal/drawer, menu, toast, badges, charts, empty/error/loading states).                                                                                                     |
| `src/shared/lib/`         | Small helpers: class names, BDT/date formatting, focus trap, theme, paging, chart styles.                                                                                                                                                         |
| `src/features/<section>/` | One folder per page: auth, onboarding, businesses and the 12 business sections.                                                                                                                                                                   |
| `src/preview/fixtures.js` | **The only** source of sample data until real APIs exist. Never imported by services.                                                                                                                                                             |
| `src/lib/apiClient.js`    | **The only** HTTP client. It prefixes `/api/v1`, sends credentials, applies timeouts, adds the CSRF header to unsafe methods, coordinates a single refresh on 401, retries after a refresh conflict and converts error envelopes into `ApiError`. |
| `src/features/auth/`      | `AuthProvider` (session state from `/auth/me`), login/register pages and safe `next` redirects. Route guards in `src/app/AuthGuards.jsx` are UX only; the API enforces access.                                                                    |

Routes: `/login`, `/register`, `/forgot-password`, `/onboarding`, `/businesses` and `/app/:businessId/{overview,inbox,ai,customers,orders,products,inventory,finance,analytics,team,integrations,settings}`. Each page is a lazy chunk. State is local to pages; there is no global store.

## Testing

| Layer               | Tooling                                            | Location                                |
| ------------------- | -------------------------------------------------- | --------------------------------------- |
| Backend unit/API    | Vitest + Supertest                                 | `backend/tests/`                        |
| Backend SQL         | Vitest against a real isolated MySQL test database | `backend/tests/db/` (`npm run test:db`) |
| Frontend components | Vitest + React Testing Library (jsdom)             | `frontend/src/**/*.test.jsx`            |
| End-to-end          | Playwright (Chromium or installed Edge)            | `tests/e2e/`                            |

CI (`.github/workflows/ci.yml`) runs lint, unit tests, the SQL suite against a throwaway MySQL 8.4 service container, and build, then e2e. The e2e job gets its own throwaway MySQL 8.4 service: the Playwright backend runs with `NODE_ENV=test` against `TEST_DB_*` (reset and migrated by `tests/e2e/global-setup.js`), with fixed public test secrets. Locally, `test:db` and `test:e2e` share `nexops_test` and must not run at the same time.

Playwright uses ports 4000/5173 by default. Set `E2E_API_PORT` and `E2E_WEB_PORT` to use alternate local ports and avoid reusing already-running development servers.

## Data

One MySQL database (InnoDB, utf8mb4, UTC) with a shared schema, `business_id` on tenant-owned tables, versioned SQL migrations in `database/migrations/`, and parameterized queries via `mysql2`. Schema diagram, conventions, migration workflow and setup: [DATABASE.md](DATABASE.md).

## Workspace request flow

The business feature API uses the shared credentialed client. The router resolves the workspace from `/app/:businessId`. The shell loads the business and role from the API and remounts section content when the ID changes. Resource loads use business-specific keys, abort superseded requests and discard late results. The server resolves active membership for each business route. The business service uses transactions for owner creation and invitation acceptance.
