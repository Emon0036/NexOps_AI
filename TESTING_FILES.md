# NexOps_AI — Testing Files

This branch contains only the testing files of NexOps_AI — 37 test files + 10 support/helper files + 4 configs + CI, roughly 52 files, 486 tests in total (134 backend unit/API + 110 frontend component + 158 real-MySQL integration + 84 end-to-end). The application code lives on the `main` branch; the tests import it from there, so they run from `main` / CI, not from this branch alone.

```text
NexOps_AI/
│
├── backend/
│   ├── tests/                          ← Layer 1: backend unit/API (134 tests)
│   │   ├── ai.test.js                  AI provider/prompt parsing, fake Groq fetch
│   │   ├── app.test.js                 app wiring, route registry
│   │   ├── config.test.js              env validation refuses bad config
│   │   ├── csrf.test.js                Origin + CSRF checks
│   │   ├── databaseConfig.test.js      DB config parsing/TLS rules
│   │   ├── errorHandling.test.js       error envelope, no stack/SQL leaks
│   │   ├── messenger.test.js           Page-token encryption, Meta client (fake fetch)
│   │   ├── migrator.test.js            migration checksum/lock rules
│   │   ├── readiness.test.js           health/ready, DB-down path
│   │   ├── security.test.js            roles, JWT forgery, password policy
│   │   ├── webhooks.test.js            Meta signature verification
│   │   ├── helpers.js                  buildTestApp(), unreachable-DB + test secrets
│   │   └── db/                         ← Layer 3: real-MySQL integration (158 tests)
│   │       ├── ai.test.js  assistant.test.js  autopilot.test.js
│   │       ├── auth.test.js  workspace.test.js  tenancy.test.js
│   │       ├── messenger.test.js  metaOAuth.test.js  webhooks.test.js
│   │       ├── operations.test.js  schema.test.js  migrations.test.js
│   │       ├── setup.js                loads TEST_DB_* from .env / CI
│   │       ├── testDatabase.js         reset + fresh-migrated DB, unique emails
│   │       └── authClient.js           browser-like client (cookies + CSRF)
│   ├── vitest.config.js                Layer 1 config — excludes tests/db/**
│   └── vitest.db.config.js             Layer 3 config — only tests/db/**, serial files
│
├── frontend/
│   ├── src/**/*.test.{js,jsx}          ← Layer 2: component tests (110), colocated
│   │   ├── app/routes.test.jsx
│   │   ├── features/auth/auth.test.jsx
│   │   ├── features/pages.test.jsx
│   │   ├── features/ai/ai.test.jsx
│   │   ├── features/businesses/workspace.test.jsx
│   │   ├── features/inbox/realtime.test.jsx
│   │   ├── features/integrations/metaOAuth.test.jsx
│   │   ├── features/inventory/inventoryAssistant.test.jsx
│   │   ├── lib/apiClient.test.js
│   │   └── shared/ui/Button.test.jsx
│   ├── src/test/                       test support
│   │   ├── mockApi.js                  in-memory fake API (owner/manager/viewer)
│   │   ├── renderRoute.jsx             real routes + AuthProvider, memory history
│   │   └── setup.js                    cleanup, console.error = failure
│   └── vite.config.js                  (test section: jsdom, setup file, include pattern)
│
├── tests/e2e/                          ← Layer 4: Playwright browser tests (84)
│   ├── auth.spec.js  smoke.spec.js  ui.spec.js  workspace.spec.js
│   ├── auth.setup.js                   signed-in session (the setup-project test)
│   ├── global-setup.js                 reset + migrate test DB before the run
│   └── helpers.js                      unique emails, console-error guard, API register
├── playwright.config.js                e2e projects, own ports 4100/5174, test DB only
│
├── .github/workflows/ci.yml            lint → unit → DB tests → build → e2e
└── package.json (root/backend/frontend)   test / test:db / test:e2e scripts
```

One file is shared territory: `backend/src/db/testDatabaseGuard.js` lives in production code but exists purely to protect tests (it refuses non-local / non-`*_test` / app databases), so it is kept on this branch as testing infrastructure.
