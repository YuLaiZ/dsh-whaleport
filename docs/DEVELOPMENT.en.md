# Development

[Home](../README.en.md) · [简体中文](DEVELOPMENT.md)

## Build from source

Use Node.js 24 and npm to run these commands from the repository root. The installable archive contains runtime files, assets, and documentation.

```sh
npm ci
npm run build
npm test
DSH_PRIMARY_RUNTIME="/path/to/runtime/primary-runtime" sh test/package.sh
```

For the package test, replace the example path with the primary-runtime directory in your DSH Desktop installation.

`build.js` bundles `mcp.js` and the SDK into `src/mcp.cjs` with esbuild and generates the dependency license file. Rebuild after editing the source entry. Both `npm test` and `npm pack` build automatically. Build before loading from source.

For local development, run `npm run build` first, then load the repository root via a local directory link (`link`) in DSH Plugins, or install the `.tgz` created by `npm pack`. Rebuild and reload DSH as needed after editing source files.

## Choose an instance

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start).

Read `profileContext.name` with a Desktop fallback. Persist `profile` and `pid` on every save. Discovery requires `enabled`, `active` and a live PID when provided. Older files may omit the PID. Prefer `DSH_PRIMARY_RUNTIME` and never use Electron as Node.js. Desktop uses its bundled Node.js. When that runtime is unavailable, Web uses the Node.js executable running the server.

CLI and MCP stdio automatically select the only running instance. With multiple instances they list the names and require `--profile <name>`. An explicit selection never falls back to another instance.

## Request paths

```text
CLI ─────────────────┐
MCP stdio → CLI ─────┼→ POST /v1/* ─┐
HTTP client ─────────┘              ├→ operations → DSH
MCP Streamable HTTP → POST /mcp ────┘
DSH Settings → /api/whaleport/settings → service / links
```

- `src/client.js` loads the settings UI in the host. `src/index.js` registers the host settings route and manages loopback, authentication and ports. `src/local.js` handles connection paths, managed CLI launchers, and Skill directory links. Both launchers share `SHIM_VERSION`. Increment it only when installed scripts need an update. WhalePort treats unversioned managed scripts as version 0 and upgrades only older scripts when their paths are valid.
- `bin/whaleport.mjs` parses CLI arguments and launches stdio on demand. `src/tools.js` defines validation and tool descriptions shared by both MCP transports and the API.
- `src/core.js` integrates workspaces, models, sessions, subagents and workflows. It selects and checks the target session's model with `agent.model.select/current`. Calling `sessionController.selectModel` would update the default for manually created sessions.

`src/index.js` passes source and prefix settings to `src/core.js`. Submission applies permissions and titles before registering the interaction mode just before `prompt`. Failure restores the prior mode. Routing lives in memory.

`src/core.js` creates `interactionGate(ctx)` from `src/gate.js`. It prepends handlers for `approval/request` and `user-questions/request` and routes by root session. Held items wake `wait` and tool arguments load asynchronously. `status` combines held items, continued question projections and host UI events. For `respond`, the gate settles an `interactionId` or calls `next()` for handoff to the current DSH interface. Core routes a `callId` to `userQuestions.answer`. Both question paths share `answerOf`. Disposal aborts pending items, wakes waiters and removes listeners.

`src/core.js` also creates `effortController(ctx)` from `src/effort.js`. For top-level sessions opted into `effortMode: "adaptive"`, it prepends an `agent/request` handler and observes `llm/stream` and `tools/result` to keep initial planning high, drop to a lower effort during execution, briefly boost on actionable tool errors, and cool down or lock low on reasoning meltdowns or repeat loops—leaving unmanaged and fixed-effort sessions untouched.

## Compatibility and verification

The plugin requires Node.js ≥22.15.0 and supports DSH `>=0.3.0-rc.1 <0.4.0-0`. When upgrading DSH, check injected services, model resolution, session events, subagent slots, persisted workflow events, settings UI loading, and discovery and launch of the bundled Node.js.

Tests use a simulated host and jsdom to check the plugin. CLI and MCP tests use real loopback connections and subprocesses. The package script writes a tgz to `dist/`, installs offline with a temporary HOME and empty cache, and checks guides, assets, repeated installation and a simulated upgrade.

For API changes update the [bilingual reference](HTTP-API.en.md), affected Skills and [changelog](../CHANGELOG.md).
