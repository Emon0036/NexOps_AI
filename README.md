# NexOps_AI - testing branch

This branch contains only the testing files of NexOps_AI:

- backend/tests/ - backend unit/API tests (134) and real-MySQL integration tests in backend/tests/db/ (158)
- frontend/src/**/*.test.{js,jsx} - frontend component tests (110), with support in frontend/src/test/
- tests/e2e/ - Playwright end-to-end tests (84)
- Test configs: backend/vitest.config.js, backend/vitest.db.config.js, frontend/vite.config.js, playwright.config.js
- CI: .github/workflows/ci.yml

Total: 486 tests. The application code lives on the main branch; the tests import it from there, so they run from main / CI, not from this branch alone.
