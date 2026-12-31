# WhalePort Development

[Home](../README.en.md) · [CLI](CLI.en.md) · [HTTP API](HTTP-API.en.md) · [MCP](MCP.en.md) · **Development** · [简体中文](DEVELOPMENT.md)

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

```mermaid
flowchart TB
    subgraph Clients["Clients & Settings UI"]
        CLI["CLI / MCP stdio"]
        HTTP["HTTP / MCP HTTP"]
        UI["Settings UI (src/client.js)"]
    end

    CLI -->|"POST /v1/*"| Index["src/index.js + src/tools.js<br/>auth & 15-tool validation"]
    HTTP -->|"POST /v1/* or /mcp"| Index
    UI -->|"/api/whaleport/settings"| Local["src/local.js<br/>connection / launchers / Skills"]

    Index --> Core["src/core.js<br/>operations / trackers"]
    Core <--> Gate["src/gate.js<br/>gate & 60s autoHandoff"]
    Core --> DSH["DSH Host services<br/>sessions / models / subagents / jobs / presets"]
```

- `src/client.js` loads the settings UI in the host. `src/index.js` registers the host settings route, manages loopback, authentication, and ports (`/v1/` allows mixed-case names guarded by the exact tool allow-list), passes source, title-prefix settings, and a live `isPreferencesWritable` getter to `src/core.js`, and exposes a separate `savePreferences` action for the Settings UI. `src/local.js` handles connection paths, managed CLI launchers, Skill directory links, and the shared `~/.dsh/whaleport/preferences.md` store (bounded raw read of `32 KiB + 4` bytes, 16 KiB post-normalization limit, BOM/CRLF normalization, 16-hex `sha256` logical version, and a cross-process write lock using `.recover` mutual exclusion plus atomic rename cleanup). Both launchers share `SHIM_VERSION`. Increment it only when installed scripts need an update. WhalePort treats unversioned managed scripts as version 0 and upgrades only older scripts when their paths are valid.
- `bin/whaleport.mjs` parses CLI arguments, launches stdio on demand, and slices long CLI waits (up to 240 seconds per HTTP request, supporting up to 24 hours via `--timeout-ms` and `--until-done`, separate from the 30-minute per-request limit shared by HTTP and MCP). `src/tools.js` defines shared validation (supporting nullable union types, `allowEmpty` scoped solely to `setPreferences.content`, and `pattern` checks for versions) and `readOnlyHint` annotations for all 15 tools (`wait` is `false` because it claims pending approvals and stops the handoff timer) across both MCP transports and the HTTP API.
- `src/core.js` integrates workspaces, models, sessions, subagents, and workflows:
  - `permissions` attaches optional `preferencesVersion` (`null` when missing/empty/whitespace) or `preferencesError` without altering the array shapes of `models` / `workspaces` or blocking existing operations; `preferences` (read-only, returning `editable` and `profile`) and `setPreferences` (pre-lock and in-lock live `preferencesWritable` checks, default `false`) never inject preferences into `dispatch` prompts.
  - Selects and checks the target session's model with `agent.model.select/current`. Calling `sessionController.selectModel` would update the default for manually created sessions.
  - Submission applies permissions and titles before registering `interactionMode` and `autoHandoff` just before `prompt`. Failure restores the prior state. Routing and `autoHandoff` live in memory only.
  - `errorTracker` listens to `llm/retry`, `turn/end`, `turn/start`, and `session/disposed`, passing through the 6 allow-listed `LlmFailure` fields into `error` and `runtimeErrors`. `wait` marks only entries actually included in the returned snapshot so errors report once without false positives.
  - `sessions` lists top-level unarchived sessions lightly via `sessionController.list` without activating cold ones; `stop` cancels the active root turn (keeping queued messages) and cascades interrupts to active descendant subagents by default (or interrupts only the named `agentId`, without stopping workflows), distinguishing `accepted`, `alreadyIdle`, and optional `stoppedChildren`; cascade `stop` uses `settlementSuppressor` (prepended `agent/pre-step` and `session/disposed` listeners) to suppress `subagent-settled` re-wakes on each interrupted child's direct parent (including nested descendants, cleared on user messages, explicit `resume`, failed `interrupt`, or TTL expiry); `resume` supports `mode: steer` to inject corrections into a running session (blocking only `input-required` and root-session retries).
  - `progress` reads a bounded persisted event window read-only, clips entries to 300 characters and 16 KB total, attaches `activeSubagents` on root queries (excluding `external` agents without local logs), and supports `agentId` drill-down plus bounded `sinceCursor`.
  - `configure` shares the session-level `submitting` lock with `send()`, validates permission presets and `verify()` model routes up front (short-circuiting on failure), writes root `model/selection` without changing the global default, and hands off pending items once when switching to `desktop` (returning `handedOffCount`).
- `src/core.js` creates `interactionGate(ctx)` from `src/gate.js`. It prepends handlers for `approval/request` and `user-questions/request` and routes by root session. Held items start an independent 60-second `autoHandoff` timer, load tool arguments asynchronously, and wake `wait`. `claim()` stops the timer only when an external `wait` returns `input-required`, keeping `status`, `result`, `sessions`, and `progress` read-only. `status` combines held items, continued question projections, and host UI events. For `respond`, the gate settles an `interactionId` or calls `next()` for handoff to the current DSH interface. Core routes a `callId` to `userQuestions.answer`. Both question paths share `answerOf`. Disposal aborts pending items, wakes waiters, and removes listeners.

## Compatibility and verification

The plugin requires Node.js ≥22.15.0 and supports DSH `>=0.3.0-rc.1 <0.5.0-0`. The workspace main directory comes from `Workspace.path` on DSH 0.3 and from the default environment’s main directory on DSH 0.4; DSH 0.4 also exposes additional directories through `environments.get` (`workspaceAdditionalDirectories`, `[]` when there are none; omitted on DSH 0.3) and reports `sessionCount` excluding archived sessions. `workspaces` returns `workspaceId`, `workspaceTitle`, `workspacePath`, `workspaceAdditionalDirectories` (DSH 0.4), and `sessionCount`. `dispatch` accepts `cwd` or `workspaceId` (exactly one, mutually exclusive): dispatching by `cwd` proceeds directly only on exactly one `main-exact` hit; otherwise it is rejected and candidates are returned in full across `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` (each with `matchedDirectory`) for the caller to retry with `workspaceId`.

When upgrading DSH, check injected services, model resolution, session events, subagent slots, persisted workflow events, settings UI loading, and discovery and launch of the bundled Node.js.

Tests use a simulated host and jsdom to check the plugin. CLI and MCP tests use real loopback connections and subprocesses. The package script writes a tgz to `dist/`, installs offline with a temporary HOME and empty cache, and checks guides, assets, repeated installation, and a simulated upgrade.

For API changes update the [CLI guide](CLI.en.md), [MCP guide](MCP.en.md), [HTTP API guide](HTTP-API.en.md), affected Skills, and [changelog](../CHANGELOG.md).

## Before contributing

- **Keep scope clear**: Check whether a proposed feature belongs in WhalePort's scheduling and control layer. Runtime stream interception or automated policies often fit better as a separate DSH plugin.
- **Check target host source**: When adding host event hooks or relying on runtime behavior, verify against the DSH source within `engines.dsh`.
- **Separate verification sources**: State clearly what was covered by the simulated host tests and what was verified against a live DSH Desktop or Web instance.
- **Sync guides and tests**: When changing an operation contract or field, update all three bilingual guides, affected Skills, and `test/guides.test.js`.
