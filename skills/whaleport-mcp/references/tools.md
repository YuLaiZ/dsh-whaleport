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

Both `dispatch` and `resume` accept an authorized `permission` from `options[].value` (never `custom`), a `title` that pins the session and stops automatic summaries, and a short `client` label for client prefixes. When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. Receipts can include `permission` and, for explicit titles, `title` and `titleTruncated`. The limit is 80 UTF-8 bytes including the prefix.

### dispatch

```json
{
  "cwd": "/absolute/workspace/root",
  "model": "zai-coding-cn/glm-5.4",
  "effort": "max",
  "permission": "read-only",
  "title": "Test review",
  "client": "Codex",
  "prompt": "Review only the tests.\nList missing cases."
}
```

Requires `cwd`, `model` and `prompt`. `effort` is optional. Optional `effortMode` (`"fixed"` default, or `"adaptive"`) with optional `fallbackEffort` adapts reasoning effort per step for that session without affecting unmanaged sessions. Use an absolute registered root. Encode a newline once in JSON. When supplying a native string, keep the actual line break. Keep the entire request within 1 MiB.

### resume

```json
{"sessionId":"session-123","permission":"read-only","prompt":"Check the fixes.","client":"Codex","model":"zai-coding-cn/glm-5.4","effort":"max"}
```

Requires `sessionId` and `prompt`. Omit both model options to keep the current selection. Use an explicit override only when requested. Both send operations return immediately. Call `wait` separately.

### status

```json
{"sessionId":"session-123"}
```

### wait

```json
{"sessionId":"session-123","timeoutMs":30000}
```

`timeoutMs` is optional. It accepts integers from 1 to 1800000 milliseconds and defaults to 30000. A short budget can expire during the settling period.

### result

```json
{"sessionId":"session-123"}
```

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

`dispatch` defaults to `interactionMode: "whaleport"`. Set `interactionMode` to `"desktop"` on dispatch or resume to route future requests to the DSH interface for this instance.

A background question with `source: "continued"` appears in `pendingDetails` but stays out of `pending` and does not block the final reply or prevent you from resuming an idle session. After reading the result, decide whether to answer it using `respond` with the root `sessionId` and `callId`.

Read `pendingDetails` first. Use `interactionId` for WhalePort requests. A transfer affects only that request. For `source: "desktop"`, respond in the DSH interface for this instance.

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. Omission leaves permissions to DSH. An omitted `interactionMode` on resume preserves the current in-memory route. Inspect `pendingDetails` and send exactly one action with the root `sessionId`.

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
{"sessionId":"session-123","requestId":"request-456","status":"accepted","selection":{"provider":"example","model":"model-a","reasoningEffort":"high"}}
```

Use `requestId` to identify a submission and `sessionId` for subsequent calls. `selection` shows the session choice checked before sending. A host receipt cannot establish how an upstream provider routed a request.

`status` and `result` both return the latest snapshot. `wait` checks for a stable outcome, pending input, or timeout. A timeout includes `sessionId` and `status`, plus `interactionMode` and `permission` when available. Example of a completed snapshot with selected fields shown below.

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

Use `wait` when completion matters. It allows four seconds for follow-up activity after work settles. A first observation of an already quiet result counts elapsed quiet time. Snapshots follow the latest turn, so record the answer before sending more work to the same session.
