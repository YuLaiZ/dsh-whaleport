# <img src="icon.png" alt="" width="36" height="36" align="absmiddle"> DSH WhalePort

[![npm version](https://img.shields.io/npm/v/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![npm downloads](https://img.shields.io/npm/dm/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[简体中文](./README.md) · English · [GitHub](https://github.com/YuLaiZ/dsh-whaleport)

![Three agents give Whale-chan more coding tasks at the dock](assets/whaleport.webp)

> "Hey, one at a time! The great Whale-chan only has two hands!!!"

**Why are Codex and Claude Code working overtime while Whale-chan gets to slack off?**

WhalePort is open for business! Codex wants code written, Claude Code needs a review, and OpenCode just dropped off another bug. **Why wait in line? Send them all over!**

Multiple AI assistants and local scripts can send jobs to DeepSeek Harness (DSH Desktop or Web) on your machine at the same time via the CLI, HTTP API, or MCP. Pick a workspace, model, and reasoning effort for each job. **Whale-chan runs each one in its own background session without interrupting your chat.**

Use each job’s `sessionId` to check progress, handle approvals, and collect results. Still more to do? Pick up where you left off in the same session.

Three companion Agent Skills teach your other AI assistants how to boss Whale-chan around.

---

## Highlights

- **One whale, several jobs.** One assistant can send several jobs in parallel, or multiple assistants can put Whale-chan to work at the same time. Each task gets its own top-level DSH session, so you can track progress, handle approvals, and collect results separately. Whale-chan waits for subagents and background workflows to finish before handing in the result. It can even use the CLI to call in a helper.
- **Three ways in, fifteen operations.** Use the CLI, MCP (stdio or Streamable HTTP), and the local HTTP API side by side. Each lets you list workspaces (with their additional directories and unarchived session counts), models, permissions (including `preferencesVersion` / `preferencesError`), and sessions, dispatch and resume tasks (dispatch matches the caller’s current workspace exactly; when several workspaces share that main directory or none uses the path as its main directory, it fails without creating a session and returns ranked candidates to retry with `workspaceId`), change settings at runtime (including the model and reasoning effort), stop a turn, answer approvals and questions, check aggregated status with `status` or the latest steps with `progress`, wait, fetch results, and read or update shared dispatch preferences (`preferences` / `setPreferences`, plain Markdown up to 16 KiB, with a per-instance external-edit toggle defaulting to off; preferences are natural language interpreted by the calling agent and are never injected into downstream prompts or enforced server-side). For longer jobs, wait in slices: HTTP and MCP cap each request at 30 minutes, while the CLI waits up to 24 hours or uses `--until-done`.
- **Your job, your ground rules.** Pick a permission preset such as `read-only` or `workspace-write` for each session without changing the default for chats you start manually. WhalePort handles approvals and questions by default and lets you preview tool arguments before approving. You can hand control back to that DSH instance’s interface at any time; an unclaimed request also hands off after 60 seconds (switchable per session), and host error text and fields pass through unchanged. The handoff is one-way. Stopping WhalePort returns pending requests to DSH while tasks keep running.
- **Who sent this one?** Combine title tags in the fixed order `WPort → Client → Method`, as in `[WPort][Codex][CLI] Check logs`. Leave the title blank and WhalePort adds the tags once DSH generates a summary. With Client selected, WhalePort checks for a short `client` name before creating a session so a missing name won’t leave an empty chat behind.
- **Teach an AI to fish.** Install the managed CLI and the three Skills (`whaleport-cli`, `whaleport-mcp`, and `whaleport-http`) individually in Settings, or click “Copy instructions for AI” to have your assistant do it. The CLI uses DSH’s own Node.js runtime. All three Skills default to the lowest sufficient preset (such as read-only) and follow a three-tier approval policy capped by the caller session's own permission.

**[CLI guide](./docs/CLI.en.md) · [HTTP API reference](./docs/HTTP-API.en.md) · [MCP tool reference](./docs/MCP.en.md) · [Development](./docs/DEVELOPMENT.en.md) · [Changelog](./CHANGELOG.md)**

---

## Install

- **Option 1: Plugin Marketplace ([dsh-market](https://github.com/dsh-market/dsh-market))** — If you have `dsh-market` installed, open **Plugin Marketplace** in the DSH sidebar, search for **`WhalePort`** or **`dsh-whaleport`**, and click install and enable.
- **Option 2: Manual install (npm)** — In DSH, go to **Plugins → Add Plugin → Install Third-Party Plugin** and enter:

```text
@yulaiz/dsh-whaleport
```

Click **Enable Now** and reload when prompted. Keep DSH running and open **Plugins → WhalePort → Settings** to start taking jobs—pick the connection lane you like, set it up right there, and install its companion Skill alongside it.

---

## Choose an instance

Run Desktop alone, Web alone, or both side by side—just enable WhalePort in each host you use. Desktop runs on its bundled Node.js, while Web falls back to the server's Node.js executable when the bundled runtime isn't present. The managed CLI launcher and the three Skills are shared globally, so uninstalling them from one host removes them for all profiles.

Each profile keeps its own connection file under `~/.dsh/whaleport/` without stepping on the others: Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and custom profiles use `connection.<profile>.json` (picking a free port on first start).

MCP stdio configs copied from Settings are pinned to the current instance. When `--profile` is omitted, the CLI and MCP stdio connect automatically if only one instance is running. If multiple instances are live at once, they never guess—they fail fast, list the running names, and ask for `--profile <name>`. An explicit `--profile` stays pinned and never silently falls back to another instance.

![WhalePort settings overview: service status and title prefixes](docs/images/settings-overview.png)

```sh
whaleport --profile desktop workspaces
whaleport mcp --profile web
```

## Three connection lanes

Under **Connection methods**, three lanes sit side by side—use whichever fits best, or keep all three open:

- **[Command line (CLI)](./docs/CLI.en.md)** (Recommended): Dispatch jobs, check progress, and pull results straight from your terminal with `whaleport`. Add the [CLI Skill](./skills/whaleport-cli/SKILL.md) if you want other AI assistants to drive DSH via CLI too.
- **[MCP](./docs/MCP.en.md)**: Built for MCP-native clients like Claude Code, Cursor, and Codex. Supports stdio (recommended—no manual token setup, supports AI-assisted setup) and Streamable HTTP, plus an optional [MCP Skill](./skills/whaleport-mcp/SKILL.md).
- **[HTTP API](./docs/HTTP-API.en.md)**: Ready for local scripts or your own tools. Settings gives you the base URL, a copy-ready `curl` snippet, and the full operation list, along with an optional [HTTP API Skill](./skills/whaleport-http/SKILL.md).

![CLI connection lane and CLI Skill](docs/images/lane-cli.png)

<details>
<summary>Expand to view the MCP connection lane</summary>

![MCP connection lane and MCP Skill](docs/images/lane-mcp.png)

</details>

<details>
<summary>Expand to view the HTTP API connection lane</summary>

![HTTP API connection lane and HTTP API Skill](docs/images/lane-http.png)

</details>

### Installation management & service control

- **Confirmed local changes**: The CLI and all three Skills show their exact standard install paths and ask for an inline confirmation before installing or uninstalling. Expand **Other installation methods** for manual commands or AI setup prompts. Uninstall the CLI and Skills in Settings before removing the plugin.
- **Localhost binding & token**: Binds strictly to `127.0.0.1` (Desktop defaults to `17431`, Web to `17432`; auto-start moves to a free port if busy, while manual port edits leave the active service untouched on conflict). CLI and MCP stdio pick up port changes automatically. Stopping the service lets active jobs finish and returns approvals and questions to the DSH interface for that instance.
- **Access security**: Any local process holding the access token can dispatch workspace tasks and answer approvals—only share it with trusted clients or scripts.

Settings UI and copied AI prompts automatically match the DSH interface language (Chinese / English). All three Skills are written in English and respond in your conversation language.

---

## Quick start with the CLI

The CLI runs directly on DSH's Node.js runtime. Scout your registered workspaces, permission presets, and available models first, swap in a model and effort you have enabled, and send your first job (see the [CLI guide](./docs/CLI.en.md) for PowerShell usage and exit codes):

```sh
whaleport workspaces
whaleport permissions
whaleport models
whaleport dispatch --cwd "$PWD" --model deepseek-account/deepseek-flash --effort high --permission read-only --title "Test review" <<'TASK'
Review the current project without modifying it.
Include file locations and verification suggestions.
TASK
```

*(If the **Client** title prefix is enabled in Settings, also pass `--client <name>` on `dispatch` or on `resume` with `--title`.)*

Save `sessionId` and `profile` from the receipt, then replace `SESSION` below with that `sessionId` as needed (pass `--profile <name>` when multiple instances are running):

**Inspect and wait on an existing task**

```sh
whaleport status SESSION
whaleport progress SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport result SESSION
```

**Continue the same session**

```sh
whaleport resume SESSION --permission read-only --prompt 'Review the latest changes.' --wait
```

**Other on-demand commands**

| Action | Example |
| --- | --- |
| Locate a session | `whaleport sessions --limit 10` |
| Change runtime settings | `whaleport configure SESSION --interaction-mode desktop` |
| Cancel the active turn and subagents | `whaleport stop SESSION [--agent CHILD_ID]` |

`dispatch` and `resume` return as soon as the job is queued. Add `--wait` to print the receipt on `stderr` and the final result on `stdout`. A wait timeout never cancels the background run—just call `wait` again with the same `sessionId`. For multi-hour jobs, pass `--timeout-ms` up to 24 hours or `--until-done` (HTTP and MCP still cap each request at 30 minutes).

<details>
<summary>Expand to view a live background dispatch session ([WPort] prefix & read-only mode)</summary>

![Live background dispatch session in DSH with [WPort] title prefix and read-only permission](docs/images/dispatch-in-action.png)

</details>

---

## Permissions, titles, and interactions

- **Permissions**: List presets with `permissions`, or pass a session ID to check its active preset. When `permission` is omitted, new sessions inherit DSH's current presets and permissions. All three Skills cap DSH permissions and approvals at the caller session's own permission: dispatch with the lowest sufficient preset (such as `read-only`), let the caller approve or reject item by item within its own authority and task scope, and escalate to the user whenever a request exceeds caller permissions (including whether to raise the caller session's permission). A preset whose `permissions` option carries `requiresConfirmation: true` (such as the experimental `auto` mode) needs the user's risk confirmation before you select it.
- **Title prefixes**: **Title prefix** starts with **WPort** selected and lets you combine `WPort → Client → Method`; clearing the last tag turns prefixes off and restores your selection when re-enabled. Explicit `title` values allow up to 80 UTF-8 bytes including the prefix.
- **Approvals & questions**: `dispatch` defaults to `interactionMode: whaleport` (or pass `desktop`). On `input-required`, inspect `pendingDetails` and verify authorization before calling `respond` to decide or hand off to the DSH interface for that instance. Non-blocking `continued` background questions never block reading completed replies or resuming an idle session. In `whaleport` mode an unclaimed request hands off to the interface after 60 seconds (disable with `--no-auto-handoff` / `autoHandoff: false`); only `wait` claims it and stops the timer, while `status`, `result`, `sessions`, and `progress` stay read-only.
- **Runtime control & error passthrough**: Use `configure` to change permission, routing, or auto-handoff while a session runs, or to switch `model` / `effort` on the user's explicit decision (the receipt's `selection` is the choice recorded for the session: it applies to the next step, never interrupts the running request or a same-step retry, and leaves the global default alone). Use `progress` to read the latest steps, `cursor`, and active subagents in `activeSubagents` (running `external` agents have no local log and are not listed), `stop` to cancel the active turn and active subagents (pass `agentId` / `--agent` to interrupt only one drifting subagent, then use `resume` with `mode: steer` / `--steer` to redirect the running root session), and `sessions` to list top-level sessions lightly (filterable by `cwd` or `workspaceId`). DSH error text plus `code`, HTTP `status`, `providerRetryAfterMs`, and related fields pass through unchanged (terminal failures in `error`, runtime retries and subagent failures in `runtimeErrors`), so the caller judges the cause from the original text.
- **MCP & HTTP API**: Under **MCP**, use stdio with **Copy instructions for AI** or **Copy configuration**, or switch to Streamable HTTP to copy a ready-to-paste config with the live URL and token; for HTTP API, send JSON `POST` requests with a Bearer Token to `/v1/<operation>`.

## Dispatch preferences (optional)

If you do not want to repeat personal habits on every task—such as which model to default to, whether to wait for completion, or when to open a fresh review session—write a short plain-Markdown note under **Plugins → WhalePort → Settings → Dispatch preferences** (or edit `~/.dsh/whaleport/preferences.md` directly; shared across Desktop and Web, up to 16 KiB / about 5,400 CJK chars, preserved across plugin upgrades).

Plain natural language works best:

```markdown
- Default to zai-coding-cn/glm-5.4 (effort: max) when asked to delegate to DSH.
- Start a fresh session for independent reviews instead of reusing the coding session.
- Confirm delivery without waiting unless I explicitly ask you to follow up.
```

- **How it applies**: With a companion Skill installed, the calling agent checks `preferencesVersion` in `permissions` before scheduling and fetches `preferences` only when configured or changed (preferences are never injected into downstream prompts).
- **Boundaries & priority**: Natural-language preferences only guide WhalePort scheduling choices. They never grant extra permissions, auto-approvals, or override the caller session's authority, workspace checks, or your current-turn instructions. The server does not enforce natural-language rules directly.
- **Letting assistants edit preferences**: External writes are **off by default** per instance. Turn on **Allow external edits via this instance** in Settings to let assistants merge updates through `preferences` / `setPreferences` on your explicit request (when off, assistants tell you which instance toggle to enable and show the draft to paste).

## Task and session recovery lifecycle

Overview:

```mermaid
flowchart TD
    A["dispatch a task<br/>Save profile and sessionId"] --> B["DSH runs in background"]
    B --> C{"Check or wait"}
    C -->|"Running"| D["progress to inspect<br/>configure or stop as needed"]
    D --> B
    C -->|"Input required"| E["respond<br/>or handle in DSH UI"]
    E --> B
    C -->|"Completed"| F["result to read reply"]
    C -->|"Error"| G["Read error and decide next step"]
```

<details>
<summary>Expand to view: resuming an original session after client exit, compaction, or interruption</summary>

```mermaid
flowchart TD
    A["Reopen caller session"] --> B{"Receipt saved?"}
    B -->|"Yes"| C["Call status with profile + sessionId"]
    B -->|"No"| D["Locate session with sessions"]
    D --> C
    C --> E{"Current state"}
    E -->|"Running"| F["progress or wait"]
    E -->|"Input required"| G["Inspect pendingDetails"]
    E -->|"Completed"| H["Read reply with result"]
    E -->|"Failed"| I["Review error and ask user"]
    I -->|"Approved and idle"| J["resume original session"]
```

</details>

- See the sequence diagrams in the [HTTP API reference](./docs/HTTP-API.en.md#permissions-titles-and-routing) for routing and 60-second auto-handoff. With auto-handoff disabled, WhalePort keeps holding the request until answered, cancelled by the host, or released when the service stops.
- Never `resume` directly while the host is still retrying (`retrying: true`). To switch models immediately during a retry, `stop` first, confirm the session is idle and reusable, then `resume`.
- Terminal root errors persist in DSH session events and survive restarts. Runtime retries and some subagent errors live in plugin memory, clear once recovered, and reset on plugin reload.

## Artwork

The WhalePort icon and banner are new fan illustrations inspired by the community character Whale-chan, [DeepSeek Whale-chan](https://github.com/Neko3000/deepseek-whalechan) and [Whale-chan Quips](https://github.com/YuLaiZ/dsh-quip). Thanks to ZipZipPipe, 上善无形, and the community. This is an unofficial project. See the [character credits and usage notes](https://github.com/Neko3000/deepseek-whalechan#-character-ip--fanwork-copyright-attribution) before redistributing the artwork or using it commercially.
