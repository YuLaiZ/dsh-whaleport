# WhalePort MCP tools

Select the instance in the transport configuration. For example, use `whaleport mcp --profile web` for stdio or copy the Web URL and token for HTTP.

Pass only the named fields. Strings must contain non-whitespace text. The examples below are tool arguments. Replace paths, session IDs, and model choices with verified values. Do not send JSON-RPC envelopes as tool arguments.

## Complete parameter reference

Shared rules: JSON object with `additionalProperties: false`; strings must contain non-whitespace text; max request body 1 MiB; MCP single `wait` cap `1`–`1800000` ms.

| Tool | Required | Optional & constraints |
| --- | --- | --- |
| `workspaces` | None | None (`{}`) |
| `models` | None | `provider` (string, filter catalog) |
| `permissions` | None | `sessionId` (top-level string; omit for catalog only) |
| `sessions` | None | `cwd` (abs workspace path; mutex w/ `workspaceId`), `workspaceId` (exact ID from `workspaces`; mutex w/ `cwd`), `query` (case-insensitive title substring), `limit` (int `1`–`100`, default `20`) |
| `dispatch` | `cwd` or `workspaceId` (exactly one), `model`, `prompt` | `cwd` (absolute, existing; exactly one `main-exact` workspace dispatches directly, otherwise rejected without a session and ranked `workspaces` candidates are returned—retry with `workspaceId`), `workspaceId` (exact ID from `workspaces`; `Unknown DSH workspaceId.` if missing), `effort` (supported by `model`), `permission` (never `custom`), `title` (≤80 UTF-8 bytes w/ prefix), `client` (required if Client prefix enabled), `interactionMode` (`"whaleport"`\|`"desktop"`, default `"whaleport"`), `autoHandoff` (bool, default `true`) |
| `resume` | `sessionId`, `prompt` | `model`, `effort` (requires `model`), `permission` (never `custom`), `title` (≤80 UTF-8 bytes), `client` (required if Client prefix enabled & `title` set), `interactionMode` (default keep memory), `autoHandoff` (bool, default keep old), `mode` (`"queue"`\|`"steer"`, default `"queue"`) |
| `configure` | `sessionId` + ≥1 setting | `permission` (never `custom`), `interactionMode` (`"whaleport"`\|`"desktop"`), `autoHandoff` (bool, keep old), `model` (default effort if `effort` omitted), `effort` (alone keeps current model) |
| `stop` | `sessionId` | `agentId` (interrupt only that subagent without stopping the root or siblings; otherwise top-level cancel keeps queued messages and cascades to active subagents) |
| `status` | `sessionId` | None (read-only) |
| `progress` | `sessionId` | `limit` (int `1`–`50`, default `10`), `agentId` (child from `activeSubagents`; rejects `external`), `sinceCursor` (int ≥`0`, bounded window) |
| `result` | `sessionId` | None (read-only; includes `reply` when completed) |
| `wait` | `sessionId` | `timeoutMs` (int `1`–`1800000`, default `30000`) |
| `respond` | `sessionId` + 1 locator (`interactionId` \| `callId`) + 1 action | `decision` (`"allow-once"`\|`"reject"`\|`"cancel"`), `approve` (bool; `feedback` only if `approve: false`), `selected` (unique non-empty string[] ≥1) and/or `custom`, `answers` (`{id, selected?, custom?}[]`, unique `id`), `cancel` (`true`), `handoffToDesktop` (`true`). `callId` forbids `decision`/`cancel`/`handoffToDesktop`. |
| `preferences` | None | None (`{}`) — returns `{ content, version, editable, profile }` (read-only) |
| `setPreferences` | `content`, `expectedVersion` | `content` (string, allow empty `""` to clear, max 16 KiB UTF-8); `expectedVersion` (16-char lowercase hex string or `null`) |

### workspaces

```json
{}
```

### models

```json
{"provider":"zai-coding-cn"}
```

Omit `provider` to query all providers.

### permissions

```json
{"sessionId":"session-123"}
```

Use `{}` for the catalog (`available`, `defaultPreset`, `options`, plus `preferencesVersion` or optional `preferencesError`). A session ID also requests `current`. Stop if the required preset is unavailable; if it exceeds the caller session's own permission, list the restricted actions and ask the user first. An option carrying `requiresConfirmation: true` marks a preset that needs the user's explicit risk confirmation before you select it.

### preferences

```json
{}
```

Returns `{ content, version, editable, profile }`. `version` is a 16-char lowercase hex digest or `null` when missing/empty/whitespace.

### setPreferences

```json
{"content":"Default to zai-coding-cn/glm-5.4 for delegated tasks.","expectedVersion":null}
```

Pass `content: ""` with the current `expectedVersion` to clear. External edits default to disabled (`editable: false`) per instance; check `editable` from `preferences` before calling.

### sessions

```json
{"cwd":"/absolute/workspace/root","query":"review","limit":10}
```

All four fields are optional (`cwd` and `workspaceId` are mutually exclusive). `cwd` must be the absolute registered root of the session, `workspaceId` filters by an exact workspace ID from `workspaces`, `query` matches titles case-insensitively, and `limit` is 1 to 100 (default 20). The result is `{"sessions":[...]}` with `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, and `interactionMode` / `autoHandoff` when held in memory and `permission` when mounted. Subagent, side and archived sessions are excluded. Use it only to locate a session; read details with `status`.

Both `dispatch` and `resume` accept a `permission` from `options[].value` within the caller session's own permission (never `custom`; an option with `requiresConfirmation: true` needs the user's risk confirmation first), a `title` that pins the session and stops automatic summaries, a short `client` label for client prefixes, `interactionMode`, and `autoHandoff`. When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. Receipts can include `permission`, `interactionMode`, `autoHandoff`, `profile` and, for explicit titles, `title` and `titleTruncated`. The title limit is 80 UTF-8 bytes including the prefix.

- `interactionMode` is `whaleport` (dispatch default) or `desktop`. Omission on `resume` keeps the in-memory route, which is lost after a plugin reload.
- `autoHandoff` toggles the 60-second handoff of unclaimed interactions to the DSH interface for this instance. New `whaleport` sessions default to `true`; omission on `resume` and `configure` keeps the old value.

### dispatch

```json
{
  "cwd": "/absolute/workspace/root",
  "model": "zai-coding-cn/glm-5.4",
  "effort": "max",
  "permission": "read-only",
  "title": "Test review",
  "client": "Codex",
  "autoHandoff": false,
  "prompt": "Review only the tests.\nList missing cases."
}
```

Requires `cwd` or `workspaceId` (exactly one), `model` and `prompt`. `effort` is optional. For `cwd`, use an absolute existing directory that resolves to a physical path: exactly one workspace using it as its main directory (`main-exact`) dispatches directly; otherwise dispatch is rejected without creating a session and the error carries ranked `workspaces` candidates (each with `workspaceId`, `workspaceTitle`, `workspacePath`, `workspaceAdditionalDirectories` on DSH 0.4, `match`, `matchedDirectory`, `sessionCount`)—pick the matching one and retry passing that `workspaceId`. Encode a newline once in JSON. When supplying a native string, keep the actual line break. Keep the entire request within 1 MiB.

### resume

```json
{"sessionId":"session-123","permission":"read-only","interactionMode":"whaleport","prompt":"Check the fixes.","client":"Codex","model":"zai-coding-cn/glm-5.4","effort":"max"}
```

Requires `sessionId` and `prompt`. Omit both model options to keep the current selection. Use an explicit override only when requested. Pass `mode: "steer"` to inject a correction into a running session at the next step (for example, while sibling subagents continue); `input-required` and root-session `retrying: true` states are still rejected (subagent retries do not block steering). Both send operations return immediately. Call `wait` separately.

### configure

```json
{"sessionId":"session-123","interactionMode":"whaleport","autoHandoff":false,"model":"zai-coding-cn/glm-5.4","effort":"high"}
```

Requires `sessionId` plus at least one of `permission`, `interactionMode`, `autoHandoff`, `model`, `effort`. The preset and the model route are validated before any write; the permission is applied first; if anything fails, nothing else changes and no pending item is handed off. `model` alone falls back to the route's default effort; `effort` alone keeps the current model (rejected when the session has no recorded model). The choice is written to the session's `model/selection`, never to the global default, and the returned `selection` is that recorded choice: it applies to the next step, or to the next `resume` when the session is idle, without interrupting the running request or a same-step retry. Change the model or effort only on the user's explicit decision; to switch during a retry, `stop` then `resume`. Switching to `desktop` hands every WhalePort-held item of that session to the DSH interface for this instance once, regardless of `autoHandoff`, and returns `handedOffCount`. Switching back only takes over new items. Changing the permission never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session; `interactionMode` and `autoHandoff` live in WhalePort memory and reset on reload.

### stop

```json
{"sessionId":"session-123"}
```

Cancels the active root turn (keeping queued messages) and by default sends a user interrupt to active descendant subagents (nested included). Pass `agentId` to interrupt only that subagent without touching the root turn or sibling subagents (errors if outside the tree or unreadable). Does not stop workflows or subagents still starting. Returns `accepted: true` when the root cancel or at least one subagent interrupt was admitted (with optional `stoppedChildren` listing the interrupted subagent IDs), or `accepted: false` with `alreadyIdle: true` when both the root turn and active subagents were idle or unloaded, plus the latest aggregated snapshot. Because cancellation and interrupts converge asynchronously, check `status`, `activeChildren` and `occupiedSlots`. A missing session errors; subagent and side session IDs are rejected. Because queued messages are kept, a new turn may already have started, so never resend `stop` blindly after a lost receipt.

### status

```json
{"sessionId":"session-123"}
```

Read-only. It never claims a pending interaction and never cancels its 60-second handoff timer.

### wait

```json
{"sessionId":"session-123","timeoutMs":30000}
```

`timeoutMs` is optional. It accepts integers from 1 to 1800000 milliseconds and defaults to 30000. A single MCP request cannot wait longer than 30 minutes; wait again on the same session. A short budget can expire during the settling period. `wait` returns at once on `input-required` (claiming those interactions), on a fresh `runtimeErrors` entry, and on completion or failure; only `wait` claims an interaction.

### result

```json
{"sessionId":"session-123"}
```

Read-only, like `status`.

### progress

```json
{"sessionId":"session-123","limit":10,"agentId":"session-child","sinceCursor":354}
```

All fields except `sessionId` are optional. Read-only: it never claims a pending interaction and never cancels its 60-second handoff timer. `limit` is 1 to 50 (default 10). `agentId` drills into one subagent of the root listed in `activeSubagents`; an ID outside the tree, an `external` agent without a local log, or an unreadable catalog is rejected. `sinceCursor` returns only steps after an earlier `cursor`, within the recent window. The result has `sessionId`, `agentId`, `cursor`, `lastActivityAt` (omitted when the window is empty), `steps` and `truncated`; only the root query adds `activeSubagents` (omitted when none), each with `agentId`, optional `name` and `label`, `mode`, and `state` of `running` or `waiting-input`. Running `external` agents have no local log and never appear there; read `occupiedSlots` from `status` for them.

## MCP response handling

A successful tool call returns JSON inside a text item. Some clients unpack it automatically. For example, this is the raw tool result for a wait timeout.

```json
{"content":[{"type":"text","text":"{\"sessionId\":\"session-123\",\"status\":\"timeout\"}"}]}
```

When `isError` is true, read the diagnostic text directly. A rejected workspace dispatch with candidates returns a single JSON string `{"error":"…","workspaces":[...]}` inside the text item—pick the matching `workspaceId` and retry; with no candidates or an invalid path the text is the plain error message. A successful tool call can still report a failed DSH task. Inspect the decoded `status`.

### respond

```json
{"sessionId":"session-123","interactionId":"interaction-456","handoffToDesktop":true}
```

A background question with `source: "continued"` appears in `pendingDetails` but stays out of `pending` and does not block the final reply or prevent you from resuming an idle session. After reading the result, decide whether to answer it using `respond` with the root `sessionId` and `callId`.

Read `pendingDetails` first. Use `interactionId` for WhalePort requests. A transfer affects only that request. For `source: "desktop"`, respond in the DSH interface for this instance.

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. An option carrying `requiresConfirmation: true` marks a preset that needs the user's explicit risk confirmation before you select it. Omission leaves permissions to DSH. Inspect `pendingDetails` and send exactly one action with the root `sessionId`. Never approve actions or permission upgrades exceeding the caller session's own permission; escalate to the user instead.

- Tool approval: `decision` is `allow-once`, `reject` or `cancel`.
- Question: use `selected` (unique exact labels) and/or `custom` for one question, or `answers` with one `{id, selected?, custom?}` per question. Respect `multiSelect`. Use `approve` for a single plan or permission decision. Only a declined plan accepts `feedback`. Permission questions require one exact label.
- Blocking questions support `cancel: true`. Only WhalePort items support `handoffToDesktop: true`. Expect `status` of `responded` or `handed-off` and check `settled` before waiting again.

## Read responses

`workspaces` returns one item per workspace: `workspaceId`, `workspaceTitle`, `workspacePath` (physical main directory), `workspaceAdditionalDirectories` (string array; always present on DSH 0.4, `[]` when empty, omitted on DSH 0.3), and `sessionCount` (unarchived sessions). Prefer an exact `workspaceId` from this list over guessing a path; a subdirectory may not match a registered root.

`models` groups routes by provider. A provider may return `error` instead of a model list. Check each requested provider even if the overall call succeeds. Example values below illustrate the response shape.

```json
[{"provider":"example","models":[{"model":"example/model-a","efforts":["low","high"],"defaultEffort":"low"}]}]
```

Use the full `model` value as returned. When choosing a new route, omit `effort` to use its default if the user has no preference. When changing effort on resume, also specify the full route. Never silently substitute another model or effort.

`dispatch` and `resume` both return a receipt like this one (`workspaceId` is included on `dispatch`).

```json
{"sessionId":"session-123","requestId":"request-456","status":"accepted","selection":{"provider":"example","model":"model-a","reasoningEffort":"high"},"permission":"read-only","interactionMode":"whaleport","autoHandoff":true,"workspaceId":"workspace-123","profile":"desktop"}
```

Use `requestId` to identify a submission, `sessionId` for subsequent calls, and `profile` to reopen the session on the same server after a restart. `selection` shows the session choice checked before sending. A host receipt cannot establish how an upstream provider routed a request.

`progress` returns the latest clipped steps of the root or of one subagent, for example:

```json
{"sessionId":"session-123","agentId":"session-123","cursor":354,"lastActivityAt":1798017741038,"steps":[{"seq":352,"time":1798017739000,"type":"tool-call","tool":"read","summary":"{\"path\":\"src/core.ts\"}"},{"seq":353,"time":1798017740000,"type":"tool-result","tool":"read","isError":false,"summary":"export function run() {}"},{"seq":354,"time":1798017741038,"type":"assistant","text":"Core entry point located; checking callers next."}],"truncated":false,"activeSubagents":[{"agentId":"session-child","name":"reviewer","label":"Check boundaries","mode":"continuable","state":"running"}]}
```

Step types: `turn-start` (`turn`), `assistant` (`text`), `tool-call` (`tool`, `summary`), `tool-result` (`tool`, or `callId` when its call lies outside the window; `isError`, `summary`), `job` (`kind`, `status`, `summary`), `retry` (`retry`, optional `errorCode` and `summary`) and `turn-end` (`reason`, optional `summary`). Text is clipped to 300 characters and the list to 16 KB; `truncated: true` reports clipping, a range dropped before `sinceCursor`, or steps beyond `limit`. Pass `cursor` as the next `sinceCursor`; fall back to a plain query when completeness matters. Events land per step, so a long thought or command shows as no new step rather than partial output.

`status` and `result` both return the latest snapshot. `wait` checks for a stable outcome, pending input, a fresh runtime error, or timeout. A timeout includes `sessionId` and `status`, plus `interactionMode`, `autoHandoff` and `permission` when available. Example of a completed snapshot with selected fields shown below.

```json
{"sessionId":"session-123","status":"completed","cursor":58,"activeChildren":[],"occupiedSlots":0,"workflows":[],"pending":[],"pendingDetails":[],"reply":"Review complete."}
```

| Field | Meaning |
| --- | --- |
| `cursor` | Session event position. A stationary cursor alone does not establish completion. |
| `activeChildren` | IDs of observed active child sessions. |
| `occupiedSlots` | Child slots in use, including external agents and agents starting or stopping. This can be positive even when the ID list is empty. |
| `workflows` | Workflow jobs still retained by the host, including settled jobs. |
| `pendingDetails` | Source, ownership, identifiers and available evidence for each interaction. |
| `pending` | Blocking interactions only. |
| `lastEventAt` | Last observed event time in Unix milliseconds, when available. |
| `reply` | Final text of the latest completed turn, when available. |
| `reason` | Failure or uncertain outcome details, when available. |
| `permission` | Current session preset, when the session is mounted. |
| `interactionMode` | `whaleport` or `desktop`, while WhalePort holds the route in memory. |
| `autoHandoff` | Whether unclaimed interactions hand off after 60 seconds. |
| `error` | Host failure of the ended root turn: `message`, `code`, `status`, `providerRetryAfterMs`, `requestId`, `offloadImages` (each optional). |
| `runtimeErrors` | Retry or subagent failures visible while the root keeps running; omitted when empty. |

Use `wait` when completion matters. It allows four seconds for follow-up activity after work settles. A first observation of an already quiet result counts elapsed quiet time. Snapshots follow the latest turn, so record the answer before sending more work to the same session.

## Error and runtimeErrors examples

WhalePort passes the host failure text and fields through unchanged. Judge the cause from them; HTTP 429 alone does not prove quota exhaustion.

Temporary rate limit that ended the turn (the message asks for a short retry and `providerRetryAfterMs` is present):

```json
{"sessionId":"session-123","status":"failed","reason":"error","error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000,"requestId":"req-1"}}
```

Quota exhaustion that ended the turn (the message says the quota is used up; the code could still be `RATE_LIMIT` or `UNKNOWN`):

```json
{"sessionId":"session-123","status":"failed","reason":"error","error":{"message":"You have exceeded your current usage quota. Your quota will reset at 20:00.","code":"QUOTA","status":429,"requestId":"req-2"}}
```

Host still retrying while the root keeps running (`retrying: true`; do not `resume` now):

```json
{"sessionId":"session-123","status":"running","runtimeErrors":[{"sessionId":"session-123","rootSessionId":"session-123","isSubagent":false,"retrying":true,"retryId":"retry-7","retry":2,"maxRetries":5,"delayMs":4000,"provider":"example","error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000}}]}
```

A subagent that failed with a terminal error while the root keeps running (`retrying: false`, kept until the root turn ends or starts a new one):

```json
{"sessionId":"session-123","status":"running","runtimeErrors":[{"sessionId":"session-child","rootSessionId":"session-123","isSubagent":true,"retrying":false,"error":{"message":"You have exceeded your current usage quota.","code":"QUOTA","status":429}}]}
```

The same unchanged error is reported once by `wait`; later waits keep waiting while `status` and `result` still show it. A changed message, code or status is reported again, and any `turn/end` clears `retrying` records.

## Retry-period actions

| User intent | Action |
| --- | --- |
| Pause the task | Call `stop` if the turn is active, confirm it stopped, keep the session, and end. Never `resume` on your own. |
| Continue with another model | While the turn is active or retrying, `stop` first, confirm the session is reusable, then `resume` with the requested model. `configure` with `model` only records the choice for the next step and never interrupts the retry. |
| Wait for the quota to reset | Keep the session and keep observing only if the user asks. |
| Resume later on request | Check `status`, confirm the session is reusable, then `resume`. |
