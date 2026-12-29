# VS Code setup

Open the NexOps_AI repository root. Keep this directory named NexOps_Commerce_22. Use one agent at a time on each change. The same prompts work in Codex and Claude Code.

## Claude Code
Use the official Claude Code panel where your account already has model access. Optional visual design plugin from Anthropic, installed once inside an interactive Claude Code CLI session:

```text
/plugin install frontend-design@claude-plugins-official
```

Or run this in the VS Code terminal if the Claude CLI is available:

```sh
claude plugin install frontend-design@claude-plugins-official
```

Use one method. Verify the plugin in /plugin and open a fresh session. If the command is unavailable, use DESIGN.md directly. A separate VS Code Agents window with “No models available” needs its own model access. This pack requires no Copilot upgrade.

[Official plugin](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/frontend-design) · [Installation](https://code.claude.com/docs/en/plugins/install)

## Persistent instructions for either agent
Optionally append the following block once to the relevant repository-root CLAUDE.md or AGENTS.md. Preserve existing instructions. The launch prompts already include these references.

> For NexOps commerce tasks read NexOps_Commerce_22/CONTRACT.md, the requested file under NexOps_Commerce_22/phases/ and NexOps_Commerce_22/GATE.md. Apply NexOps_Commerce_22/DESIGN.md to every UI change. Use frontend-design if available. Preserve the existing app, test the requested phase, update docs/commerce/PROGRESS.md and stop.

## Provider setup
Keep secrets in local private backend configuration or a deployment secret manager. If credentials are missing, state which integration needs them, the actual variable names found in the repo, where the owner configures them and how to retest. Never paste values into prompts. Replace any credentials previously exposed in chats before reuse. Ordinary local storefront work does not require an ngrok tunnel. Live inbound Meta webhook tests require a reachable HTTPS callback.
