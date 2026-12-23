# Local HTTP API

[Home](../README.en.md) · [简体中文](HTTP-API.md)

Want to skip CLI and MCP? Any local script or app can send a JSON POST request to hand off tasks to DSH anytime.

## Connection and authentication

Open DSH Settings → **WhalePort**, confirm **Service** is running, and switch to **HTTP API** under **Connection methods**. Settings displays the base URL, **Auth** details, a copyable `curl` example, and the **API endpoints** reference. You can also install [HTTP API Skill](../skills/whaleport-http/SKILL.md) independently without the CLI or MCP.

**Request rules**:
- Append `/operation` to the base URL (e.g. `http://127.0.0.1:17431/v1`) and send a `POST` request (no query strings or trailing slashes).
- Include `Content-Type: application/json` and `Authorization: Bearer <TOKEN>` headers.
- Send a JSON object up to 1 MiB. Only local, non-browser requests are accepted.

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start).

The paths and examples below target Desktop. For Web, replace the filename in both examples with `connection.web.json`. Always pair the port and token from the same file. The read-only fields `profile` and `pid` identify the instance and process. Unlike the CLI and MCP stdio (which select instances with `--profile`), the HTTP API connects directly to the URL from the chosen connection file and never switches between instances.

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

## Twelve operations

Brackets mark optional fields. Strings must be nonblank. `timeoutMs` and `limit` are integers, `autoHandoff` is a boolean, and `respond` also accepts the booleans and arrays below. Extra fields are rejected. MCP tools share this contract.

| Operation | Request fields | Response |
| --- | --- | --- |
| `workspaces` | `{}` | Array of workspaces with `id`, `path`, and `title` when available |
| `models` | `[provider]` | Array grouped by `provider`; each group has `models` or `error`, and each model has `model`, `efforts`, and optional `defaultEffort` |
| `permissions` | `[sessionId]` | Preset catalog and optional session permissions |
| `sessions` | `[cwd], [query], [limit]` | Light summaries of top-level sessions by recent activity, without activating cold ones |
| `respond` | `sessionId`, `interactionId` / `callId`, one action | Settlement or handoff receipt |
| `dispatch` | `cwd, model, prompt, [effort], [permission], [title], [client], [interactionMode], [autoHandoff]` | Create a new top-level session and return a receipt |
| `resume` | `sessionId, prompt, [model], [effort], [permission], [title], [client], [interactionMode], [autoHandoff]` | Append a message to an idle, unarchived top-level session and return a receipt |
| `configure` | `sessionId`, at least one of `permission` / `interactionMode` / `autoHandoff` | Applied values and the latest snapshot |
| `stop` | `sessionId` | Cancel receipt (`accepted` or `alreadyIdle`) and the latest snapshot |
| `status` | `sessionId` | Latest session snapshot |
| `result` | `sessionId` | Same as `status`, including `reply` when available |
| `wait` | `sessionId, [timeoutMs]` | Snapshot after waiting, a runtime error that needs attention, or a timeout object; budget `1`–`1,800,000` ms, default `30,000` |

**Parameter rules**:
- **`cwd`**: Must be an absolute path matching exactly one registered workspace root.
- **`model` and `effort`**: `model` must use the full `provider/model` route from `models`. Supplying `effort` requires `model`. Omitting `effort` on `dispatch` validates against the model's default; omitting both on `resume` validates and keeps the session's current selection.
- **Pre-flight checks**: WhalePort verifies the host catalog, resolved configuration, and session selection before dispatching, failing fast if anything cannot be confirmed (though upstream provider routing issues cannot be checked locally).
- **`autoHandoff`**: Boolean. Controls whether an unclaimed interaction in `whaleport` mode hands off to the DSH interface for this instance after 60 seconds. New sessions default to `true`; `resume` and `configure` keep the old value when omitted and override it when passed. `desktop` mode needs no timer.
- **`limit`**: For `sessions`, `limit` is `1`–`100` (default `20`); `cwd` must be the absolute session workspace and `query` matches titles case-insensitively.

## Permissions, titles and routing

- `permissions` returns `available`, `defaultPreset` and `options`. Supply a top-level `sessionId` for `current.sessionId` and `current.preset`. Known non-custom presets also expose `sandbox` and `approval`. An unavailable service returns `{"available":false,"defaultPreset":null,"options":[]}`.
- Choose `permission` from `options[].value`. You cannot set `custom`. Omission leaves host permissions unchanged. Explicitly set `read-only` for reviews. Inspect the session after a preset, rename or delivery failure before retrying. Applied permissions or titles may persist.
- `title` pins the title and disables automatic summaries. Explicit titles return `title` and `titleTruncated` (the host result differs from the prefixed request). Allow 80 UTF-8 bytes including the prefix. On new sessions without a title, WhalePort tries to prefix the generated title if enabled. A manual rename cancels this step.
- Select multiple prefix tags in the fixed order WPort → Client → Method. In local settings, `titlePrefixEnabled` defaults to true and `titlePrefixParts` defaults to `["whaleport"]`. The array must be nonempty. WhalePort removes duplicates and orders tags by `whaleport`, `client`, then `tool`. Legacy `titlePrefixMode` counts as one selection.
- When the Client prefix is enabled, `dispatch` and `resume` with an explicit `title` require a short `client` name. You can omit it on `resume` without a title. WhalePort strips square brackets and keeps up to 16 UTF-8 bytes. If a required name is missing or empty after cleaning, the API returns HTTP 400 before creating a session or sending a message. With all three selected, an example is `[WPort][Codex][HTTP]`. On `/v1`, `X-WhalePort-Source` recognizes `cli` and `mcp` and otherwise uses HTTP. Tags are for attribution only.
- `interactionMode` accepts `whaleport` (dispatch default, intercepting new approvals and questions for the root and its children) or `desktop`. Omit on resume to retain the in-memory route. Recheck after plugin reload. Receipts and snapshots include `permission`, `interactionMode`, and `autoHandoff` when available; dispatch and resume receipts also carry `profile`, the instance that actually took the request.
- **60-second auto-handoff**: In `whaleport` mode each new interaction has its own timer. If no external `wait` claims it within 60 seconds, it hands off to the DSH interface for this instance (only the display location changes; it never approves, escalates, or answers). Only a `wait` that returns `input-required` carrying that `interactionId` counts as a claim and stops the timer; `status`, `result`, `sessions`, and internal checks stay truly read-only and neither claim nor cancel it. If `status` reveals an approval you must keep while asking the user, call `wait` once to claim it before asking. The switch resets with a plugin reload.

## Runtime control and session discovery

- `configure` takes `sessionId` plus at least one of `permission`, `interactionMode`, `autoHandoff` (none of them returns HTTP 400). Order: validate the session and preset → apply and verify the permission (a failure stops at once without touching the interaction mode, auto-handoff, or pending items) → update `interactionMode` and `autoHandoff` → if switching to `desktop`, hand every WhalePort-held pending item of that session over once, regardless of `autoHandoff`. It returns `sessionId`, the applied `permission` / `interactionMode` / `autoHandoff`, `handedOffCount`, and the latest snapshot. Switching back to `whaleport` only takes over new interactions; a request already shown in the interface stays there. Changing the permission never approves an already pending request, so re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session, applies to the target root session only, never changes the global default, and is not guaranteed to propagate to existing subagents; `interactionMode` and `autoHandoff` live only in WhalePort memory.
- `stop` takes `sessionId` and cancels the active root turn while keeping queued messages. It returns `accepted: true` when the host took the cancel, or `accepted: false` with `alreadyIdle: true` when the root turn was idle or unloaded (subagents or workflows still running are not cancelled either way). Both include the latest aggregated snapshot and never return `stopped: true`, so check `status` and `activeChildren`. A missing session returns HTTP 400; subagent and side sessions are rejected. Because queued messages are kept, a new turn may already have started after a cancel, so never resend `stop` blindly after a lost response.
- `sessions` takes optional `cwd`, `query`, and `limit` and returns `{"sessions":[...]}` sorted by recent activity. It lists only top-level, unarchived sessions and never mounts agents or reads full events. Each item has `sessionId`, `title`, `cwd`, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, plus `interactionMode` / `autoHandoff` while held in memory and `permission` when the session is mounted. Use it to locate an original session after a lost receipt, context compaction, or when several tasks run; read details and errors with `status`.

```json
{"sessionId":"session-example","interactionMode":"desktop","autoHandoff":false}
```

```json
{"sessionId":"session-example","accepted":true,"status":"running","activeChildren":[]}
```

```json
{"sessions":[{"sessionId":"session-example","title":"[WPort][Codex][HTTP] Test review","cwd":"/absolute/project","running":true,"updatedAt":1797912000000,"interactionMode":"whaleport","autoHandoff":true,"permission":"read-only"}]}
```

## Resolve pending interactions

`pending` lists only blocking interactions. `pendingDetails` also includes non-blocking `continued` questions. These do not trigger `input-required`. A running task stays `running`, and a completed turn returns `completed` with its `reply`. You can resume an idle session and optionally answer a still-active question with `respond` after reading the result.

Use `rootSessionId` as the `sessionId` for `respond`. Identify children by `isSubagent`, `agentId` and the item's `sessionId`. Supply exactly one locator and one action.

| `source` | Action |
| --- | --- |
| `whaleport` | Use `interactionId` for `approval`, `question` or `plan-review`. `handoffToDesktop: true` irreversibly transfers just this item. |
| `continued` | Answer a live background question by unique `callId`. Tool decisions, cancellation and handoff are unavailable. |
| `desktop` | `answerableRemotely: false`. Inspect and respond in the DSH interface for this instance. |

For tool approvals verify `toolName` and `toolArgumentsPreview`. The asynchronous preview may be absent or truncated. Never approve based on `reason` alone. The `decision` values `allow-once`, `reject` and `cancel` map to `settled` values `allowed-once`, `rejected` and `cancelled` respectively.

For one question send `selected` (an array of unique exact labels) and/or `custom` (text). Multiple labels require `multiSelect`. An `answers` array must cover each `id` in `questions` exactly once. A single plan or permission question accepts boolean `approve`. Declined plans can include `feedback`. Permission questions require one exact option without custom text. Use `cancel: true` for a blocking question.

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

## Common status codes and troubleshooting

Even on HTTP `200`, check the returned `status` or provider-level `error` field. Error responses use `{"error":"…"}`.

| Status / Symptom | Cause and resolution |
| --- | --- |
| `400` | Unknown operation, invalid arguments, body over 1 MiB, invalid session state, or host error. If `dispatch` fails during model selection or delivery after creating a session, DSH may keep an empty session—check the session ID in the error before retrying. |
| `401` | Token is invalid or was regenerated in Settings. Reload the current token. |
| `403` | `Host` header is not the exact `127.0.0.1:<port>`, or an `Origin` header was sent (browser requests are blocked). |
| `405` | Request did not use `POST`. |
| Connection failed / dropped | Check the active port and service status in Settings. If the connection file is corrupted, start the service in Settings to rebuild it and update client tokens. If delivery failed without a receipt, inspect that DSH instance before resending. |
