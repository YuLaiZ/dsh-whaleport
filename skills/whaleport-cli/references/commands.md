# WhalePort command reference

Use `--profile <name>` on every command when multiple instances run. For example, `whaleport --profile web models`.

Run `whaleport --help` for syntax and `whaleport --version` for the installed version. Replace `SESSION` with a receipt's `sessionId`. Examples are alternatives unless explicitly paired.

## Discover workspaces, models and sessions

```sh
whaleport workspaces
whaleport permissions
whaleport permissions SESSION
whaleport models
whaleport models --provider zai-coding-cn
whaleport sessions
whaleport sessions --cwd "$PWD" --query review --limit 10
```

Check `available`, `defaultPreset` and `options`. Passing a session ID also reports `current` when available.
Both send commands accept `--permission PRESET` (authorized option value only, never `custom`), `--title TEXT` (pins the title and stops automatic summaries), and `--client NAME` (short caller label in client mode).
When the host enables the Client prefix, pass your own short `--client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `--title`. You can omit it on `resume` without a title. Receipts may include `permission`, `title` and `titleTruncated`. The title limit is 80 UTF-8 bytes including the prefix.

`sessions` lists recent top-level sessions by last activity without activating cold ones. `--cwd DIR` resolves to an absolute path and must equal the session workspace; `--query TEXT` matches titles case-insensitively; `--limit N` is 1 to 100 (default 20). Each item has `sessionId`, `title`, `cwd`, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, and `interactionMode` / `autoHandoff` when WhalePort holds them in memory and `permission` when the session is mounted. Subagent, side and archived sessions are excluded.

## Send a task

```sh
whaleport dispatch --cwd "$PWD" --model zai-coding-cn/glm-5.4 --permission read-only --title "Test review" --client Codex --prompt 'Review only the tests.'
whaleport dispatch --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title Review --no-auto-handoff --wait --timeout-ms 7200000 <<'TASK'
Review the current project without making changes.
Include the file and line for each issue.
TASK
whaleport dispatch --model zai-coding-cn/glm-5.4 --permission read-only --title Review --wait --until-done < task.txt
```

- `dispatch` requires `--model`. `--cwd` defaults to the current directory. Relative paths resolve from the caller's directory.
- Both send commands accept `--prompt TEXT` or read stdin when that option is absent. A quoted heredoc keeps shell variables and backticks literal. Use a file redirect for exact forwarding. Keep the encoded JSON request within 1 MiB.
- `--effort` requires `--model`. Use an effort ID listed for that route.
- `--wait` sends once and then waits. `--timeout-ms MS` or `--until-done` applies to the wait only; the two are mutually exclusive.

## Add a follow-up

```sh
whaleport resume SESSION --permission read-only --prompt 'Check the fixes in the same project.'
whaleport resume SESSION --model zai-coding-cn/glm-5.4 --effort max --permission read-only --interaction-mode whaleport --auto-handoff --wait < follow-up.txt
```

Omitting both model options reuses the current selection. Use an explicit model override only when requested. The workspace belongs to the existing session. Re-evaluate `permission`, `interactionMode` and `autoHandoff` on every `resume`; see the shared options below.

## Shared send options

- `--interaction-mode whaleport|desktop` routes new approvals and questions for the root session and its subagents. `dispatch` defaults to `whaleport`. Omission on `resume` keeps the in-memory route, which is lost after a plugin reload, so pass it explicitly when the user cares about who approves.
- `--auto-handoff` / `--no-auto-handoff` toggles the 60-second handoff of unclaimed interactions to the DSH interface for this instance. New `whaleport` sessions default to on. Omission on `resume` and `configure` keeps the old value; an explicit flag overrides it. `desktop` mode needs no timer.
- Receipts from `dispatch` and `resume` include `profile` (the instance that actually took the request), `interactionMode`, `autoHandoff`, and `permission` when known. Compare them with the request before waiting.

## Observe a session

```sh
whaleport status SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport wait SESSION --timeout-ms 21600000
whaleport wait SESSION --until-done
whaleport result SESSION
```

`--timeout-ms` accepts 1 to 86400000 milliseconds (24 hours), default 30000. `--until-done` keeps waiting without a time limit. Both apply to `wait`, `dispatch --wait` and `resume --wait`. The CLI sends each wait as slices of at most 240000 ms; HTTP and MCP keep a 1800000 ms (30 minute) limit per request. A short budget can expire during the settling period.

With `--until-done`, a plain slice `timeout` continues automatically. `input-required`, a running snapshot with non-empty `runtimeErrors`, `completed`, `failed`, `unknown` and connection errors return at once. Only the final JSON is printed; parse it before deciding.

`status`, `result` and `sessions` are read-only: they never claim a pending interaction and never cancel its 60-second handoff timer. Only a `wait` that returns `input-required` with that interaction claims it. If `status` reveals an approval you must keep while asking the user, run `wait` once first.

| Exit | Interpretation |
| --- | --- |
| 0 | Command returned normally. Inspect the JSON status before drawing conclusions. |
| 1 | Command, connection, or validation error. Read stderr. |
| 2 | JSON on stdout reports `timeout`, `input-required`, `failed`, `unknown`, or a `running` result with a non-empty `runtimeErrors`. |

Without `--wait` the receipt goes to stdout. With it, preserve the receipt from stderr even if the subsequent wait fails.

## Control a running session

```sh
whaleport configure SESSION --permission workspace-write
whaleport configure SESSION --interaction-mode desktop
whaleport configure SESSION --no-auto-handoff
whaleport configure SESSION --permission danger-full-access --interaction-mode desktop
whaleport stop SESSION
```

`configure` takes `SESSION` plus at least one of `--permission`, `--interaction-mode`, `--auto-handoff` / `--no-auto-handoff`. It applies the permission first and stops on failure without touching the interaction mode, `autoHandoff`, or pending items. Switching to `desktop` hands all WhalePort-held items of that session to the DSH interface for this instance once, regardless of `autoHandoff`, and returns `handedOffCount`. Switching back to `whaleport` only takes over new items; the DSH interface keeps the old ones. Changing the permission never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session; `interactionMode` and `autoHandoff` live in WhalePort memory and reset on reload.

`stop` takes `SESSION` and cancels the active root turn, keeping queued messages. It returns `accepted: true` when the host took the cancel, or `accepted: false` with `alreadyIdle: true` when the root turn was idle or unloaded (even if subagents or workflows still run). Both return the latest aggregated snapshot, so check `status` and `activeChildren` before reporting that everything stopped. A missing session errors; a subagent or side session ID is rejected. Because queued messages are kept, a new turn may already have started after a cancel, so never resend `stop` blindly after a lost receipt.

## Local setup commands

Run only the requested installation commands. If the CLI launcher does not exist yet, copy the command from the individual component row in WhalePort settings.

```sh
whaleport install cli
whaleport install whaleport-cli
whaleport install whaleport-mcp
whaleport install whaleport-http
```

The command copied from Settings runs the plugin script by absolute path using the Node.js runtime used by DSH. On Windows, run it in PowerShell.

CLI installation creates a managed launcher. Shared Skills use symlinks on macOS and directory junctions on Windows. Installation preserves conflicting files. `whaleport mcp` starts the stdio server for an MCP client. Ordinary CLI commands use the local plugin service.

## Respond to an interaction

```sh
whaleport respond session-123 --interaction-id interaction-456 --handoff-to-desktop
```

Use `--call-id` for continued questions.

A background question with `source: "continued"` appears in `pendingDetails` but stays out of `pending` and does not block the final reply or prevent you from resuming an idle session. After reading the result, decide whether to answer it using `respond` with the root `sessionId` and `callId`.

Read `pendingDetails` first. Use `interactionId` for WhalePort requests. A transfer affects only that request. For `source: "desktop"`, respond in the DSH interface for this instance.

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. Omission leaves permissions to DSH. Inspect `pendingDetails` and send exactly one action with the root `sessionId`.

- Tool approval: `decision` is `allow-once`, `reject` or `cancel`.
- Question: use `selected` (unique exact labels) and/or `custom` for one question, or `answers` with one `{id, selected?, custom?}` per question. Respect `multiSelect`. Use `approve` for a single plan or permission decision. Only a declined plan accepts `feedback`. Permission questions require one exact label.
- Blocking questions support `cancel: true`. Only WhalePort items support `handoffToDesktop: true`. Expect `status` of `responded` or `handed-off` and check `settled` before waiting again.

Use `--decision`, repeat `--selected`, add `--custom` or supply `--answers-json`. For reviews use `--approve` or `--reject-plan` with optional `--feedback`. Use `--cancel` for a blocking question. `--stdin` merges a JSON object over flags.

```sh
whaleport respond SESSION --call-id CALL --stdin <<'JSON'
{"answers":[{"id":"a","selected":["A","B"]},{"id":"b","custom":"Use the existing layout."}]}
JSON
```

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

Use `requestId` to identify a submission, `sessionId` for subsequent calls, and `profile` to reopen the session on the same instance after a restart. `selection` shows the session choice checked before sending. A host receipt cannot establish how an upstream provider routed a request.

`sessions` returns `{"sessions":[...]}` with the light summaries described above.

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

Host still retrying while the root keeps running (`retrying: true`, exit code 2; do not `resume` now):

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
| Pause the task | Run `stop` if the turn is active, confirm it stopped, keep the session, and end. Never `resume` on your own. |
| Continue with another model | While the turn is active or retrying, `stop` first, confirm the session is reusable, then `resume` with the requested model. |
| Wait for the quota to reset | Keep the session and keep observing only if the user asks. |
| Resume later on request | Check `status`, confirm the session is reusable, then `resume`. |

On Windows, PowerShell can strip quotes from arguments passed to a `.cmd` file. For exact task text, pass UTF-8 bytes on stdin. For an existing UTF-8 file without a BOM, use `cmd.exe /d /c 'whaleport dispatch --model PROVIDER/MODEL --permission read-only --title Review < task.txt'` from the registered root.
