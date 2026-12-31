# WhalePort MCP

[Home](../README.en.md) · [CLI](CLI.en.md) · [HTTP API](HTTP-API.en.md) · **MCP** · [Development](DEVELOPMENT.en.md) · [简体中文](MCP.md)

Connect MCP-native AI assistants such as Claude Code, Cursor, and Codex to your local DSH to delegate tasks, check progress, handle approvals, collect results, and continue sessions.

## Quick setup

1. Open DSH **Plugins → WhalePort → Settings** and make sure **Service** shows **Running**.
2. Switch to **MCP** under **Connection methods**.
3. Copy the configuration for your client's transport and add it to your MCP client. `stdio` is recommended for daily local use.

If you want AI assistants to follow the dispatch, permission, approval, and long-task rules, install the [MCP Skill](../skills/whaleport-mcp/SKILL.md) as well.

### Choose a transport

Both transports expose the exact same fifteen tools:

| Transport | Best for | Setup |
| --- | --- | --- |
| **stdio** (Recommended) | Local clients (Claude Code, Cursor, Codex, etc.) | The client starts it directly. No manual token setup is needed. Supports **Copy instructions for AI**. |
| **Streamable HTTP** | Clients connecting over a local HTTP URL | Click **Copy configuration** (includes active URL and token) and paste into client settings |

Expand **View configuration JSON** in Settings to inspect the generated JSON (adjust the config key path to match your client).

## Choose an instance

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start). Desktop uses its bundled Node.js. When that runtime is unavailable, Web uses the Node.js executable running the server.

Settings binds each `stdio` configuration to the current instance. The last two entries in `args` are `"--profile", "<profile>"`, for example `"--profile", "desktop"` or `"--profile", "web"`. Each tool call checks the selected instance and never falls back to another one.

When running `whaleport mcp` manually, you can omit `--profile` if only one instance is running. With multiple instances, the command lists their names and requires `--profile <name>`. For Streamable HTTP, copy the URL and token from the target instance.

## stdio

Click **Copy instructions for AI** and paste the prompt into your AI assistant to have it configure stdio automatically. The assistant will let you know if the client needs a restart or reload.

To configure manually, click **Copy configuration** (which embeds your machine's actual absolute paths). The client runs `whaleport` directly with DSH's Node.js runtime—**no separate CLI installation is required**. If you move DSH or the plugin folder later, copy the configuration again.

**macOS example**

```json
{
  "mcpServers": {
    "whaleport": {
      "command": "/path/to/dsh/runtime/primary-runtime/dependencies/node/bin/node",
      "args": ["/path/to/plugin/bin/whaleport.mjs", "mcp", "--profile", "desktop"]
    }
  }
}
```

**Windows example**

```json
{
  "mcpServers": {
    "whaleport": {
      "command": "C:\\path to dsh\\resources\\runtime\\primary-runtime\\dependencies\\node\\bin\\node.exe",
      "args": ["C:\\path to plugin\\bin\\whaleport.mjs", "mcp", "--profile", "desktop"]
    }
  }
}
```

## Streamable HTTP

Switch to **Streamable HTTP** and click **Copy configuration**. The JSON preview in Settings hides the token as `<TOKEN>`, while the copied configuration fills in the live URL and real token. Paste it directly into trusted client settings and avoid pasting the token into AI chats (switch back to `stdio` if you want AI-assisted setup).

Update the configuration and reconnect whenever the port or token changes. This endpoint only accepts local stateless JSON `POST` requests; legacy SSE is not supported (see the [HTTP API guide](HTTP-API.en.md) for auth and size limits).

```json
{
  "mcpServers": {
    "whaleport": {
      "type": "http",
      "url": "http://127.0.0.1:17431/mcp",
      "headers": {"Authorization": "Bearer <TOKEN>"}
    }
  }
}
```

## Verify the connection

After saving your client settings and restarting/reloading the client:

1. Confirm that `whaleport` exposes all 15 tools: `workspaces`, `models`, `permissions`, `sessions`, `dispatch`, `resume`, `configure`, `stop`, `status`, `progress`, `wait`, `result`, `respond`, `preferences`, and `setPreferences`.
2. Ask your AI assistant to list your current DSH workspaces and available models and confirm a real list comes back (a tool list alone under `stdio` does not verify DSH connectivity).

## Full tool and parameter reference

### Shared validation rules

- Every tool takes a JSON object and rejects extra properties (`additionalProperties: false`).
- All string fields must contain non-whitespace text; request bodies are capped at 1 MiB.
- A single MCP `wait` call is capped at 30 minutes (`timeoutMs` integer `1`–`1800000`).

### Overview of all fifteen tools

| Tool | Purpose | Required | Optional |
| --- | --- | --- | --- |
| `workspaces` | List registered workspaces | None | None |
| `models` | List model routes and supported reasoning efforts | None | `provider` |
| `permissions` | List permission presets, optional session preset, and `preferencesVersion` / `preferencesError` | None | `sessionId` |
| `preferences` | Read shared dispatch preferences, version, editability, and `profile` | None | None |
| `setPreferences` | Update or clear shared dispatch preferences with optimistic version checking | `content`, `expectedVersion` | None |
| `sessions` | List top-level unarchived sessions lightly by recent activity | None | `cwd`, `workspaceId`, `query`, `limit` |
| `dispatch` | Create a top-level session and submit a task asynchronously | `cwd` / `workspaceId` (exactly one), `model`, `prompt` | `effort`, `permission`, `title`, `client`, `interactionMode`, `autoHandoff` |
| `resume` | Send a new instruction to an idle session, or steer a running session with `mode: steer` | `sessionId`, `prompt` | `model`, `effort`, `permission`, `title`, `client`, `interactionMode`, `autoHandoff`, `mode` |
| `configure` | Change permission, routing, auto-handoff, model, or effort at runtime | `sessionId` + at least one | `permission`, `interactionMode`, `autoHandoff`, `model`, `effort` |
| `stop` | Cancel the active turn and active subagents, or interrupt one subagent | `sessionId` | `agentId` |
| `status` | Read aggregated snapshot and runtime errors | `sessionId` | None |
| `progress` | Read latest step summaries and active subagents | `sessionId` | `limit`, `agentId`, `sinceCursor` |
| `wait` | Wait for turn, subagents, and workflows to settle or request input | `sessionId` | `timeoutMs` |
| `result` | Read latest status and final reply | `sessionId` | None |
| `respond` | Answer or hand off one pending interaction | `sessionId` + one locator + one action | `interactionId`, `callId`, `decision`, `answers`, `selected`, `custom`, `approve`, `feedback`, `cancel`, `handoffToDesktop` |

### Discovery: `workspaces` / `models` / `permissions` / `sessions`

#### `workspaces`

No parameters (pass `{}`). Returns registered DSH workspaces, each with `workspaceId` (workspace ID, previously `id`), `workspaceTitle` (workspace title, previously `title`), `workspacePath` (physical path of the main directory, previously `path`), `workspaceAdditionalDirectories` (string array of additional directories; always returned on DSH 0.4—host provides `defaultEnvironmentId` and `environments.get`—`[]` when there are none, main directory removed and deduplicated by first occurrence, omitted on DSH 0.3), and `sessionCount` (unarchived sessions, excluding `archivedSessionIds`).

#### `models`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `provider` | No | Non-empty string | All providers | Provider ID to filter the model catalog. |

#### `permissions`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | No | Non-empty string | — | Top-level session ID. Pass `{}` for catalog only; pass a session ID to also read `current.preset` (`sandbox` and `approval` for known non-custom presets). A preset with `requiresConfirmation: true` needs the user's risk confirmation before you select it. |

#### `preferences`

No parameters (pass `{}`, annotated `readOnlyHint: true`). Returns `{ content, version, editable, profile }`.

#### `setPreferences`

Annotated `readOnlyHint: false`. Requires enabling the per-instance external-edit toggle in WhalePort settings (default off). Preferences are free-form text interpreted by calling agents rather than enforced server-side or injected into downstream prompts.

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `content` | Yes | String (empty allowed) | None | Full Markdown text (max 16 KiB UTF-8); empty or whitespace clears and deletes the file. |
| `expectedVersion` | Yes | 16-char lowercase hex or `null` | None | Current logical version; `null` when missing, empty, or whitespace-only. |

#### `sessions`

Returns `{"sessions":[...]}` sorted by recent activity without activating cold sessions. Each item includes `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (the host's root boolean, not aggregated `status`), `updatedAt`, plus `interactionMode` / `autoHandoff` in memory and `permission` when mounted.

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `cwd` | No | Non-empty string | Unfiltered | Absolute registered root path of the session workspace; exclusive with `workspaceId`. |
| `workspaceId` | No | Non-empty string | Unfiltered | Exact workspace ID from `workspaces`; exclusive with `cwd`. Unknown IDs error with `Unknown DSH workspaceId.`. |
| `query` | No | Non-empty string | Unfiltered | Case-insensitive substring match against titles. |
| `limit` | No | Integer `1`–`100` | `20` | Maximum number of sessions to return. |

### Dispatch and follow-up: `dispatch` / `resume`

#### `dispatch`

Creates a top-level session and submits the task asynchronously. The receipt includes `profile`, the instance that actually took the request (plus `interactionMode`, `autoHandoff`, `permission`, and the `workspaceId` used for this dispatch). `cwd` and `workspaceId` are required and mutually exclusive; passing both or neither errors with `Specify exactly one of cwd and workspaceId.`.

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `cwd` | One of two | Non-empty string | — | Absolute, existing path; resolved to its physical path and matched by `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` priority (exactly one `main-exact` dispatches directly; otherwise rejected with `workspaces` candidates); exclusive with `workspaceId`. Match the caller’s current workspace rather than falling back to a shared parent workspace. |
| `workspaceId` | One of two | Non-empty string | — | Exact workspace ID from `workspaces`, exclusive with `cwd`; an unknown ID errors with `Unknown DSH workspaceId.`. |
| `model` | Yes | Non-empty string | — | Exact `provider/model` route from `models`. |
| `prompt` | Yes | Non-empty string | — | Full task text including line breaks and constraints. |
| `effort` | No | Non-empty string | Model default | Effort ID supported by `model`. |
| `permission` | No | Non-empty string | Host default | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. |
| `title` | No | Non-empty string | Auto summary | Pins title and disables automatic summaries; up to 80 UTF-8 bytes including prefix. Receipt includes `title` and `titleTruncated`. |
| `client` | Conditional | Non-empty string | — | Required short caller name when the Client prefix is enabled. |
| `interactionMode` | No | `"whaleport"` \| `"desktop"` | `"whaleport"` | Routes future new interactions; `desktop` means the DSH interface for this instance. |
| `autoHandoff` | No | Boolean | `true` | Hands an unclaimed `whaleport` interaction to the DSH interface for this instance after 60 seconds. |

#### `resume`

Appends a new instruction to an idle, unarchived top-level session (or pass `mode: "steer"` to inject a correction into a running session) and returns a receipt (with `profile`).

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Top-level session ID. |
| `prompt` | Yes | Non-empty string | — | Follow-up instruction text. |
| `model` | No | Non-empty string | Keep current | Exact `provider/model` route from `models`. |
| `effort` | No | Non-empty string | Model default / current | Requires `model` when provided. |
| `permission` | No | Non-empty string | Unchanged | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. |
| `title` | No | Non-empty string | Unchanged | Pins title and disables automatic summaries; up to 80 UTF-8 bytes including prefix. |
| `client` | Conditional | Non-empty string | — | Required when the Client prefix is enabled and `title` is supplied. |
| `interactionMode` | No | `"whaleport"` \| `"desktop"` | Keep in-memory route | Lost after plugin reload; pass again when it matters. |
| `autoHandoff` | No | Boolean | Keep old value | Explicit value overrides the previous setting. |
| `mode` | No | `"queue"` \| `"steer"` | `"queue"` | `steer` allows injecting a correction into a `running` session (including while sibling subagents run). `input-required` and root-session retrying states are still rejected (subagent retries do not block steering). |

### Runtime control: `configure` / `stop`

#### `configure`

Changes settings of a top-level session at runtime. **Pass at least one option besides `sessionId`.**

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Target top-level session ID. |
| `permission` | At least one | Non-empty string | Unchanged | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. Changing permission never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). |
| `interactionMode` | At least one | `"whaleport"` \| `"desktop"` | Unchanged | Switching to `desktop` hands every WhalePort-held pending item of that session to the DSH interface for this instance once and returns `handedOffCount`; switching back only takes over new items. |
| `autoHandoff` | At least one | Boolean | Keep old value | Memory only; resets on plugin reload. |
| `model` | At least one | Non-empty string | Unchanged | Exact `provider/model` route; `model` alone falls back to that model's default effort. |
| `effort` | At least one | Non-empty string | Unchanged; model default when changing model | Supported by target or current model; `effort` alone keeps the current model (errors if none recorded). |

`configure` validates the preset and model route first (any failure short-circuits without touching the permission, interaction mode, auto-handoff, or pending items), then applies the permission. Passing `model` / `effort` records the choice in the root session's `model/selection` (never the global default); the returned `selection` is the recorded choice, applied to the next step while running or waiting for input and to the next `resume` when idle, without interrupting the running request or a same-step retry (to switch models during a retry, still `stop` then `resume`).

#### `stop`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Cancels the active root turn and active subagents (keeping queued messages). |
| `agentId` | No | Non-empty string | Omitted (whole tree) | Interrupts only that subagent in this session tree without stopping the root turn or sibling subagents; errors if outside the tree or unreadable. For `external` subagents this is best-effort based on tree-level `occupiedSlots > 0`. |

Returns `accepted: true` (with optional `stoppedChildren` listing interrupted subagent IDs), or `accepted: false` with `alreadyIdle: true` when the target scope (root turn and active subagents, or the named subagent) was idle or unloaded; does not stop workflows or subagents still starting. Both include the latest snapshot—cancellation and interrupts converge asynchronously, so check `status`, `activeChildren`, and `occupiedSlots`.

### Monitoring and results: `status` / `progress` / `wait` / `result`

#### `status`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Read-only aggregated snapshot; never claims interactions or cancels the 60-second timer. |

#### `progress`

Returns the latest persisted step summaries (`turn-start`, `assistant`, `tool-call`, `tool-result`, `job`, `retry`, `turn-end`; each text clipped to 300 characters and the list to 16 KB), the latest `cursor`, and `lastActivityAt` read-only; a root query also adds active subagents in `activeSubagents` (`agentId`, optional `name` / `label`, `mode`, and `state` of `running` or `waiting-input`, omitted when none; finished subagents are not listed, and running `external` agents never appear because they have no local Session — watch `occupiedSlots` in `status` instead).

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Target top-level session ID. |
| `limit` | No | Integer `1`–`50` | `10` | Maximum number of recent steps to return. |
| `agentId` | No | Non-empty string | Root session | From `activeSubagents`; drills into one subagent (errors for IDs outside the tree, `external` agents, or unreadable catalogs). |
| `sinceCursor` | No | Non-negative integer | Unfiltered | Returns only steps after that cursor within the recent window; `truncated: true` if clipped or unreachable. |

#### `wait`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Only a `wait` returning `input-required` with that `interactionId` claims it and stops the 60-second timer. |
| `timeoutMs` | No | Integer `1`–`1800000` | `30000` | Single-request budget capped at 30 minutes; set your client timeout higher than `timeoutMs`. |

#### `result`

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Read-only; same as `status`, including `reply` when available. |

### Pending interactions: `respond`

Use the top-level `rootSessionId` as `sessionId`. **Supply exactly one of `interactionId` or `callId`, and exactly one action below.**

| Argument | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Top-level `rootSessionId`. |
| `interactionId` | One of two | Non-empty string | — | Interaction ID from `pendingDetails` (`source: "whaleport"`). |
| `callId` | One of two | Non-empty string | — | Only for `source: "continued"` background questions; cannot combine with `decision`, `cancel`, or `handoffToDesktop`. |
| `decision` | One action | `"allow-once"` \| `"reject"` \| `"cancel"` | — | One-time tool approval decision; never approve actions exceeding the caller session's own permission—escalate to the user instead. |
| `approve` | One action | Boolean | — | Approve (`true`) or decline (`false`) one plan or permission question; never approve a permission upgrade exceeding the caller session's own permission—escalate to the user instead. |
| `feedback` | No | Non-empty string | — | Only for feedback when declining a plan; requires `approve: false`. Permission questions do not accept feedback text. |
| `selected` | One action | Unique non-empty string array (≥1) | — | Selected exact labels for a single question; may combine with `custom`. |
| `custom` | One action | Non-empty string | — | Free text for a single question; may combine with `selected`. |
| `answers` | One action | Object array (≥1) | — | Each item `{id, selected?, custom?}` with unique `id` and at least one of `selected` or `custom` (`additionalProperties: false`). |
| `cancel` | One action | `true` | — | Cancel a blocking question. |
| `handoffToDesktop` | One action | `true` | — | Transfer this interaction once to the DSH interface for this instance. |

### Debugging examples

```json
{
  "name": "dispatch",
  "arguments": {
    "cwd": "/absolute/project",
    "model": "demo/review",
    "effort": "max",
    "permission": "read-only",
    "title": "Test review",
    "prompt": "Review the tests without editing files."
  }
}
```

```json
{"name":"wait","arguments":{"sessionId":"session-example","timeoutMs":30000}}
```

```json
{"name":"progress","arguments":{"sessionId":"session-example","limit":10}}
```

```json
{"name":"sessions","arguments":{"query":"review","limit":10}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","interactionMode":"whaleport","autoHandoff":false}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","effort":"high"}}
```

```json
{"name":"stop","arguments":{"sessionId":"session-example"}}
```

```json
{"name":"respond","arguments":{"sessionId":"session-example","interactionId":"interaction-example","handoffToDesktop":true}}
```

### Response envelope and key rules

Check `isError` first. `content[0].text` holds error text on failure or a JSON string on success. When a `dispatch` workspace match is rejected with candidates, `content[0].text` is a single JSON string `{"error":"…","workspaces":[...]}` (candidates ordered `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor`, each carrying `workspaceId`, `workspaceTitle`, `workspacePath`, `workspaceAdditionalDirectories` (always present on DSH 0.4, omitted on DSH 0.3), `match`, `matchedDirectory` (always present), and `sessionCount`); with no candidates or an invalid path it is the plain error text. Verify delivery before retrying interrupted submissions. On `input-required` check ownership and authorization in `pendingDetails`; answer `continued` items by `callId`, and for `desktop` items inspect and respond in the DSH interface for this instance. Continue with `wait` after resolution.

**60-second auto-handoff**: `autoHandoff` controls whether an unclaimed interaction in `whaleport` mode hands off to the interface after 60 seconds: new sessions default to `true`, and `resume` / `configure` keep the old value when omitted. Only a `wait` that returns the interaction stops the timer; `status`, `result`, `sessions`, and `progress` stay read-only. See the sequence diagrams in the [HTTP API guide](HTTP-API.en.md#permissions-titles-and-routing).

**Error passthrough**: `status`, `wait`, and `result` pass DSH error text and fields through unchanged: a terminal failure of the ended root turn arrives in `error` (`message`, `code`, HTTP `status`, `providerRetryAfterMs`, `requestId`, `offloadImages`); while the host is still retrying or a subagent failed but the root keeps running, the snapshot keeps the real `running` and adds `runtimeErrors` (source `sessionId`, `isSubagent`, `retrying`, and more), and `wait` returns a not-yet-reported error at once. Never conclude quota exhaustion from 429 alone; judge from the text. Once confirmed, tell the user the affected session, model, and state and ask what to do next, keeping the session; until the user decides, do not retry, switch model, provider, or account, lower reasoning effort, dispatch again, or take over the work. While the host is still retrying, never `resume`; to pause, only `stop`; only when the user explicitly asks to continue with another model, `stop` first, confirm the session is reusable, then `resume`. See the [HTTP API guide](HTTP-API.en.md#resolve-pending-interactions) for `pendingDetails` / `questions` schemas and [Receipts and states](HTTP-API.en.md#receipts-and-states) for receipt, snapshot, and `progress` schemas.
