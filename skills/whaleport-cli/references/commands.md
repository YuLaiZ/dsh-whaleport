# WhalePort command reference

Use `--profile <name>` on every command when multiple instances run. For example, `whaleport --profile web models`.

Run `whaleport --help` for syntax and `whaleport --version` for the installed version. Replace `SESSION` with a receipt's `sessionId`. Examples are alternatives unless explicitly paired.

## Complete parameter reference

Global & built-in commands: `--profile <name>` or `--profile=<name>` (letters, digits, `.`, `_`, `-`; before or after subcommand; omit only when one instance runs), `--help` / `-h` / `help`, `--version`, `install cli|whaleport-cli|whaleport-mcp|whaleport-http`, `mcp [--profile <name>]`.

| Command | Required | Optional flags & constraints |
| --- | --- | --- |
| `workspaces` | None | None |
| `models` | None | `--provider ID` (non-empty) |
| `permissions` | None | `[SESSION]` (top-level session ID; omit for catalog only) |
| `sessions` | None | `--cwd DIR` (resolved abs workspace path; mutex w/ `--workspace-id`), `--workspace-id ID` (exact ID from `workspaces`; mutex w/ `--cwd`), `--query TEXT` (case-insensitive title substring), `--limit N` (`1`–`100`, default `20`) |
| `dispatch` | `--model PROVIDER/MODEL`; `--prompt TEXT` or stdin | `--cwd DIR` (one of two with `--workspace-id`; default `.`; exactly one `main-exact` workspace dispatches directly, otherwise rejected without a session and ranked candidates are printed—retry with `--workspace-id`), `--workspace-id ID` (one of two; exact ID from `workspaces`, `Unknown DSH workspaceId.` if missing), `--effort ID`, `--permission PRESET` (never `custom`), `--title TEXT` (≤80 UTF-8 bytes w/ prefix), `--client NAME` (required if Client prefix enabled), `--interaction-mode whaleport\|desktop` (default `whaleport`), `--auto-handoff` \| `--no-auto-handoff` (mutex, default on), `--wait`, `--timeout-ms MS` (`1`–`86400000`, default `30000`, w/ `--wait`, mutex `--until-done`), `--until-done` (w/ `--wait`, mutex `--timeout-ms`) |
| `resume` | `SESSION`; `--prompt TEXT` or stdin | `--model PROVIDER/MODEL`, `--effort ID` (requires `--model`), `--permission PRESET` (never `custom`), `--title TEXT` (≤80 UTF-8 bytes), `--client NAME` (required if Client prefix enabled and `--title` set), `--interaction-mode whaleport\|desktop` (default keep memory), `--auto-handoff` \| `--no-auto-handoff` (mutex, default keep old), `--steer` (inject into a running session at the next step), `--wait`, `--timeout-ms MS` (`1`–`86400000`, default `30000`, w/ `--wait`), `--until-done` (w/ `--wait`, mutex `--timeout-ms`) |
| `configure` | `SESSION` + ≥1 setting | `--permission PRESET` (never `custom`), `--interaction-mode whaleport\|desktop`, `--auto-handoff` \| `--no-auto-handoff` (mutex, keep old), `--model PROVIDER/MODEL` (default effort if `--effort` omitted), `--effort LEVEL` (alone keeps current model) |
| `stop` | `SESSION` | `--agent CHILD_ID` (interrupt only that subagent without stopping the root or siblings; otherwise top-level cancel keeps queued messages and cascades to active subagents) |
| `status` | `SESSION` | None (read-only) |
| `progress` | `SESSION` | `--limit N` (`1`–`50`, default `10`), `--agent CHILD_ID` (tree child only; rejects `external` / unreadable), `--since-cursor N` (int ≥`0`, bounded window) |
| `result` | `SESSION` | None (read-only; includes `reply` when completed) |
| `wait` | `SESSION` | `--timeout-ms MS` (`1`–`86400000`, default `30000`, 240s HTTP slices) \| `--until-done` (mutex) |
| `respond` | `SESSION` + 1 locator + 1 action | See sub-table below |
| `preferences` | None (read); `--expected-version VER` (clear) | Read: no write flags. Write (`setPreferences`): `--set` (mutex `--clear`), `--content TEXT` (or UTF-8 stdin, rejects blank content), `--expected-version VER` (omit for `null` on `--set`; required on `--clear`). |

`respond` flags (`SESSION` must be top-level `rootSessionId` and match any `sessionId` inside `--stdin` JSON):

| Group | Flag | Values / constraints |
| --- | --- | --- |
| Locator (pick 1) | `--interaction-id ID` | For `source: "whaleport"` |
| Locator (pick 1) | `--call-id ID` | For `source: "continued"` only (forbids `--decision`, `--cancel`, `--handoff-to-desktop`) |
| Action (pick 1) | `--decision` | `allow-once` \| `reject` \| `cancel` (tool approvals) |
| Action (pick 1) | `--approve` \| `--reject-plan` | Mutex; optional `--feedback TEXT` only with `--reject-plan` |
| Action (pick 1) | `--selected LABEL` / `--custom TEXT` | `--selected` repeatable (unique labels); may combine with `--custom` |
| Action (pick 1) | `--answers-json JSON` | Array of `{id, selected?, custom?}` with unique `id` |
| Action (pick 1) | `--cancel` | Cancel a blocking question |
| Action (pick 1) | `--handoff-to-desktop` | One-way handoff to this DSH instance UI |
| Override | `--stdin` | Merge JSON object from stdin over flags (errors if TTY or over 1 MiB before sending) |

## Discover workspaces, models and sessions

```sh
whaleport workspaces
whaleport permissions
whaleport permissions SESSION
whaleport preferences
whaleport models
whaleport models --provider zai-coding-cn
whaleport sessions
whaleport sessions --cwd "$PWD" --query review --limit 10
```

`preferences` returns `{ content, version, editable, profile }` (shared `~/.dsh/whaleport/preferences.md`, max 16 KiB UTF-8, `version: null` when missing/empty/whitespace). To update via `setPreferences`, run `whaleport preferences --set [--expected-version VER] [--content TEXT]` (or pipe UTF-8 text on stdin; blank text is rejected to avoid accidental clears). To clear, run `whaleport preferences --clear --expected-version VER`. External writes require enabling the per-instance toggle in WhalePort settings (default `false`); `preferences` returns `editable` and `profile` so you can guide the user and display a draft before attempting a failing write.

Check `available`, `defaultPreset` and `options`. Passing a session ID also reports `current` when available.
Both send commands accept `--permission PRESET` (option value within the caller session's own permission, never `custom`; an option with `requiresConfirmation: true` needs the user's risk confirmation first), `--title TEXT` (pins the title and stops automatic summaries), and `--client NAME` (short caller label in client mode).
When the host enables the Client prefix, pass your own short `--client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `--title`. You can omit it on `resume` without a title. Receipts may include `permission`, `title` and `titleTruncated`. The title limit is 80 UTF-8 bytes including the prefix.

`sessions` lists recent top-level sessions by last activity without activating cold ones. `--cwd DIR` resolves to an absolute path and must equal the session workspace; `--workspace-id ID` filters by an exact workspace ID from `workspaces` (mutually exclusive with `--cwd`); `--query TEXT` matches titles case-insensitively; `--limit N` is 1 to 100 (default 20). Each item has `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, and `interactionMode` / `autoHandoff` when WhalePort holds them in memory and `permission` when the session is mounted. Subagent, side and archived sessions are excluded.

## Send a task

```sh
whaleport dispatch --cwd "$PWD" --model zai-coding-cn/glm-5.4 --permission read-only --title "Test review" --client Codex --prompt 'Review only the tests.'
whaleport dispatch --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title Review --no-auto-handoff --wait --timeout-ms 7200000 <<'TASK'
Review the current project without making changes.
Include the file and line for each issue.
TASK
whaleport dispatch --model zai-coding-cn/glm-5.4 --permission read-only --title Review --wait --until-done < task.txt
```

- `dispatch` requires `--model`. `--cwd` and `--workspace-id` are mutually exclusive; omit both on the CLI and `--cwd` defaults to the current directory (passing `--workspace-id` alone never fills in `cwd`). Relative `--cwd` paths resolve from the caller's directory and then to their physical path: exactly one `main-exact` workspace dispatches directly; otherwise dispatch fails without creating a session and stderr lists the ranked candidates (`workspaceId`, `workspaceTitle`, `workspacePath`, `workspaceAdditionalDirectories` on DSH 0.4, `match`, `matchedDirectory`, `sessionCount`)—retry with `--workspace-id`.
- Both send commands accept `--prompt TEXT` or read stdin when that option is absent. A quoted heredoc keeps shell variables and backticks literal. Use a file redirect for exact forwarding. Inputs on stdin over 1 MiB error before sending a request, and the encoded JSON request must stay within 1 MiB.
- `--effort` requires `--model`. Use an effort ID listed for that route.
- `--wait` sends once and then waits. `--timeout-ms MS` or `--until-done` applies to the wait only; the two are mutually exclusive.

## Add a follow-up

```sh
whaleport resume SESSION --permission read-only --prompt 'Check the fixes in the same project.'
whaleport resume SESSION --model zai-coding-cn/glm-5.4 --effort max --permission read-only --interaction-mode whaleport --auto-handoff --wait < follow-up.txt
```

Omitting both model options reuses the current selection. Use an explicit model override only when requested. The workspace belongs to the existing session. Pass `--steer` to send `mode: "steer"` into a running session (for example, to correct the root after stopping one subagent while sibling subagents keep running); `input-required` and root-session `retrying: true` states are still rejected (subagent retries do not block steering). Re-evaluate `permission`, `interactionMode` and `autoHandoff` on every `resume`; see the shared options below.

## Shared send options

- `--interaction-mode whaleport|desktop` routes new approvals and questions for the root session and its subagents. `dispatch` defaults to `whaleport`. Omission on `resume` keeps the in-memory route, which is lost after a plugin reload, so pass it explicitly when the user cares about who approves.
- `--auto-handoff` / `--no-auto-handoff` toggles the 60-second handoff of unclaimed interactions to the DSH interface for this instance. New `whaleport` sessions default to on. Omission on `resume` and `configure` keeps the old value; an explicit flag overrides it. `desktop` mode needs no timer.
- Receipts from `dispatch` and `resume` include `profile` (the instance that actually took the request), `interactionMode`, `autoHandoff`, and `permission` when known. Compare them with the request before waiting.

## Observe a session

```sh
whaleport status SESSION
whaleport progress SESSION
whaleport progress SESSION --limit 20 --since-cursor 354
whaleport progress SESSION --agent CHILD_ID
whaleport wait SESSION --timeout-ms 60000
whaleport wait SESSION --timeout-ms 21600000
whaleport wait SESSION --until-done
whaleport result SESSION
```

`--timeout-ms` accepts 1 to 86400000 milliseconds (24 hours), default 30000. `--until-done` keeps waiting without a time limit. Both apply to `wait`, `dispatch --wait` and `resume --wait`. The CLI sends each wait as slices of at most 240000 ms; HTTP and MCP keep a 1800000 ms (30 minute) limit per request. A short budget can expire during the settling period.

With `--until-done`, a plain slice `timeout` continues automatically. `input-required`, a snapshot with a non-empty `runtimeErrors` (whatever its `status`), `completed`, `failed`, `unknown` and connection errors return at once. Only the final JSON is printed; parse it before deciding.

`status`, `result`, `sessions` and `progress` are read-only: they never claim a pending interaction and never cancel its 60-second handoff timer. Only a `wait` that returns `input-required` with that interaction claims it. If `status` reveals an approval you must keep while asking the user, run `wait` once first.

`progress` reads the latest persisted steps without claiming anything. `--limit N` is 1 to 50 (default 10). `--agent CHILD_ID` drills into one subagent of the root (an ID outside the tree, an `external` agent without a local log, or an unreadable catalog is rejected). `--since-cursor N` returns only steps after an earlier `cursor`, within the recent window. The result has `sessionId`, `agentId`, `cursor`, `lastActivityAt` (omitted when the window is empty), `steps` and `truncated`; only the root query adds `activeSubagents` (omitted when none), each with `agentId`, optional `name` and `label`, `mode`, and `state` of `running` or `waiting-input`. Step types: `turn-start` (`turn`), `assistant` (`text`), `tool-call` (`tool`, `summary`), `tool-result` (`tool`, or `callId` when its call lies outside the window; `isError`, `summary`), `job` (`kind`, `status`, `summary`), `retry` (`retry`, optional `errorCode` and `summary`) and `turn-end` (`reason`, optional `summary`). Text is clipped to 300 characters and the list to 16 KB; `truncated: true` reports clipping, a range dropped before `sinceCursor`, or steps beyond `limit`. Running `external` agents have no local log and never appear in `activeSubagents`; read `occupiedSlots` from `status` for them. Events land per step, so a long thought or command shows as no new step rather than partial output.

| Exit | Interpretation |
| --- | --- |
| 0 | Command returned normally. Inspect the JSON status before drawing conclusions. |
| 1 | Command, connection, or validation error. Read stderr. |
| 2 | JSON on stdout reports `status` `failed`, `unknown`, `timeout` or `input-required` for `status`, `result`, `wait`, `--wait` and the snapshots returned by `stop` and `configure`, or a non-empty `runtimeErrors` regardless of `status` (for example a root `completed` while a subagent failed). |

Without `--wait` the receipt goes to stdout. With it, preserve the receipt from stderr even if the subsequent wait fails.

## Control a running session

```sh
whaleport configure SESSION --permission workspace-write
whaleport configure SESSION --interaction-mode desktop
whaleport configure SESSION --no-auto-handoff
whaleport configure SESSION --permission danger-full-access --interaction-mode desktop
whaleport configure SESSION --model zai-coding-cn/glm-5.4 --effort high
whaleport configure SESSION --effort max
whaleport stop SESSION
```

`configure` takes `SESSION` plus at least one of `--permission`, `--interaction-mode`, `--auto-handoff` / `--no-auto-handoff`, `--model PROVIDER/MODEL` and `--effort LEVEL`. It validates the preset and the model route against `models` before any write and applies the permission first; a failure stops it without touching the permission, interaction mode, `autoHandoff`, model, or pending items. `--model` alone falls back to the route's default effort; `--effort` alone keeps the current model (rejected when the session has no recorded model). The choice is written to the session's `model/selection`, never to the global default, and the receipt's `selection` is that recorded choice: it applies to the next step, or to the next `resume` when the session is idle, without interrupting the running request or a same-step retry. Change the model or effort only on the user's explicit decision; to switch during a retry, `stop` then `resume`. It applies the permission first and stops on failure without touching the interaction mode, `autoHandoff`, or pending items. Switching to `desktop` hands all WhalePort-held items of that session to the DSH interface for this instance once, regardless of `autoHandoff`, and returns `handedOffCount`. Switching back to `whaleport` only takes over new items; the DSH interface keeps the old ones. Changing the permission never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `permission` persists with the DSH session; `interactionMode` and `autoHandoff` live in WhalePort memory and reset on reload. Raise a preset only within the caller session's own permission; `danger-full-access` additionally requires the user's explicit written authorization.

`stop` takes `SESSION`, cancels the active root turn (keeping queued messages), and by default sends a user interrupt to active descendant subagents (nested included). Pass `--agent CHILD_ID` to interrupt only that subagent without touching the root turn or sibling subagents (errors if the child is outside the tree or unreadable). It does not stop workflows or subagents still starting. It returns `accepted: true` when the root cancel or at least one subagent interrupt was admitted (with optional `stoppedChildren` listing the interrupted subagent IDs), or `accepted: false` with `alreadyIdle: true` when both the root turn and active subagents were idle or unloaded. Because cancellation and interrupts converge asynchronously, both return the latest aggregated snapshot—check `status`, `activeChildren` and `occupiedSlots` before reporting that everything stopped. A missing session errors; a subagent or side session ID is rejected. Because queued messages are kept, a new turn may already have started after a cancel, so never resend `stop` blindly after a lost receipt.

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

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. An option carrying `requiresConfirmation: true` marks a preset that needs the user's explicit risk confirmation before you select it. Omission leaves permissions to DSH. Inspect `pendingDetails` and send exactly one action with the root `sessionId`. Never approve actions or permission upgrades exceeding the caller session's own permission; escalate to the user instead.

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

`workspaces` returns one item per workspace: `workspaceId`, `workspaceTitle`, `workspacePath` (physical main directory), `workspaceAdditionalDirectories` (string array; always present on DSH 0.4, `[]` when empty, omitted on DSH 0.3), and `sessionCount` (unarchived sessions). Prefer an exact `--workspace-id` from this list over guessing a path; a subdirectory may not match a registered root.

`models` groups routes by provider. A provider may return `error` instead of a model list. Check each requested provider even if the overall call succeeds. Example values below illustrate the response shape.

```json
[{"provider":"example","models":[{"model":"example/model-a","efforts":["low","high"],"defaultEffort":"low"}]}]
```

Use the full `model` value as returned. When choosing a new route, omit `effort` to use its default if the user has no preference. When changing effort on resume, also specify the full route. Never silently substitute another model or effort.

`dispatch` and `resume` both return a receipt like this one (`workspaceId` is included on `dispatch`).

```json
{"sessionId":"session-123","requestId":"request-456","status":"accepted","selection":{"provider":"example","model":"model-a","reasoningEffort":"high"},"permission":"read-only","interactionMode":"whaleport","autoHandoff":true,"workspaceId":"workspace-123","profile":"desktop"}
```

Use `requestId` to identify a submission, `sessionId` for subsequent calls, and `profile` to reopen the session on the same instance after a restart. `selection` shows the session choice checked before sending. A host receipt cannot establish how an upstream provider routed a request.

`sessions` returns `{"sessions":[...]}` with the light summaries described above.

`progress` returns the latest clipped steps of the root or of one subagent, for example:

```json
{"sessionId":"session-123","agentId":"session-123","cursor":354,"lastActivityAt":1798017741038,"steps":[{"seq":352,"time":1798017739000,"type":"tool-call","tool":"read","summary":"{\"path\":\"src/core.ts\"}"},{"seq":353,"time":1798017740000,"type":"tool-result","tool":"read","isError":false,"summary":"export function run() {}"},{"seq":354,"time":1798017741038,"type":"assistant","text":"Core entry point located; checking callers next."}],"truncated":false,"activeSubagents":[{"agentId":"session-child","name":"reviewer","label":"Check boundaries","mode":"continuable","state":"running"}]}
```

Pass `cursor` as the next `--since-cursor`. `truncated: true` means part of the range was clipped or dropped; fall back to a plain query when completeness matters.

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
| Continue with another model | While the turn is active or retrying, `stop` first, confirm the session is reusable, then `resume` with the requested model. `configure --model` only records the choice for the next step and never interrupts the retry. |
| Wait for the quota to reset | Keep the session and keep observing only if the user asks. |
| Resume later on request | Check `status`, confirm the session is reusable, then `resume`. |

On Windows, PowerShell can strip quotes from arguments passed to a `.cmd` file. For exact task text, pass UTF-8 bytes on stdin. For an existing UTF-8 file without a BOM, use `cmd.exe /d /c 'whaleport dispatch --model PROVIDER/MODEL --permission read-only --title Review < task.txt'` from the registered root.
