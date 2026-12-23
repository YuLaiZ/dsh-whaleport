# WhalePort MCP tools

Select the instance in the transport configuration. For example, use `whaleport mcp --profile web` for stdio or copy the Web URL and token for HTTP.

Pass only the named fields. Strings must contain non-whitespace text. The examples below are tool arguments. Replace paths, session IDs, and model choices with verified values. Do not send JSON-RPC envelopes as tool arguments.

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

Use `{}` for the catalog (`available`, `defaultPreset`, `options`). A session ID also requests `current`. Stop if the required preset is unavailable.

### sessions

```json
{"cwd":"/absolute/workspace/root","query":"review","limit":10}
```

All three fields are optional. `cwd` must be the absolute registered root of the session, `query` matches titles case-insensitively, and `limit` is 1 to 100 (default 20). The result is `{"sessions":[...]}` with `sessionId`, `title`, `cwd`, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, and `interactionMode` / `autoHandoff` when held in memory and `permission` when mounted. Subagent, side and archived sessions are excluded. Use it only to locate a session; read details with `status`.

Both `dispatch` and `resume` accept an authorized `permission` from `options[].value` (never `custom`), a `title` that pins the session and stops automatic summaries, a short `client` label for client prefixes, `interactionMode`, and `autoHandoff`. When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. Receipts can include `permission`, `interactionMode`, `autoHandoff`, `profile` and, for explicit titles, `title` and `titleTruncated`. The title limit is 80 UTF-8 bytes including the prefix.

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

Requires `cwd`, `model` and `prompt`. `effort` is optional. Use an absolute registered root. Encode a newline once in JSON. When supplying a native string, keep the actual line break. Keep the entire request within 1 MiB.

### resume

```json
{"sessionId":"session-123","permission":"read-only","interactionMode":"whaleport","prompt":"Check the fixes.","client":"Codex","model":"zai-coding-cn/glm-5.4","effort":"max"}
```

Requires `sessionId` and `prompt`. Omit both model options to keep the current selection. Use an explicit override only when requested. Both send operations return immediately. Call `wait` separately.

### configure

```json
{"sessionId":"session-123","interactionMode":"whaleport","autoHandoff":false}
```

Requires `sessionId` plus at least one of `permission`, `interactionMode`, `autoHandoff`. The permission is applied first; if it fails, nothing else changes and no pending item is handed off. Switching to `desktop` hands every WhalePort-held item of that session to the DSH interface for this instance once, regardless of `autoHandoff`, and returns `handedOffCount`. Switching back only takes over new items. Changing the permission never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session; `interactionMode` and `autoHandoff` live in WhalePort memory and reset on reload.

### stop

```json
{"sessionId":"session-123"}
```

Cancels the active root turn and keeps queued messages. Returns `accepted: true` when the host took the cancel, or `accepted: false` with `alreadyIdle: true` when the root turn was idle or unloaded (even if subagents or workflows still run), plus the latest aggregated snapshot. A missing session errors; subagent and side session IDs are rejected. Because queued messages are kept, a new turn may already have started, so never resend `stop` blindly after a lost receipt.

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

## MCP response handling

A successful tool call returns JSON inside a text item. Some clients unpack it automatically. For example, this is the raw tool result for a wait timeout.

```json
{"content":[{"type":"text","text":"{\"sessionId\":\"session-123\",\"status\":\"timeout\"}"}]}
```

When `isError` is true, read the diagnostic text directly. A successful tool call can still report a failed DSH task. Inspect the decoded `status`.

### respond

```json
{"sessionId":"session-123","interactionId":"interaction-456","handoffToDesktop":true}
```

A background question with `source: "continued"` appears in `pendingDetails` but stays out of `pending` and does not block the final reply or prevent you from resuming an idle session. After reading the result, decide whether to answer it using `respond` with the root `sessionId` and `callId`.

Read `pendingDetails` first. Use `interactionId` for WhalePort requests. A transfer affects only that request. For `source: "desktop"`, respond in the DSH interface for this instance.

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. Omission leaves permissions to DSH. Inspect `pendingDetails` and send exactly one action with the root `sessionId`.

- Tool approval: `decision` is `allow-once`, `reject` or `cancel`.
- Question: use `selected` (unique exact labels) and/or `custom` for one question, or `answers` with one `{id, selected?, custom?}` per question. Respect `multiSelect`. Use `approve` for a single plan or permission decision. Only a declined plan accepts `feedback`. Permission questions require one exact label.
- Blocking questions support `cancel: true`. Only WhalePort items support `handoffToDesktop: true`. Expect `status` of `responded` or `handed-off` and check `settled` before waiting again.

## Read responses

`workspaces` returns a list of workspaces with `id`, `path`, and optional `title`. Use `path` for `cwd`. A subdirectory may not match a registered root.

`models` groups routes by provider. A provider may return `error` instead of a model list. Check each requested provider even if the overall call succeeds. Example values below illustrate the response shape.

```json
[{"provider":"example","models":[{"model":"example/model-a","efforts":["low","high"],"defaultEffort":"low"}]}]
```

Use the full `model` value as returned. When choosing a new route, omit `effort` to use its default if the user has no preference. When changing effort on resume, also specify the full route. Never silently substitute another model or effort.

`dispatch` and `resume` both return a receipt like this one.

```json
{"sessionId":"session-123","requestId":"request-456","status":"accepted","selection":{"provider":"example","model":"model-a","reasoningEffort":"high"},"permission":"read-only","interactionMode":"whaleport","autoHandoff":true,"profile":"desktop"}
```

Use `requestId` to identify a submission, `sessionId` for subsequent calls, and `profile` to reopen the session on the same server after a restart. `selection` shows the session choice checked before sending. A host receipt cannot establish how an upstream provider routed a request.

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
| Continue with another model | While the turn is active or retrying, `stop` first, confirm the session is reusable, then `resume` with the requested model. |
| Wait for the quota to reset | Keep the session and keep observing only if the user asks. |
| Resume later on request | Check `status`, confirm the session is reusable, then `resume`. |
