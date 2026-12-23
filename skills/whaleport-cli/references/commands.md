# WhalePort command reference

Use `--profile <name>` on every command when multiple instances run. For example, `whaleport --profile web models`.

Run `whaleport --help` for syntax and `whaleport --version` for the installed version. Replace `SESSION` with a receipt's `sessionId`. Examples are alternatives unless explicitly paired.

## Discover workspaces and models

```sh
whaleport workspaces
whaleport permissions
whaleport permissions SESSION
whaleport models
whaleport models --provider zai-coding-cn
```

Check `available`, `defaultPreset` and `options`. Passing a session ID also reports `current` when available.
Both send commands accept `--permission PRESET` (authorized option value only, never `custom`), `--title TEXT` (pins the title and stops automatic summaries), and `--client NAME` (short caller label in client mode).
When the host enables the Client prefix, pass your own short `--client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `--title`. You can omit it on `resume` without a title. Receipts may include `permission`, `title` and `titleTruncated`. The title limit is 80 UTF-8 bytes including the prefix.

## Send a task

```sh
whaleport dispatch --cwd "$PWD" --model zai-coding-cn/glm-5.4 --permission read-only --title "Test review" --client Codex --prompt 'Review only the tests.'
whaleport dispatch --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title Review --wait --timeout-ms 120000 <<'TASK'
Review the current project without making changes.
Include the file and line for each issue.
TASK
```

- `dispatch` requires `--model`. `--cwd` defaults to the current directory. Relative paths resolve from the caller's directory.
- Both send commands accept `--prompt TEXT` or read stdin when that option is absent. A quoted heredoc keeps shell variables and backticks literal. Use a file redirect for exact forwarding. Keep the encoded JSON request within 1 MiB.
- `--effort` requires `--model`. Use an effort ID listed for that route.
- Optional `--effort-mode adaptive` (default `fixed`) adjusts reasoning effort per step for that session (high for initial planning and actionable tool-error recovery, lower during routine execution and reasoning meltdowns). Pass `--fallback-effort ID` to override the auto-selected lower non-`off` effort.
- `--wait` sends once and then waits. `--timeout-ms` applies to the wait only.

## Add a follow-up

```sh
whaleport resume SESSION --permission read-only --prompt 'Check the fixes in the same project.'
whaleport resume SESSION --model zai-coding-cn/glm-5.4 --effort max --permission read-only --wait < follow-up.txt
```

Omitting both model options reuses the current selection. Use an explicit model override only when requested. The workspace belongs to the existing session.

## Observe a session

```sh
whaleport status SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport result SESSION
```

The wait budget is an integer from 1 to 1800000 milliseconds, default 30000. A short budget can expire during the settling period.

| Exit | Interpretation |
| --- | --- |
| 0 | Command returned normally. Inspect the JSON status before drawing conclusions. |
| 1 | Command, connection, or validation error. Read stderr. |
| 2 | JSON on stdout reports `timeout`, `input-required`, `failed`, or `unknown`. |

Without `--wait` the receipt goes to stdout. With it, preserve the receipt from stderr even if the subsequent wait fails.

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

Use `--interaction-mode whaleport` (dispatch default) or `--interaction-mode desktop` on dispatch or resume. Use `--call-id` for continued questions.

A background question with `source: "continued"` appears in `pendingDetails` but stays out of `pending` and does not block the final reply or prevent you from resuming an idle session. After reading the result, decide whether to answer it using `respond` with the root `sessionId` and `callId`.

Read `pendingDetails` first. Use `interactionId` for WhalePort requests. A transfer affects only that request. For `source: "desktop"`, respond in the DSH interface for this instance.

Check `permissions` for `available`, `defaultPreset`, `options[].value` and optional `current.preset`. Omission leaves permissions to DSH. An omitted `interactionMode` on resume preserves the current in-memory route. Inspect `pendingDetails` and send exactly one action with the root `sessionId`.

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

On Windows, PowerShell can strip quotes from arguments passed to a `.cmd` file. For exact task text, pass UTF-8 bytes on stdin. For an existing UTF-8 file without a BOM, use `cmd.exe /d /c 'whaleport dispatch --model PROVIDER/MODEL --permission read-only --title Review < task.txt'` from the registered root.
