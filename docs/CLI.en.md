# WhalePort CLI

[Home](../README.en.md) · **CLI** · [HTTP API](HTTP-API.en.md) · [MCP](MCP.en.md) · [Development](DEVELOPMENT.en.md) · [简体中文](CLI.md)

Run one command from your terminal to delegate tasks to your local DSH, check progress, handle approvals, collect results, and continue sessions.

## Quick setup

1. Open DSH **Plugins → WhalePort → Settings** and make sure **Service** shows **Running**.
2. Switch to **Command line (CLI)** under **Connection methods**.
3. Click **Install** and confirm to install the `whaleport` command on this machine.

If you want AI assistants to follow the dispatch, permission, approval, and long-task rules, install the [CLI Skill](../skills/whaleport-cli/SKILL.md) as well.

### Verify the connection

Open a terminal and run:

```sh
whaleport --version
whaleport workspaces
```

The first command prints the WhalePort version, and the second returns your registered DSH workspaces when connected.

- **If `whaleport` is not found**, open a new terminal on Windows. If the command still fails, check that your user `PATH` includes `%USERPROFILE%\.local\bin`. On macOS, add `~/.local/bin` to `PATH`. On either platform, you can use the full path shown in Settings.
- **Other installation methods**: Expand the collapsible section for **Manual install** (copy the command and run it yourself) or **AI install** (paste instructions to your assistant to install and verify). Click **Refresh** afterwards to update status.

## Choose an instance

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start).

Without `--profile`, the CLI automatically selects the only running instance. With multiple instances it lists the names and requires `--profile <name>`. An explicit selection never falls back to another instance.

Place the option before or after the command. Keep the same profile for follow-ups.

```sh
whaleport --profile web workspaces
whaleport models --profile=desktop
whaleport mcp --profile web
```

## Send a task and collect the answer

Run this workflow from a registered workspace root (requires `jq`; substitute an available model and effort):

```sh
whaleport workspaces
whaleport permissions
whaleport models --provider zai-coding-cn
receipt=$(whaleport dispatch --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title "Test review" <<'TASK'
Review test coverage without making changes.
List the three most important missing cases.
TASK
) || exit 1
sid=$(printf '%s' "$receipt" | jq -er '.sessionId') || exit 1
printf '%s\n' "$sid"
whaleport wait "$sid" --timeout-ms 60000
```

Save the returned `sid`. If `wait` times out, run `whaleport wait "$sid" --timeout-ms 60000` again with the same ID instead of resending. Once the reply arrives, send a follow-up if needed:

```sh
whaleport resume "$sid" --permission read-only --prompt 'Expand on the first case' --wait
```

## Command reference

```text
whaleport --help | -h | help | --version
whaleport [--profile NAME] <command> [options]
whaleport workspaces
whaleport models [--provider ID]
whaleport permissions [SESSION]
whaleport sessions [--cwd DIR | --workspace-id ID] [--query TEXT] [--limit N]
whaleport dispatch --model PROVIDER/MODEL [--cwd DIR | --workspace-id ID] [--effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport resume SESSION [--model PROVIDER/MODEL [--effort ID]] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--steer] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport configure SESSION [--permission PRESET] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--model PROVIDER/MODEL] [--effort LEVEL]
whaleport stop SESSION [--agent CHILD_ID]
whaleport status SESSION
whaleport progress SESSION [--limit N] [--agent CHILD_ID] [--since-cursor N]
whaleport wait SESSION [--timeout-ms MS | --until-done]
whaleport result SESSION
whaleport respond SESSION (--interaction-id ID | --call-id ID) ACTION
whaleport respond [SESSION] --stdin
whaleport preferences [--set [--content TEXT] [--expected-version VER] | --clear --expected-version VER]
whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http
whaleport mcp [--profile NAME]
```

## Global options and built-in commands

| Option / command | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `--profile <NAME>` (or `--profile=<NAME>`) | No | Letters, digits, `.`, `_`, `-` | Sole running instance | May appear before or after the subcommand. Required when multiple instances run; never falls back to another instance. |
| `--help` / `-h` / `help` | — | Built-in | — | Print CLI help text. |
| `--version` | — | Built-in | — | Print the CLI version. |
| `install <component>` | — | `cli` \| `whaleport-cli` \| `whaleport-mcp` \| `whaleport-http` | — | Installs one component at a time. Existing Skill links pointing to the right source are reused; conflicting targets are left untouched. |
| `mcp [--profile NAME]` | — | Built-in | — | Start the [MCP stdio server](MCP.en.md#stdio). Copy the client config again if DSH or the plugin directory moves. |

## Operations and full parameter tables

All 15 underlying operations (exposed as 14 CLI subcommands, where `preferences` covers both reading and `setPreferences` writes/clears) print JSON to `stdout`.

### Discovery: `workspaces` / `models` / `permissions` / `sessions`

#### `workspaces`

No parameters. Returns the registered DSH workspaces array, one item per workspace:

| Field | Description |
| --- | --- |
| `workspaceId` | Workspace ID (previously `id`). |
| `workspaceTitle` | Workspace title (previously `title`). |
| `workspacePath` | Physical path of the workspace main directory (previously `path`). |
| `workspaceAdditionalDirectories` | String array of additional directories; always returned on DSH 0.4 (host provides `defaultEnvironmentId` and `environments.get`), `[]` when there are none, main directory removed and deduplicated by first occurrence; omitted on DSH 0.3. |
| `sessionCount` | Number of unarchived sessions (excluding `archivedSessionIds`). |

#### `models`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `--provider ID` | No | Non-empty string | All providers | Filter models and supported reasoning efforts to one provider. |

#### `permissions`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | No | Positional (top-level session ID) | — | Omit to list available presets only; pass to also read `current.preset` (`sandbox` and `approval` for known non-custom presets). A preset with `requiresConfirmation: true` needs the user's risk confirmation before you select it. Responses also include `preferencesVersion` (logical version, `null` when unset/empty) or `preferencesError` on read failure (discard any cached preferences when present). |

#### `preferences`

Reads the shared plain-Markdown dispatch preferences (`~/.dsh/whaleport/preferences.md`) and returns `{ content, version, editable, profile }`. `version` is `null` when missing, empty, or whitespace-only. Do not pass write flags when reading.

#### `setPreferences`

The CLI invokes `setPreferences` through `whaleport preferences --set` or `whaleport preferences --clear` (requires enabling the per-instance external-edit toggle in WhalePort settings, default off). Preferences are free-form text interpreted by calling agents rather than enforced server-side or injected into downstream prompts.

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `--set` | One of two | Boolean flag | — | Save preferences; mutually exclusive with `--clear`; rejects blank content to prevent accidental clears from empty stdin. |
| `--clear` | One of two | Boolean flag | — | Clear preferences; mutually exclusive with `--set` and `--content`; requires explicit `--expected-version`. |
| `--content TEXT` | No | String | stdin | Full Markdown content (max 16 KiB UTF-8; strips leading BOM and normalizes CRLF on read/write). |
| `--expected-version VER` | Required for `--clear` | 16-char lowercase hex | `null` when omitted on `--set` | Current logical version; rejected on mismatch. |

#### `sessions`

Lists recent top-level, unarchived sessions of one instance by last activity without activating cold ones. Each item has `sessionId`, `title`, `cwd`, `workspaceId` when assigned to a registered workspace, `running` (the host's root boolean, not the aggregated `status`), `updatedAt`, plus `interactionMode` / `autoHandoff` while held in memory and `permission` when mounted. Subagent, side, and archived sessions are excluded.

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `--cwd DIR` | No | Path string | Unfiltered | Relative paths resolve to absolute and must equal the session workspace path; exclusive with `--workspace-id`. |
| `--workspace-id ID` | No | Non-empty string | Unfiltered | Filter by an exact workspace ID from `workspaces`; exclusive with `--cwd`. Unknown IDs error with `Unknown DSH workspaceId.`. |
| `--query TEXT` | No | Non-empty string | Unfiltered | Case-insensitive substring match against session titles. |
| `--limit N` | No | Integer `1`–`100` | `20` | Maximum number of sessions to return. |

### Dispatch and follow-up: `dispatch` / `resume`

#### `dispatch`

Creates a new top-level session and submits the task asynchronously. The receipt includes `profile` (the instance that actually took the request) plus `interactionMode`, `autoHandoff`, `permission`, and the `workspaceId` used for this dispatch. Reopen the session later with `status` using that `profile` and `sessionId`.

`--cwd` and `--workspace-id` are mutually exclusive. When both are omitted, the CLI defaults `--cwd` to the current directory; passing `--workspace-id` alone never fills in `cwd`; passing both errors with `Specify exactly one of cwd and workspaceId.`.

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `--model PROVIDER/MODEL` | Yes | Non-empty string | — | Full `provider/model` route returned by `models`. |
| `--cwd DIR` | One of two | Path string | Current directory unless `--workspace-id` is passed | Relative paths resolve to absolute and then to their physical path. When exactly one workspace uses that path as its main directory (`main-exact`), dispatch proceeds directly—even if a parent workspace exists. Otherwise dispatch is rejected without creating a session, and candidates are recalled in full by four-tier priority: `main-exact` → `additional-exact` (exact additional directory) → `main-ancestor` (main-directory ancestor) → `additional-ancestor` (additional-directory ancestor); ancestors sort nearest first, peers keep registry order, and each workspace keeps only its highest-ranked hit. The error carries `workspaces` candidates—pick the right one and retry with `--workspace-id`. When nothing covers the path (0 workspaces) or the path is not an absolute existing directory, the error carries no candidates. Match the caller's current workspace rather than falling back to a shared parent workspace. |
| `--workspace-id ID` | One of two | Non-empty string | — | Use this exact workspace ID from `workspaces` instead; exclusive with `--cwd`. An unknown ID errors with `Unknown DSH workspaceId.`. |
| `--effort ID` | No | Non-empty string | Model default | Must be supported by `--model`. |
| `--permission PRESET` | No | `options[].value` from `permissions` | Host default | Cannot set `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. Pass `read-only` explicitly for read-only reviews. |
| `--title TEXT` | No | Non-empty string | Auto summary | Pins the title and disables automatic summaries; up to 80 UTF-8 bytes including prefix. Receipt includes `title` and `titleTruncated`. |
| `--client NAME` | Conditional | Non-empty string | — | Prefix defaults to `[WPort]` in fixed order WPort → Client → Method. Required when the Client prefix is enabled. With all three selected, `--client Codex` produces `[WPort][Codex][CLI]`. |
| `--interaction-mode` | No | `whaleport` \| `desktop` | `whaleport` | Routes future approvals and questions; `desktop` means the DSH interface for this instance. |
| `--auto-handoff` / `--no-auto-handoff` | No | Boolean flags (mutually exclusive) | `--auto-handoff` | Hands an unclaimed `whaleport` interaction to the DSH interface for this instance after 60 seconds. Only a `wait` returning that interaction stops the timer; `status`, `result`, `sessions`, and `progress` stay read-only. Pass `--no-auto-handoff` when only the main agent may handle interactions. |
| `--prompt TEXT` | Conditional | UTF-8 string | Read from `stdin` | Omit to pass task text via pipe or here-document. Errors if omitted and `stdin` is a TTY, or if `stdin` exceeds 1 MiB (before sending a request). |
| `--wait` | No | Boolean flag | `false` | Writes receipt to `stderr`, then waits and writes result to `stdout`. |
| `--timeout-ms MS` | No | Integer `1`–`86,400,000` | `30,000` | Requires `--wait`; up to 24 hours total, mutually exclusive with `--until-done`. The CLI waits up to 240 seconds per slice and continues automatically (HTTP and MCP keep a 30-minute limit per request). |
| `--until-done` | No | Boolean flag | `false` | Requires `--wait`; mutually exclusive with `--timeout-ms`. Waits without time limit until the session settles, needs input, or reports a runtime error. |

#### `resume`

Appends a message to an idle, unarchived top-level session (or pass `--steer` to inject a correction into a running session) and returns a receipt (also carrying `profile`).

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Target session ID. |
| `--model PROVIDER/MODEL` | No | Non-empty string | Current session model | Explicit route from `models`. |
| `--effort ID` | No | Non-empty string | Model default / current | Requires `--model` when provided. |
| `--permission PRESET` | No | `options[].value` from `permissions` | Unchanged | Cannot set `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. Check `current.preset` with `whaleport permissions SESSION`. |
| `--title TEXT` | No | Non-empty string | Unchanged | Pins the title and disables automatic summaries; up to 80 UTF-8 bytes including prefix. |
| `--client NAME` | Conditional | Non-empty string | — | Required when the Client prefix is enabled and `--title` is explicitly passed; optional on plain `resume`. |
| `--interaction-mode` | No | `whaleport` \| `desktop` | Keep in-memory route | Lost after plugin reload; pass again when it matters. |
| `--auto-handoff` / `--no-auto-handoff` | No | Boolean flags (mutually exclusive) | Keep old value | Explicit flag overrides the previous value. |
| `--steer` | No | Boolean flag | `false` | Maps to `mode: "steer"`; lets you inject a correction into a `running` session (including while sibling subagents run). `input-required` and root-session retrying states are still rejected (subagent retries do not block steering). |
| `--prompt TEXT` | Conditional | UTF-8 string | Read from `stdin` | Omit to read from `stdin`. Errors if omitted and `stdin` is a TTY, or if `stdin` exceeds 1 MiB (before sending a request). |
| `--wait` | No | Boolean flag | `false` | Prints receipt on `stderr`, then waits and prints result on `stdout`. |
| `--timeout-ms MS` | No | Integer `1`–`86,400,000` | `30,000` | Requires `--wait`; mutually exclusive with `--until-done`. |
| `--until-done` | No | Boolean flag | `false` | Requires `--wait`; mutually exclusive with `--timeout-ms`. |

### Runtime control: `configure` / `stop`

#### `configure`

Changes the permission, interaction routing, auto-handoff, model, or reasoning effort of a top-level session while it runs. **Pass at least one option besides `SESSION`.**

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Target top-level session. |
| `--permission PRESET` | At least one | `options[].value` from `permissions` | Unchanged | Cannot set `custom`, and never exceed the caller session's own permission; a preset with `requiresConfirmation: true` needs the user's risk confirmation first. Never approves a pending request: re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). Persists with the DSH root session only. |
| `--interaction-mode` | At least one | `whaleport` \| `desktop` | Unchanged | Memory only. Switching to `desktop` hands every WhalePort-held pending item of that session to the DSH interface for this instance once, regardless of `autoHandoff`, and returns `handedOffCount`. Switching back only takes over new interactions. |
| `--auto-handoff` / `--no-auto-handoff` | At least one | Boolean flags (mutually exclusive) | Keep old value | Memory only; resets on plugin reload. |
| `--model PROVIDER/MODEL` | At least one | Non-empty string | Unchanged | Full `provider/model` from `models`; `--model` alone falls back to that model's default effort. |
| `--effort LEVEL` | At least one | Non-empty string | Unchanged; model default when changing model | Must be supported by the target or current model; `--effort` alone keeps the session's current model (errors when none is recorded). |

Execution order: validate the preset and model route first (any failure short-circuits without touching permission, interaction mode, auto-handoff, or pending items) → apply permission (failure stops at once) → write root session `model/selection` (never the global default) → update interaction mode and auto-handoff → if switching to `desktop`, hand off pending items once. The receipt's `selection` is the choice recorded for the session: it applies to the next step while running or waiting for input, and to the next `resume` when idle, without interrupting the running request or a same-step retry (to switch models during a retry, still `stop` then `resume`).

#### `stop`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Missing sessions error; subagent and side session IDs are rejected. |
| `--agent CHILD_ID` | No | Non-empty string | Omitted (whole tree) | Interrupts only that subagent in this session tree without stopping the root turn or sibling subagents; errors if outside the tree or unreadable. For `external` subagents this is best-effort based on tree-level `occupiedSlots > 0`. |

Cancels the active root turn (keeping queued messages) and by default sends a user interrupt to active descendant subagents (nested included). Pass `--agent CHILD_ID` to interrupt only that subagent without cancelling the root turn or sibling subagents. Does not stop workflows or subagents still starting. Returns `accepted: true` when the root cancel or at least one subagent interrupt was admitted (with optional `stoppedChildren` listing interrupted subagent IDs), or `accepted: false` with `alreadyIdle: true` when both the root turn and active subagents were idle or unloaded. Because cancellation and interrupts converge asynchronously, both include the latest aggregated snapshot; check `status`, `activeChildren`, and `occupiedSlots` before reporting everything stopped. Because queued messages are kept, a new turn may already have started after a cancel, so never resend `stop` blindly after a lost receipt.

### Monitoring and results: `status` / `progress` / `wait` / `result`

#### `status`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Read-only snapshot; never claims interactions or cancels the 60-second timer. |

#### `progress`

Reads the latest persisted step summaries of the top-level session (or of one subagent named by `--agent`) without claiming interactions, cancelling the 60-second handoff timer, or activating cold sessions.

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Target top-level session. |
| `--limit N` | No | Integer `1`–`50` | `10` | Maximum number of steps to return. |
| `--agent CHILD_ID` | No | Non-empty string | Root session | Must belong to this root's tree (take it from `activeSubagents`). `external` agents without a local log, unreadable catalogs, and IDs outside the tree error. |
| `--since-cursor N` | No | Non-negative integer | Unfiltered | Returns only steps after an earlier `cursor`, within the recent window only. |

Returns `sessionId`, `agentId`, `cursor`, `lastActivityAt` (omitted when empty), `steps`, and `truncated`; only a root query adds `activeSubagents` (omitted when none), each with `agentId`, optional `name` and `label`, `mode`, and `state` (`running` or `waiting-input`). Finished subagents are omitted, and running `external` agents never appear because they have no local Session (watch `occupiedSlots` in `status` for them). Each text is clipped to 300 characters and the list to 16 KB by dropping oldest steps; `truncated: true` reports clipping, a cut beyond `--limit`, or a window that could not reach back to `--since-cursor` (gap-free event consumption is not promised). Events land per step, so a long thought or pending command shows as no new step rather than partial output.

Step types: `turn-start`, `assistant` (`text`), `tool-call` (`tool`, `summary`), `tool-result` (`tool`, or `callId` when its call lies outside the window; `isError`, `summary`), `job` (`kind`, `status`, `summary`), `retry` (`retry`, optional `errorCode` and `summary`), and `turn-end` (`reason`, optional `summary`).

#### `wait`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Only a `wait` returning `input-required` with that `interactionId` claims the interaction and stops the 60-second timer. |
| `--timeout-ms MS` | No | Integer `1`–`86,400,000` | `30,000` | Total wait budget (up to 24 hours); mutually exclusive with `--until-done`. The CLI waits up to 240 seconds per slice and continues automatically. |
| `--until-done` | No | Boolean flag | `false` | Waits without time limit until the session settles, needs input, or reports a runtime error; mutually exclusive with `--timeout-ms`. |

<details>
<summary>View CLI long-wait and timeout slicing flow</summary>

```mermaid
flowchart TD
    A["Start waiting"] --> B["Send single wait<br/>(up to 240s slice)"]
    B --> C{"Slice timeout only?"}
    C -->|"No"| D["Return result, input, or error"]
    C -->|"Yes"| E{"--until-done set<br/>or budget left?"}
    E -->|"Yes"| B
    E -->|"No"| F["Return timeout"]
```

</details>

#### `result`

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Yes | Positional (top-level session ID) | — | Read-only; same as `status`, including `reply` when available. |

### Interactions: `respond`

On `input-required`, inspect `pendingDetails` and use the root session ID. For `desktop` items, inspect and respond in the DSH interface for this instance. Verify `toolName` and `toolArgumentsPreview`: decide directly within the caller session's own permission and task scope, and escalate to the user whenever a request exceeds caller permissions. Check `settled` and continue with `wait`.

| Option | Required | Type / values | Default | Notes & constraints |
| --- | --- | --- | --- | --- |
| `SESSION` | Conditional | Positional (`rootSessionId`) | — | Optional with `--stdin` when the JSON provides `sessionId`; if both are supplied, they must match. |
| `--interaction-id ID` | One of two | Non-empty string | — | For `source: "whaleport"`; mutually exclusive with `--call-id`. |
| `--call-id ID` | One of two | Non-empty string | — | Only for `source: "continued"` background questions; cannot combine with `--decision`, `--cancel`, or `--handoff-to-desktop`. |
| `--decision` | One action | `allow-once` \| `reject` \| `cancel` | — | Tool approval decision; never allow actions exceeding the caller session's own permission. |
| `--approve` | One action | Boolean flag | — | Approve one plan or permission question (never approve a permission upgrade exceeding the caller session's own permission); mutually exclusive with `--reject-plan`. |
| `--reject-plan` | One action | Boolean flag | — | Decline one plan or permission question; mutually exclusive with `--approve`. |
| `--feedback TEXT` | No | Non-empty string | — | Only for feedback when declining a plan; requires `--reject-plan`. Permission questions do not accept feedback text. |
| `--selected LABEL` | One action | String (repeatable) | — | One or more unique exact labels for a single question; may combine with `--custom`. |
| `--custom TEXT` | One action | Non-empty string | — | Free-text answer for a single question; may combine with `--selected`. |
| `--answers-json JSON` | One action | JSON array string | — | Array of answers covering each question `id` once. |
| `--cancel` | One action | Boolean flag | — | Cancel a blocking question. |
| `--handoff-to-desktop` | One action | Boolean flag | — | Transfer this interaction to the DSH interface for this instance once. |
| `--stdin` | No | Boolean flag | `false` | Merge a JSON object from `stdin`, overriding matching options; errors if `stdin` is a TTY or exceeds 1 MiB (before sending a request). |

## Common examples

```sh
whaleport respond SESSION --interaction-id ID --decision reject
whaleport respond SESSION --interaction-id ID --reject-plan --feedback 'Revise scope'
whaleport respond SESSION --interaction-id ID --selected A --selected B
whaleport respond SESSION --call-id CALL --custom 'Use UTF-8'
whaleport respond SESSION --interaction-id ID --handoff-to-desktop
whaleport respond SESSION --interaction-id ID --stdin <<'JSON'
{"answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"Line 1\nLine 2"}]}
JSON

whaleport sessions --cwd "$PWD" --query review --limit 10
whaleport configure "$sid" --interaction-mode whaleport --no-auto-handoff
whaleport configure "$sid" --permission workspace-write
whaleport configure "$sid" --model zai-coding-cn/glm-5.4 --effort high
whaleport progress "$sid" --limit 20
whaleport progress "$sid" --agent CHILD_ID --since-cursor 354
whaleport stop "$sid"
```

## Errors and retry periods

`status`, `wait`, and `result` pass DSH error text and fields through unchanged: a terminal failure of the ended root turn arrives in `error` (`message`, `code`, `status`, `providerRetryAfterMs`, `requestId`, `offloadImages`, each optional); host retries or subagent failures while the root keeps running arrive in the `runtimeErrors` array (`sessionId`, `isSubagent`, `retrying`, plus `retryId`, `retry`, `maxRetries`, `delayMs`, and `provider` while retrying). HTTP 429 alone does not prove quota exhaustion; judge from the text. Once quota exhaustion is confirmed, tell the user the affected session, model, and state at once and ask what to do next, keeping the session. Until the user decides, do not retry, switch model, provider, or account, lower reasoning effort, dispatch again, or take over the work. While the host is still retrying (`retrying: true`), never `resume`; to pause, only `stop`; only when the user explicitly asks to continue with another model, `stop` first, confirm the session is reusable, then `resume`.

## Script exit codes

All API commands write JSON to `stdout`. `dispatch` and `resume` return immediately by default; with `--wait`, the receipt goes to `stderr` first and the wait result goes to `stdout`. See the [HTTP API guide](HTTP-API.en.md) for response fields.

| Exit code | Meaning and action |
| --- | --- |
| `0` | Request succeeded with no actionable errors (such as `accepted`, or `running` / `completed` with empty `runtimeErrors`). Still inspect `status` in the JSON. |
| `1` | Invalid arguments, stopped service, or connection error. Check `stderr`. If interrupted mid-send, check DSH before retrying. When a `dispatch` workspace match is rejected, the first `stderr` line reads `whaleport: <error>` and, when candidates exist, the second line prints a compact JSON candidate array `[...]`; choose the right workspace by its `workspaceId`, `match`, `matchedDirectory`, and `sessionCount`, then retry with `--workspace-id`. |
| `2` | `status`, `result`, `wait`, or `--wait` (as well as snapshots returned by `stop` or `configure`) returned `status` of `failed`, `unknown`, `timeout`, or `input-required`, or returned a non-empty `runtimeErrors` regardless of `status` (for example, the root turn `completed` while a subagent failed). Read `status` and the error fields from `stdout` and handle accordingly. |

## Install paths and platform notes

Settings abbreviates your home directory as `~` on macOS and `%USERPROFILE%` on Windows (hover over a path to see it in full). Clients that read `.agents/skills` share the same Skill links. If a client lacks shared directory support, **Copy instructions for AI** instructs the assistant to list available paths and ask you before installing.

| Component | macOS | Windows |
| --- | --- | --- |
| CLI | `~/.local/bin/whaleport` | `%USERPROFILE%\.local\bin\whaleport.cmd` |
| CLI Skill | `~/.agents/skills/whaleport-cli` | `%USERPROFILE%\.agents\skills\whaleport-cli` |
| MCP Skill | `~/.agents/skills/whaleport-mcp` | `%USERPROFILE%\.agents\skills\whaleport-mcp` |
| HTTP API Skill | `~/.agents/skills/whaleport-http` | `%USERPROFILE%\.agents\skills\whaleport-http` |

- All profiles share a **managed launcher** that runs `bin/whaleport.mjs` with Node.js. Desktop uses its bundled runtime. Web falls back to the Node.js executable running the server when the bundled runtime is unavailable. For non-ASCII paths on Windows, the launcher switches to code page 65001 and restores the original code page before exiting.
- When WhalePort loads, it **upgrades older managed launchers** and keeps valid Node.js and CLI paths. If either path is missing, it uses the current profile’s paths. Loading the plugin does not install a missing CLI. Uninstalling the CLI removes only marked launchers.
- On **Windows**, the installer tries to add `%USERPROFILE%\.local\bin` to your user `PATH` for new terminals. Uninstalling removes that entry only if the directory is empty. On macOS, installation and removal leave your shell configuration and `PATH` unchanged.
- All profiles share **Skill links**. WhalePort uses symlinks on macOS and directory junctions on Windows, pointing directly to the Skill folders inside the plugin. Clicking **Copy install command** on a Skill row in Settings generates that platform's native symlink or junction command directly.
- **Windows PowerShell quoting**: PowerShell can strip embedded quotes when passing arguments to a `.cmd` file. Use `--prompt` for simple text only; to preserve quotes, newlines, or special characters, save the prompt as UTF-8 without a BOM in `task.txt` and redirect via `cmd.exe` from the registered workspace root (works for `resume` too):

```powershell
cmd.exe /d /c 'whaleport dispatch --model zai-coding-cn/glm-5.4 --permission read-only --title Review < task.txt'
```
