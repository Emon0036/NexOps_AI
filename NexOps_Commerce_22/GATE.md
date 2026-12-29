# Phase handoff
Read the latest 2.2 entry in docs/commerce/PROGRESS.md first. Create the file if absent. Preserve prior work. Use one compact entry per phase and update it on retry.

    Phase | PASS / FAIL / BLOCKED / IN PROGRESS
    Changes and migration IDs
    Commands actually run and outcomes
    UI routes, widths, screenshot paths and fixes, or N/A
    Integration evidence (fixture / sandbox / live / unverified)
    Blockers and required environment variable names only
    Next action

Run relevant lint, tests and build from the verified local scripts in CONTRACT.md. Include focused negative cases. Fix failures in scope and rerun. Required checks that could not run are BLOCKED. Mark optional disabled providers separately. Never mark live integrations verified using fixtures. Stop after recording results. Wait for the user's next phase request.

## Retry prompt

Read NexOps_Commerce_22/CONTRACT.md and the latest 2.2 entry in docs/commerce/PROGRESS.md. Fix only the failed or blocked phase using its file and GATE.md. Re-run affected checks, record evidence and stop.
