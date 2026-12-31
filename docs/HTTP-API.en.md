# WhalePort HTTP API

[Home](../README.en.md) · [CLI](CLI.en.md) · **HTTP API** · [MCP](MCP.en.md) · [Development](DEVELOPMENT.en.md) · [简体中文](HTTP-API.md)

Call the local HTTP API from your scripts or programs to delegate tasks to DSH, check progress, handle approvals, collect results, and manage sessions.

## Quick setup

1. Open DSH **Plugins → WhalePort → Settings** and make sure **Service** shows **Running**.
2. Switch to **HTTP API** under **Connection methods**.
3. Expand **Example request** and click **Copy example** to get the `curl` command for this instance.

The HTTP API works on its own without the CLI or MCP. If you want AI assistants to follow the dispatch, permission, approval, and long-task rules, install the [HTTP API Skill](../skills/whaleport-http/SKILL.md) as well.

### Verify the connection

Click **Copy token**, replace `<TOKEN>` in the example with this instance's access token locally, then run it in your terminal. Returning your registered DSH workspace list confirms the connection.

Never paste the real token into AI chats or public logs.

## Choose an instance

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start).

The paths and examples below target Desktop. For Web, replace the filename in both examples with `connection.web.json`. Always pair the port and token from the same file. The read-only fields `profile` and `pid` identify the instance and process. Unlike the CLI and MCP stdio (which select instances with `--profile`), the HTTP API connects directly to the URL from the chosen connection file and never switches between instances.

## Requests and authentication

**Request rules**:
- Append `/operation` to the base URL (e.g. `http://127.0.0.1:17431/v1`) and send a `POST` request (no query strings or trailing slashes).
- Include `Content-Type: application/json` and `Authorization: Bearer <TOKEN>` headers.
- Send a JSON object up to 1 MiB. Only local, non-browser requests are accepted.

**Reading the live connection file**: Hard-coded ports and tokens break when you change the port or regenerate the token. Local scripts under the same user account can read the live connection file instead:
- macOS: `~/.dsh/whaleport/connection.json`
- Windows: `%USERPROFILE%\.dsh\whaleport\connection.json`

The file contains `port`, `token`, `enabled`, and `active`. Since the token grants access to all operations, keep it out of logs and messages.

### curl + jq example

```sh
conf="$HOME/.dsh/whaleport/connection.json"
port=$(jq -er 'select(.enabled and .active) | .port' "$conf") || exit 1
jq -r '"Authorization: Bearer " + .token' "$conf" |
  curl --noproxy '*' -sS --fail-with-body -H @- -H 'Content-Type: application/json' \
    -d '{}' "http://127.0.0.1:$port/v1/workspaces"
```

### Python 3 example

```python
import http.client
import json
from pathlib import Path

def call(operation, **args):
    config = json.loads((Path.home() / ".dsh/whaleport/connection.json").read_text())
    if not (config["enabled"] and config["active"]):
        raise RuntimeError("Start WhalePort in DSH")
    conn = http.client.HTTPConnection("127.0.0.1", config["port"],
                                      timeout=args.get("timeoutMs", 30000) / 1000 + 10)
    try:
        conn.request("POST", "/v1/" + operation, json.dumps(args), {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + config["token"],
        })
        response = conn.getresponse()
        data = json.load(response)
        if response.status != 200:
            raise RuntimeError(response.status, data["error"])
        return data
    finally:
        conn.close()

print(call("models"))
```

## Fifteen operations

Brackets mark optional fields. Strings must be nonblank. `timeoutMs` and `limit` are integers, `autoHandoff` is a boolean, and `respond` also accepts the booleans and arrays below. Extra fields are rejected. MCP tools share this contract.

| Operation | Request fields | Response |
| --- | --- | --- |
| `workspaces` | `{}` | Array of workspaces, each with `workspaceId`, `workspaceTitle`, `workspacePath`, plus `workspaceAdditionalDirectories` and `sessionCount` on DSH 0.4 |
| `models` | `[provider]` | Array grouped by `provider`; each group has `models` or `error`, and each model has `model`, `efforts`, and optional `defaultEffort` |
| `permissions` | `[sessionId]` | Preset catalog, optional session permissions, and `preferencesVersion` / `preferencesError` |
| `preferences` | `{}` | Read shared dispatch preferences: `{ content, version, editable, profile }` |
| `setPreferences` | `content, expectedVersion` | Update or clear shared dispatch preferences with cross-process lock and version check |
| `sessions` | `[cwd \| workspaceId], [query], [limit]` | Light summaries of top-level sessions by recent activity, without activating cold ones |
| `dispatch` | `cwd` or `workspaceId` (exactly one), `model, prompt, [effort], [permission], [title], [client], [interactionMode], [autoHandoff]` | Create a new top-level session and return a receipt (including the matched `workspaceId`); a rejected workspace match creates no session and returns ranked candidates |
| `resume` | `sessionId, prompt, [model], [effort], [permission], [title], [client], [interactionMode], [autoHandoff], [mode]` | Append a message to an idle top-level session, or steer a running session with `mode: steer` |
| `configure` | `sessionId`, at least one of `permission` / `interactionMode` / `autoHandoff` / `model` / `effort` | Applied values (including the recorded `selection`) and the latest snapshot |
| `stop` | `sessionId, [agentId]` | Cancel receipt (`accepted` / `alreadyIdle` / optional `stoppedChildren`) and the latest snapshot |
| `status` | `sessionId` | Latest session snapshot |
| `progress` | `sessionId, [limit], [agentId], [sinceCursor]` | Latest step summaries, cursor, and (root only) active subagent summaries, read-only; `limit` is `1`–`50`, default `10` |
| `wait` | `sessionId, [timeoutMs]` | Snapshot after waiting, a runtime error that needs attention, or a timeout object; budget `1`–`1,800,000` ms, default `30,000` |
| `result` | `sessionId` | Same as `status`, including `reply` when available |
| `respond` | `sessionId`, `interactionId` / `callId`, one action | Settlement or handoff receipt |

**Parameter rules**:
- **`cwd` and `workspaceId`**: `dispatch` takes exactly one; passing both or neither returns HTTP 400 `Specify exactly one of cwd and workspaceId.`. For `cwd` dispatch, the path must be absolute and exist, and resolves to its physical path: when exactly one workspace uses that path as its main directory (`main-exact`), dispatch proceeds directly, even if a parent workspace exists. Otherwise dispatch is rejected without creating a session, and candidate workspaces are recalled in full by four-tier priority: `main-exact` → `additional-exact` (exact additional directory) → `main-ancestor` (main-directory ancestor) → `additional-ancestor` (additional-directory ancestor); ancestors sort nearest first, peers keep registry order, and each workspace keeps only its highest-ranked hit. The error response carries `workspaces` candidates—pick the right one and retry with `workspaceId`; when nothing covers the path (0 workspaces) or the path is not an absolute existing directory, the error carries no candidates. For `workspaceId` dispatch, use an exact ID returned by `workspaces`; an unknown ID returns `Unknown DSH workspaceId.`.
- **`model` and `effort`**: `model` must use the full `provider/model` route from `models`. On `dispatch` and `resume`, supplying `effort` requires `model`. Omitting `effort` on `dispatch` validates against the model's default; omitting both on `resume` validates and keeps the session's current selection. On `configure`, `effort` alone keeps the session's current model (HTTP 400 when none is recorded) and `model` alone falls back to that model's default effort.
- **Pre-flight checks**: WhalePort verifies the host catalog, resolved configuration, and session selection before dispatching, failing fast if anything cannot be confirmed (though upstream provider routing issues cannot be checked locally).
- **`autoHandoff`**: Boolean. Controls whether an unclaimed interaction in `whaleport` mode hands off to the DSH interface for this instance after 60 seconds. New sessions default to `true`; `resume` and `configure` keep the old value when omitted and override it when passed. `desktop` mode needs no timer.
- **`limit`**: For `sessions`, `limit` is `1`–`100` (default `20`), `cwd` and `workspaceId` are mutually exclusive (`cwd` must be the absolute session workspace and `workspaceId` an exact ID from `workspaces`), and `query` matches titles case-insensitively. For `progress`, `limit` is `1`–`50` (default `10`) and `sinceCursor` is a non-negative integer.

### Per-operation request field tables

All request bodies reject extra fields (`additionalProperties: false`); string fields must contain non-whitespace text.

#### Discovery: `workspaces` / `models` / `permissions` / `sessions`

- **`workspaces`**: Send `{}`; no request fields.
- **`models`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `provider` | No | Non-empty string | All providers | Provider ID to filter the model catalog. |

- **`preferences`**: Send `{}`; no request fields. Returns `{ content, version, editable, profile }`. Unreadable or oversized files return an error without affecting other operations.
- **`setPreferences`**: Requires enabling the per-instance external-edit toggle in WhalePort settings (default `false`). Preferences are free-form text interpreted by calling agents rather than enforced server-side or injected into downstream prompts.

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `content` | Yes | String (empty allowed) | None | Full Markdown text (max 16 KiB UTF-8); empty or whitespace clears and deletes the file. |
| `expectedVersion` | Yes | 16-char lowercase hex or `null` | None | Current logical version; `null` when missing, empty, or whitespace-only. |

- **`permissions`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | No | Non-empty string | — | Top-level session ID; omit for catalog only, pass to also include `current`. A preset with `requiresConfirmation: true` needs the user's risk confirmation before you select it. |

- **`sessions`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `cwd` | No | Non-empty string | Unfiltered | Must equal the absolute session workspace path; exclusive with `workspaceId`. |
| `workspaceId` | No | Non-empty string | Unfiltered | Exact workspace ID from `workspaces`; exclusive with `cwd`. Unknown IDs return `Unknown DSH workspaceId.`. |
| `query` | No | Non-empty string | Unfiltered | Case-insensitive substring match against titles. |
| `limit` | No | Integer `1`–`100` | `20` | Maximum number of sessions to return. |

#### Dispatch and follow-up: `dispatch` / `resume`

- **`dispatch`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `cwd` | One of two | Non-empty string | — | Absolute, existing path; resolved to its physical path and matched by `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` priority (exactly one `main-exact` dispatches directly; otherwise rejected with `workspaces` candidates); exclusive with `workspaceId`. Match the caller’s current workspace rather than falling back to a shared parent workspace. |
| `workspaceId` | One of two | Non-empty string | — | Exact workspace ID from `workspaces`, exclusive with `cwd`; an unknown ID returns `Unknown DSH workspaceId.`. |
| `model` | Yes | Non-empty string | — | Exact `provider/model` route from `models`. |
| `prompt` | Yes | Non-empty string | — | Full task text including line breaks and constraints. |
| `effort` | No | Non-empty string | Model default | Effort ID supported by `model`. |
| `permission` | No | Non-empty string | Host default | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. |
| `title` | No | Non-empty string | Auto summary | Pins title and disables automatic summaries; up to 80 UTF-8 bytes including prefix. |
| `client` | Conditional | Non-empty string | — | Required when the Client prefix is enabled (up to 16 UTF-8 bytes after stripping brackets). |
| `interactionMode` | No | `"whaleport"` \| `"desktop"` | `"whaleport"` | Routes future new interactions; `desktop` means the DSH interface for this instance. |
| `autoHandoff` | No | Boolean | `true` | Hands an unclaimed `whaleport` interaction to the DSH interface for this instance after 60 seconds. |

- **`resume`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Idle, unarchived top-level session ID. |
| `prompt` | Yes | Non-empty string | — | Follow-up instruction text. |
| `model` | No | Non-empty string | Keep current | Exact `provider/model` route. |
| `effort` | No | Non-empty string | Model default / current | Requires `model` when provided. |
| `permission` | No | Non-empty string | Unchanged | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. |
| `title` | No | Non-empty string | Unchanged | Up to 80 UTF-8 bytes including prefix. |
| `client` | Conditional | Non-empty string | — | Required when the Client prefix is enabled and `title` is supplied. |
| `interactionMode` | No | `"whaleport"` \| `"desktop"` | Keep in-memory route | Lost after plugin reload. |
| `autoHandoff` | No | Boolean | Keep old value | Explicit value overrides the previous setting. |
| `mode` | No | `"queue"` \| `"steer"` | `"queue"` | `steer` allows injecting a correction into a `running` session (including while sibling subagents run). `input-required` and root-session retrying states are still rejected (subagent retries do not block steering). |

#### Runtime control: `configure` / `stop`

- **`configure`** (pass at least one field besides `sessionId`):

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Target top-level session ID. |
| `permission` | At least one | Non-empty string | Unchanged | Value from `permissions` (`options[].value`); never `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. |
| `interactionMode` | At least one | `"whaleport"` \| `"desktop"` | Unchanged | Switching to `desktop` hands every WhalePort-held pending item of that session over once. |
| `autoHandoff` | At least one | Boolean | Keep old value | Memory only; resets on plugin reload. |
| `model` | At least one | Non-empty string | Unchanged | Exact `provider/model`; `model` alone falls back to that model's default effort. |
| `effort` | At least one | Non-empty string | Unchanged; model default when changing model | Supported by target or current model; `effort` alone keeps the current model. |

- **`stop`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Target top-level session ID; subagent and side sessions are rejected. |
| `agentId` | No | Non-empty string | Omitted (whole tree) | Interrupts only that subagent in this session tree without stopping the root turn or sibling subagents; HTTP 400 if outside the tree or unreadable. For `external` subagents this is best-effort based on tree-level `occupiedSlots > 0`. |

#### Monitoring and results: `status` / `progress` / `wait` / `result`

- **`status`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Top-level session ID. Read-only; never claims interactions or cancels the 60-second timer. |

- **`progress`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Target top-level session ID. |
| `limit` | No | Integer `1`–`50` | `10` | Maximum number of recent steps to return. |
| `agentId` | No | Non-empty string | Root session | Subagent ID from `activeSubagents` (excludes `external`). |
| `sinceCursor` | No | Non-negative integer | Unfiltered | Returns only steps after that cursor within the recent window. |

- **`wait`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Only a `wait` returning `input-required` with that `interactionId` counts as a claim. |
| `timeoutMs` | No | Integer `1`–`1800000` | `30000` | Single-request wait budget, capped at 30 minutes. |

- **`result`**:

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Top-level session ID. Read-only; same as `status`, including `reply` when available. |

#### Pending interactions: `respond`

Supply exactly one of `interactionId` or `callId`, and exactly one action group (`decision`, `approve`, `selected`/`custom`, `answers`, `cancel`, `handoffToDesktop`).

| Field | Required | Type / range | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `sessionId` | Yes | Non-empty string | — | Top-level `rootSessionId`. |
| `interactionId` | One of two | Non-empty string | — | Interaction ID for `source: "whaleport"`. |
| `callId` | One of two | Non-empty string | — | Only for `source: "continued"`; cannot combine with `decision`, `cancel`, or `handoffToDesktop`. |
| `decision` | One action | `"allow-once"` \| `"reject"` \| `"cancel"` | — | One-time tool approval decision; never approve actions exceeding the caller session's own permission—escalate to the user instead. |
| `approve` | One action | Boolean | — | Approve or decline one plan or permission question; never approve a permission upgrade exceeding the caller session's own permission—escalate to the user instead. |
| `feedback` | No | Non-empty string | — | Only for feedback when declining a plan; requires `approve: false`. Permission questions do not accept feedback text. |
| `selected` | One action | Unique non-empty string array (≥1) | — | Selected exact labels for one question; may combine with `custom`. |
| `custom` | One action | Non-empty string | — | Free text for one question; may combine with `selected`. |
| `answers` | One action | Object array (≥1) | — | Items `{id, selected?, custom?}` with unique `id` and at least one of `selected` or `custom`. |
| `cancel` | One action | `true` | — | Cancel a blocking question. |
| `handoffToDesktop` | One action | `true` | — | Transfer this item once to the DSH interface for this instance. |

## Permissions, titles and routing

- `permissions` returns `available`, `defaultPreset` and `options` (entries with `requiresConfirmation: true` need the user's risk confirmation). Supply a top-level `sessionId` for `current.sessionId` and `current.preset`. Known non-custom presets also expose `sandbox` and `approval`. An unavailable service returns `{"available":false,"defaultPreset":null,"options":[]}`.
- Choose `permission` from `options[].value`. You cannot set `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. Omission leaves host permissions unchanged. Explicitly set `read-only` for reviews. Inspect the session after a preset, rename or delivery failure before retrying. Applied permissions or titles may persist.
- `title` pins the title and disables automatic summaries. Explicit titles return `title` and `titleTruncated` (the host result differs from the prefixed request). Allow 80 UTF-8 bytes including the prefix. On new sessions without a title, WhalePort tries to prefix the generated title if enabled. A manual rename cancels this step.
- Select multiple prefix tags in the fixed order WPort → Client → Method. In local settings, `titlePrefixEnabled` defaults to true and `titlePrefixParts` defaults to `["whaleport"]`. The array must be nonempty. WhalePort removes duplicates and orders tags by `whaleport`, `client`, then `tool`. Legacy `titlePrefixMode` counts as one selection.
- When the Client prefix is enabled, `dispatch` and `resume` with an explicit `title` require a short `client` name. You can omit it on `resume` without a title. WhalePort strips square brackets and keeps up to 16 UTF-8 bytes. If a required name is missing or empty after cleaning, the API returns HTTP 400 before creating a session or sending a message. With all three selected, an example is `[WPort][Codex][HTTP]`. On `/v1`, `X-WhalePort-Source` recognizes `cli` and `mcp` and otherwise uses HTTP. Tags are for attribution only.
- `interactionMode` accepts `whaleport` (dispatch default, intercepting new approvals and questions for the root and its children) or `desktop`. Omit on resume to retain the in-memory route. Recheck after plugin reload. Receipts and snapshots include `permission`, `interactionMode`, and `autoHandoff` when available; dispatch and resume receipts also carry `profile`, the instance that actually took the request.
- **60-second auto-handoff**: In `whaleport` mode each new interaction has its own timer. If no external `wait` claims it within 60 seconds, it hands off to the DSH interface for this instance (only the display location changes; it never approves, escalates, or answers). Only a `wait` that returns `input-required` carrying that `interactionId` counts as a claim and stops the timer (disconnecting after a claim does not restart the timer); `status`, `result`, `sessions`, `progress`, and internal checks stay read-only and neither claim nor cancel it. If `status` reveals an approval you must keep while asking the user, call `wait` once to claim it before asking. The switch resets with a plugin reload.

<details>
<summary>Expand to view: normal tracking (claimed via wait, no 60-second auto-handoff)</summary>

```mermaid
sequenceDiagram
    participant U as User
    participant C as Caller
    participant W as WhalePort
    participant D as DSH

    C->>W: Keep calling wait
    D->>W: Raise approval request
    W-->>C: input-required
    Note over W: Mark interaction as claimed and stop timer
    C->>U: Ask for approval
    Note over U,C: No auto-handoff. Answer while the host request remains valid
    U-->>C: Approve
    C->>W: respond
    W->>D: Allow this action
    C->>W: Continue wait
```

</details>

<details>
<summary>Expand to view: caller disconnects before claiming (auto-handoff enabled, moves to UI after 60s)</summary>

```mermaid
sequenceDiagram
    participant C as Caller
    participant W as WhalePort
    participant D as DSH
    participant U as User

    C->>W: dispatch
    W->>D: Start execution
    Note over C: Disconnects or exits before claiming
    Note over D: Task keeps running
    D->>W: Raise approval request
    Note over W: 60 seconds pass with no wait claim
    W->>D: Auto-handoff to this instance UI
    D->>U: Show approval request
    U-->>D: User handles request
    Note over D: Continue execution
```

</details>

## Runtime control and session discovery

- `configure` takes `sessionId` plus at least one of `permission`, `interactionMode`, `autoHandoff`, `model`, `effort` (none of them returns HTTP 400). Order: validate the session, preset, and model route (`model` must be in the catalog and `effort` supported by the target or current model; any failure short-circuits without touching the permission, interaction mode, auto-handoff, or pending items) → apply and verify the permission (a failure stops at once) → record the model choice (`agent.model.select`, written to the root session's `model/selection`, never the global default) → update `interactionMode` and `autoHandoff` → if switching to `desktop`, hand every WhalePort-held pending item of that session over once, regardless of `autoHandoff`. It returns `sessionId`, the applied `permission` / `interactionMode` / `autoHandoff`, the recorded `selection` (present whenever the session has a current model; it is the recorded choice, applied to the next step while running or waiting for input and to the next `resume` when idle, without interrupting the running request or a same-step retry — to switch models during a retry, still `stop` then `resume`), `handedOffCount`, and the latest snapshot. Switching back to `whaleport` only takes over new interactions; a request already shown in the interface stays there. Changing the permission never approves an already pending request, so re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session, applies to the target root session only, never changes the global default, and is not guaranteed to propagate to existing subagents; `interactionMode` and `autoHandoff` live only in WhalePort memory.
- `stop` takes `sessionId` and optional `agentId`; by default it cancels the active root turn (keeping queued messages) and sends a user interrupt to active descendant subagents (nested included). Pass `agentId` to interrupt only that subagent without touching the root turn or sibling subagents. It does not stop workflows or subagents still starting. It returns `accepted: true` when the root cancel or at least one subagent interrupt was admitted (with optional `stoppedChildren` listing interrupted subagent IDs), or `accepted: false` with `alreadyIdle: true` when both the root turn and active subagents were idle or unloaded. Because cancellation and interrupts converge asynchronously, both include the latest aggregated snapshot and never return `stopped: true`, so check `status`, `activeChildren`, and `occupiedSlots`. A missing session returns HTTP 400; subagent and side sessions are rejected. Because queued messages are kept, a new turn may already have started after a cancel, so never resend `stop` blindly after a lost response.
- `sessions` takes optional `cwd`, `workspaceId` (mutually exclusive with `cwd`), `query`, and `limit` and returns `{"sessions":[...]}` sorted by recent activity. It lists only top-level, unarchived sessions and never mounts agents or reads full events. Each item has `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, plus `interactionMode` / `autoHandoff` while held in memory and `permission` when the session is mounted. Use it to locate an original session after a lost receipt, context compaction, or when several tasks run; read details and errors with `status`.
- `progress` takes `sessionId` plus optional `limit` (`1`–`50`, default `10`), `agentId`, and `sinceCursor` (a non-negative integer), and returns the latest persisted step summaries read-only: it never claims interactions, cancels the 60-second handoff timer, or activates cold sessions. `agentId` is a subagent ID of that root's tree (take it from `activeSubagents`) and drills into that one subagent; IDs outside the tree, `external` agents without a local log, and subagents with an unreadable catalog return HTTP 400. `sinceCursor` returns only the steps after that cursor, within the recent window only. It returns `sessionId`, `agentId`, `cursor`, `lastActivityAt` (omitted when the window is empty), `steps`, and `truncated`; only a root query adds `activeSubagents` (omitted when none), each with `agentId`, optional `name` and `label`, `mode`, and `state` (`running` or `waiting-input`). Finished subagents are not listed, and running `external` agents never appear because they have no local Session (watch `occupiedSlots` in `status` for them). Step types: `turn-start` (`turn`), `assistant` (`text`), `tool-call` (`tool`, `summary`), `tool-result` (`tool`, or `callId` when its call lies outside the window; `isError`, `summary`), `job` (`kind`, `status`, `summary`), `retry` (`retry`, optional `errorCode` and `summary`), and `turn-end` (`reason`, optional `summary`). Each text is clipped to 300 characters and `steps` to 16 KB by dropping the oldest steps; `truncated: true` reports clipping, a cut beyond `limit`, or a window that could not reach back to `sinceCursor` (gap-free event consumption is not promised).

```json
{"sessionId":"session-example","interactionMode":"desktop","autoHandoff":false}
```

```json
{"sessionId":"session-example","effort":"high"}
```

```json
{"sessionId":"session-example","agentId":"session-example","cursor":354,"lastActivityAt":1798017741038,"steps":[{"seq":354,"time":1798017741038,"type":"assistant","text":"Core entry point located; checking callers next."}],"truncated":false,"activeSubagents":[{"agentId":"session-child","name":"reviewer","label":"Check boundaries","mode":"continuable","state":"running"}]}
```

```json
{"sessionId":"session-example","accepted":true,"status":"running","activeChildren":[]}
```

```json
{"sessions":[{"sessionId":"session-example","title":"[WPort][Codex][HTTP] Test review","cwd":"/absolute/project","running":true,"updatedAt":1797912000000,"interactionMode":"whaleport","autoHandoff":true,"permission":"read-only"}]}
```

## Resolve pending interactions

`pending` lists only blocking interactions (string `"approval"`, `"question"`, or `"other"` for root, `{agentId, event}` for subagents). `pendingDetails` also includes non-blocking `continued` questions: these do not trigger `input-required`, a running task stays `running`, and a completed turn returns `completed` with its `reply`. You can resume an idle session and optionally answer a still-active question with `respond` after reading the result.

Use `rootSessionId` as the `sessionId` for `respond`. Identify children by `isSubagent`, `agentId` and the item's `sessionId`. Supply exactly one locator and one action.

| `source` | Action |
| --- | --- |
| `whaleport` | Use `interactionId` for `approval`, `question` or `plan-review`. `handoffToDesktop: true` irreversibly transfers just this item. |
| `continued` | Answer a live background question by unique `callId`. Tool decisions, cancellation and handoff are unavailable. |
| `desktop` | `answerableRemotely: false`. Inspect and respond in the DSH interface for this instance. |

For tool approvals verify `toolName` and `toolArgumentsPreview`. The asynchronous preview may be absent or truncated. Never approve based on `reason` alone, and never approve actions exceeding the caller session's own permission (escalate to the user instead). The `decision` values `allow-once`, `reject` and `cancel` map to `settled` values `allowed-once`, `rejected` and `cancelled` respectively.

For one question send `selected` (an array of unique exact labels) and/or `custom` (text). Multiple labels require `multiSelect`. An `answers` array must cover each `id` in `questions` exactly once. A single plan or permission question accepts boolean `approve` (never approve a permission upgrade exceeding the caller session's own permission). Declined plans can include `feedback`. Permission questions require one exact option without custom text. Use `cancel: true` for a blocking question.

### `pendingDetails[]` and `questions[]` schemas

| Field | Description |
| --- | --- |
| `source` | `"whaleport"` \| `"desktop"` \| `"continued"`. |
| `kind` | `"approval"` \| `"question"` \| `"plan-review"`, or `"other"` for some `desktop` UI events. |
| `sessionId` | Session ID that raised the interaction. |
| `rootSessionId` | Top-level session ID accepted by `respond`. |
| `agentId` | Agent ID of the requester. |
| `isSubagent` | Whether the interaction came from a subagent. |
| `interactionId` | WhalePort interaction ID; `null` for `desktop` and `continued` sources. |
| `callId` | Host call ID used to locate `continued` background questions. |
| `createdAt` | Optional creation timestamp (ms) for WhalePort-held items. |
| `answerableRemotely` | Boolean indicating whether `respond` can answer this item. |
| `toolName` | Optional tool name for approvals. |
| `toolArgumentsPreview` | Optional async tool argument preview (truncated if long, may be absent). |
| `reason` / `displayReason` | Optional approval reasons supplied by the host. |
| `questions` | Optional array of question items (see table below). |
| `timed` | Optional flag for timed questions. |
| `note` | Optional note, such as why an item must be handled in DSH. |

`questions[]` fields:

| Field | Description |
| --- | --- |
| `id` | Unique question ID matched by `answers[].id`. |
| `header` / `question` / `detail` | Heading, prompt text, and optional detail. |
| `options` | Available options; `selected` entries must match each option's exact `label`. |
| `multiSelect` | Boolean; multiple selections are allowed only when `true`. |
| `intent` | Optional; `intent.kind` distinguishes regular questions, `"plan-review"`, and `"approval"`. Only a single `plan-review` or `approval` accepts `approve`; `feedback` applies only when declining a plan, never to permission questions. |

**Sample `pendingDetails` items**

WhalePort-held tool approval:

```json
{"source":"whaleport","kind":"approval","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":"interaction-example","callId":"call-1","createdAt":1798017741000,"answerableRemotely":true,"toolName":"bash","toolArgumentsPreview":"{\"command\":\"npm test\"}","reason":"Run tests"}
```

Approval handed off to this DSH instance UI:

```json
{"source":"desktop","kind":"approval","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":null,"answerableRemotely":false,"note":"Inspect and respond in the DSH interface for this instance."}
```

Live `continued` background question:

```json
{"source":"continued","kind":"question","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":null,"callId":"call-2","timed":true,"answerableRemotely":true,"questions":[{"id":"scope","header":"Scope","question":"Which directory should be checked?","options":[{"label":"src"}],"multiSelect":false}]}
```

```json
{"sessionId":"session-example","interactionId":"interaction-example","answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"UTF-8"}]}
```

Receipts contain `sessionId`, the locator, `source`, `kind`, `status` and `settled`. Normal responses return `responded` with `answered` for answers or `cancelled` for cancellation. Transfers return `handed-off`, `settled: "handed-off-to-desktop"` and `handedOffToDesktop: true`. If a concurrent response leaves an item missing or settled, refresh `status` before taking further action. Never replay a stale request.

## Receipts and states

Below is a sample receipt with shortened IDs (`accepted` means the host received the task; `profile` is the instance that actually took the request):

```json
{
  "sessionId": "session-example",
  "requestId": "request-example",
  "status": "accepted",
  "selection": {"provider": "demo", "model": "review", "reasoningEffort": "max"},
  "permission": "read-only",
  "interactionMode": "whaleport",
  "autoHandoff": true,
  "workspaceId": "workspace-example",
  "profile": "desktop"
}
```

- Use `sessionId` for follow-ups and status checks; historical lookup by `requestId` is not supported. To reopen an original session, call `status` with the saved `profile` and `sessionId`; fall back to `sessions` only when the receipt is lost or several tasks run.
- Avoid sending new prompts or changing models in the same session while a task is running or waiting; correct a running session with `configure` / `stop`.
- A snapshot includes `sessionId`, `status`, `cursor`, `activeChildren` (IDs), `occupiedSlots` (count), `workflows` (`id`, `owner`, `status`, `startedAt`), and `pending` (blocking interactions), plus optional `lastEventAt`, `reason`, `reply` (`reasoningEffort` in `selection` may also be omitted), `permission`, `interactionMode`, `autoHandoff`, `error`, and `runtimeErrors`.
- **Error passthrough**: When a turn ends with an error, `status` is `failed`, `reason` is `error`, and `error` carries the six host `LlmFailure` fields (`message` text, `code`, HTTP `status`, `providerRetryAfterMs`, `requestId`, `offloadImages`, each optional). While the host is still retrying, or when a subagent failed terminally but the root keeps running, the snapshot keeps the real `running` and adds a `runtimeErrors` array; each entry has the source `sessionId`, `rootSessionId`, `isSubagent`, `retrying`, and `error`, plus `retryId`, `retry`, `maxRetries`, `delayMs`, and `provider` while retrying. `wait` returns a not-yet-reported `runtimeErrors` entry at once instead of continuing to wait; the same error is reported once, `status` / `result` keep showing it, a substantive change is reported again, and any `turn/end` clears retry records.

```json
{"sessionId":"session-example","status":"failed","reason":"error","error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000}}
```

```json
{"sessionId":"session-example","status":"failed","reason":"error","error":{"message":"You have exceeded your current usage quota. Your quota will reset at 20:00.","code":"QUOTA","status":429}}
```

```json
{"sessionId":"session-example","status":"running","runtimeErrors":[{"sessionId":"session-example","rootSessionId":"session-example","isSubagent":false,"retrying":true,"retryId":"retry-7","retry":2,"maxRetries":5,"delayMs":4000,"error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000}}]}
```

The two 429 examples are a temporary rate limit (`providerRetryAfterMs` present, text asks for a short retry) and quota exhaustion (text says the quota is used up). Even if provider wording leaves `code` as `RATE_LIMIT` or `UNKNOWN`, trust the text and never conclude quota exhaustion from 429 alone. Once quota exhaustion is confirmed, tell the user the affected session, model, and state at once and ask what to do next, keeping the session. Until the user decides, do not retry, switch model, provider, or account, lower reasoning effort, dispatch again, or take over the work. While the host is still retrying, never `resume`; to pause, only `stop`; only when the user explicitly asks to continue with another model, `stop` first, confirm the session is reusable, then `resume`.

| `status` | Meaning and next step |
| --- | --- |
| `running` | The main turn, queue, descendants, or workflows are active, or the cursor moved during the read. Call `wait`. |
| `running` with `runtimeErrors` | The host is still retrying or a subagent failed. Judge the cause from the error text before waiting again; never `resume` while the host is retrying. |
| `input-required` | Inspect `pendingDetails`, resolve by source and continue with `wait`. Only an interaction returned by `wait` counts as claimed and stops the 60-second timer. |
| `completed` | Task finished. Read the final text in `reply` and verify the outcome. |
| `failed` | Check `reason`, `error` when present, and DSH session history, including failed or killed workflows. |
| `unknown` | Final text or workflow outcome could not be confirmed; inspect that DSH instance first. |
| `timeout` | Returns `sessionId` and `status`, optionally `permission`, `interactionMode`, and `autoHandoff`. Work continues. Call `wait` again with the same ID. |

**`wait` behavior**:
- Polls roughly once per second and returns immediately if input is needed. Set your HTTP client timeout higher than `timeoutMs`.
- Once the main turn becomes idle, `wait` observes for about 4 seconds to confirm status and cursor stability (already settled history can return sooner).
- Live checks include descendant workflows reported by the host, whereas historical event fallback covers the current top-level turn only. Check a released subagent's own history in that DSH instance if you need to inspect its workflow.

### Core response field tables

#### Dispatch / resume receipt

| Field | Description |
| --- | --- |
| `sessionId` | Created or target top-level session ID. |
| `requestId` | UUID for this submission (lookup by `requestId` is not supported). |
| `status` | Always `"accepted"` (host received the instruction). |
| `selection` | `{provider, model, reasoningEffort?}` verified and recorded on the session. |
| `permission` | Optional active permission preset on the session. |
| `interactionMode` | Optional interaction route (`"whaleport"` or `"desktop"`). |
| `autoHandoff` | Optional 60-second auto-handoff switch. |
| `title` / `titleTruncated` | Optional, present for explicit `title`; `titleTruncated` is `true` if the host value differs from the prefixed request. |
| `workspaceId` | Optional, returned on successful `dispatch` only: the workspace ID used for this dispatch. |
| `mode` | Optional; `"steer"` only when `resume` was called with `mode: "steer"`. |
| `profile` | Optional instance name that took the request (e.g. `"desktop"` or `"web"`). |

#### Session snapshot (`status` / `result` / `wait` / `stop` / `configure`)

| Field | Description |
| --- | --- |
| `sessionId` | Top-level session ID. |
| `status` | `"running"` \| `"input-required"` \| `"completed"` \| `"failed"` \| `"unknown"` \| `"timeout"`. |
| `cursor` | Host event cursor. |
| `activeChildren` | Active subagent IDs. |
| `occupiedSlots` | Occupied subagent slots (including starting/stopping and `external` agents). |
| `workflows` | Workflow array with `id`, `owner`, `status`, and `startedAt`. |
| `pending` | Blocking pending interaction entries. |
| `pendingDetails` | Detailed pending items (includes non-blocking `continued` background questions). |
| `lastEventAt` | Optional timestamp of the last event. |
| `reason` | Optional terminal reason (e.g. `"error"`, `"workflow"`). |
| `reply` | Optional final assistant text returned by `result`, `status`, or `wait` when `status` is `completed`. |
| `permission` / `interactionMode` / `autoHandoff` | Optional when available. |
| `error` | Optional host `LlmFailure` object on terminal root failure. |
| `runtimeErrors` | Optional array of active retries or subagent failures. |

#### Error objects: `error` and `runtimeErrors[]`

| Object | Fields | Description |
| --- | --- | --- |
| `error` | `message`, `code`, `status`, `providerRetryAfterMs`, `requestId`, `offloadImages` | All optional; allow-listed passthrough of host `LlmFailure` (`status` is HTTP status). |
| `runtimeErrors[]` | `sessionId`, `rootSessionId`, `isSubagent`, `retrying`, `error` | Source session, owning root, subagent flag, retry state, and `error`. |
| `runtimeErrors[]` (while retrying) | `retryId`, `retry`, `maxRetries`, `delayMs`, `provider` | Present while retrying or when supplied by the host. |

#### Operation-specific receipt fields (`configure` / `stop` / `respond` / `sessions`)

| Operation | Specific fields |
| --- | --- |
| `configure` | `sessionId`, applied `permission` / `interactionMode` / `autoHandoff`, recorded `selection` (when a current model exists), `handedOffCount` (items handed off when switching to `desktop`), plus all snapshot fields. |
| `stop` | `sessionId`, `accepted` (`true` when the root cancel or a subagent interrupt was admitted, `false` when both were idle or unloaded), optional `alreadyIdle: true`, optional `stoppedChildren` (interrupted subagent IDs), plus all snapshot fields. |
| `respond` | `sessionId`, `interactionId` or `callId`, `source`, `kind`, `status` (`"responded"` or `"handed-off"`), `settled` (`"allowed-once"` / `"rejected"` / `"cancelled"` / `"answered"` / `"handed-off-to-desktop"`), plus `handedOffToDesktop: true` on handoff. |
| `sessions` | `sessions[]` with `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (host root boolean), `updatedAt`, plus optional `interactionMode`, `autoHandoff`, and `permission`. |

#### `progress` response fields and step types

| Field | Description |
| --- | --- |
| `sessionId` / `agentId` | Root session ID and the queried target ID (`agentId` is the child ID when drilling into a subagent). |
| `cursor` | Latest event cursor read. |
| `lastActivityAt` | Optional timestamp of the last event in the window (omitted when empty). |
| `steps` | Clipped step summaries (≤ 300 characters per text, ≤ 16 KB serialized). |
| `truncated` | Boolean indicating clipping, truncation beyond `limit`, or a window that could not reach back to `sinceCursor`. |
| `activeSubagents` | Optional, root queries only when active children exist: `agentId`, optional `name` / `label`, `mode`, `state` (`"running"` \| `"waiting-input"`). |

| `steps[].type` | Extra fields |
| --- | --- |
| `turn-start` | `turn` |
| `assistant` | `text` |
| `tool-call` | `tool`, optional `summary` |
| `tool-result` | `isError`, `tool` (or `callId` when the call lies outside the window), optional `summary` |
| `job` | `kind`, `status`, optional `summary` |
| `retry` | `retry`, optional `errorCode`, optional `summary` |
| `turn-end` | `reason`, optional `summary` |

Common fields on every `steps[]` item:

| Field | Description |
| --- | --- |
| `seq` | Host event sequence number for this step. |
| `time` | Host event timestamp (ms) for this step. |
| `type` | Mapped step type listed above. |

Cursor and window semantics: `cursor` is the latest host event cursor read, while `seq` identifies one visible step; `seq` values need not be contiguous between visible steps, and `cursor` may advance even when `steps` is empty. Track cursors separately for the root session and each subagent. `truncated` indicates clipping, a cut beyond `limit`, or a window that could not reach back to `sinceCursor` (gap-free event consumption is not promised).

## Common status codes and troubleshooting

Even on HTTP `200`, check the returned `status` or provider-level `error` field. Error responses use `{"error":"…"}`.

| Status / Symptom | Cause and resolution |
| --- | --- |
| `400` | Invalid arguments, body over 1 MiB, invalid session state, or host error. When a `dispatch` workspace match is rejected, the response is `{"error":"…","workspaces":[...]}`; candidates are ordered `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor`, and each carries `workspaceId`, `workspaceTitle`, `workspacePath`, `workspaceAdditionalDirectories` (always present on DSH 0.4, omitted on DSH 0.3), `match`, `matchedDirectory` (always present), and `sessionCount`; with no candidates or an invalid path only `{"error":"…"}` is returned. If `dispatch` fails during model selection or delivery after creating a session, DSH may keep an empty session—check the session ID in the error before retrying. |
| `401` | Token is invalid or was regenerated in Settings. Reload the current token. |
| `403` | `Host` header is not the exact `127.0.0.1:<port>`, or an `Origin` header was sent (browser requests are blocked). |
| `404` | Unknown path or operation name (returns `{"error":"Unknown operation."}`). |
| `405` | Request did not use `POST`. |
| Connection failed / dropped | Check the active port and service status in Settings. If the connection file is corrupted, start the service in Settings to rebuild it and update client tokens. If delivery failed without a receipt, inspect that DSH instance before resending. |
