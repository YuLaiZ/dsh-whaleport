# <img src="icon.png" alt="" width="36" height="36" align="absmiddle"> DSH WhalePort

[![npm version](https://img.shields.io/npm/v/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![npm downloads](https://img.shields.io/npm/dm/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[简体中文](./README.md) · English · [GitHub](https://github.com/YuLaiZ/dsh-whaleport)

![Three agents give Whale-chan more coding tasks at the dock](assets/whaleport.webp)

**WhalePort is open for business!** Let Codex, Claude Code, OpenCode, or local scripts hand off coding, review, and debugging jobs to your local DeepSeek Harness (DSH Desktop or DSH Web) anytime.

Pick a workspace, model, and reasoning effort, and Whale-chan spins up a separate background session to get the job done **without hijacking your active chat**. Keep the returned `sessionId` handy to check progress, rule on approvals, collect the final reply, or send the next follow-up.

---

## Highlights

- **Isolated background sessions, zero window hijacking**: Every dispatch starts a dedicated top-level session in DSH (and DSH sessions can even self-delegate via the CLI) without interrupting your active chat, waiting until subagents and background workflows wrap up.
- **Three parallel lanes, 9 operations**: Connect over CLI, MCP (stdio or Streamable HTTP), or local HTTP API through one shared contract covering workspace/model/permission lookup, dispatch, resume, approval responses, status checks, and sliced long waits up to 30 minutes.
- **Scoped permissions & exclusive gating**: Apply per-session permission presets (`read-only`, `workspace-write`, etc.) **without polluting** DSH's global default for manual chats. Approvals and questions route to WhalePort with argument previews and can be handed off one-way to the DSH interface for that instance. Stopping the service hands pending prompts back to that interface while running tasks keep going.
- **Ordered title prefixes, clear at a glance**: Combine `WPort → Client → Method` tags (such as `[WPort][Codex][CLI] Check logs`), auto-prefix generated titles when omitted, and validate `client` upfront when the Client tag is on so you never leave behind blank sessions.
- **Zero extra runtime + 3 companion Skills**: Runs on DSH's own Node.js—no separate runtime setup. Install the managed CLI and the `whaleport-cli`, `whaleport-mcp`, and `whaleport-http` Skills in one click from Settings (read-only by default, with three-tier approval discipline), or copy an AI-assisted setup prompt straight to your assistant.

---

## Install

- **Option 1: Plugin Marketplace ([dsh-market](https://github.com/dsh-market/dsh-market))** — If you have `dsh-market` installed, open **Plugin Marketplace** in the DSH sidebar, search for **`WhalePort`** or **`dsh-whaleport`**, and click install and enable.
- **Option 2: Manual install (npm)** — In DSH, go to **Plugins → Add Plugin → Install Third-Party Plugin** and enter:

```text
@yulaiz/dsh-whaleport
```

Click **Enable Now** and reload when prompted. Keep DSH running and open **WhalePort** in Settings to start taking jobs—pick the connection lane you like, set it up right there, and install its companion Skill alongside it.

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

- **Command line (CLI)** (Recommended): Dispatch jobs, check progress, and pull results straight from your terminal with `whaleport`. Add the [CLI Skill](./skills/whaleport-cli/SKILL.md) if you want other AI assistants to drive DSH via CLI too.
- **MCP**: Built for MCP-native clients like Claude Code, Cursor, and Codex. Supports stdio (recommended—no manual token setup, supports AI-assisted setup) and Streamable HTTP, plus an optional [MCP Skill](./skills/whaleport-mcp/SKILL.md).
- **HTTP API**: Ready for local scripts or your own tools. Settings gives you the base URL, a copy-ready `curl` snippet, and the full operation list, along with an optional [HTTP API Skill](./skills/whaleport-http/SKILL.md).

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

Grab the returned `sessionId` and plug it in for `SESSION` below to check progress, wait for completion, read the reply, or keep the thread going:

```sh
whaleport status SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport result SESSION
whaleport resume SESSION --permission read-only --prompt 'Review the latest changes.' --wait
```

`dispatch` and `resume` return as soon as the job is queued. Add `--wait` to print the receipt on `stderr` and the final result on `stdout`. A wait timeout never cancels the background run—just call `wait` again with the same `sessionId`.

<details>
<summary>Expand to view a live background dispatch session ([WPort] prefix & read-only mode)</summary>

![Live background dispatch session in DSH with [WPort] title prefix and read-only permission](docs/images/dispatch-in-action.png)

</details>

---

## Permissions, titles, and interactions

- **Permissions**: List presets with `permissions`, or pass a session ID to check its active preset. When `permission` is omitted, new sessions inherit DSH's current presets and permissions. All three Skills default to `read-only` and reserve `workspace-write` for explicitly authorized edits.
- **Title prefixes**: **Title prefix** starts with **WPort** selected and lets you combine `WPort → Client → Method`; clearing the last tag turns prefixes off and restores your selection when re-enabled. Explicit `title` values allow up to 80 UTF-8 bytes including the prefix.
- **Approvals & questions**: `dispatch` defaults to `interactionMode: whaleport` (or pass `desktop`). On `input-required`, inspect `pendingDetails` and verify authorization before calling `respond` to decide or hand off to the DSH interface for that instance. Non-blocking `continued` background questions never block reading completed replies or resuming an idle session.
- **MCP & HTTP API**: Under **MCP**, use stdio with **Copy instructions for AI** or **Copy configuration**, or switch to Streamable HTTP to copy a ready-to-paste config with the live URL and token; for HTTP API, send JSON `POST` requests with a Bearer Token to `/v1/<operation>`.

## Guides

[CLI guide](./docs/CLI.en.md) · [MCP guide](./docs/MCP.en.md) · [HTTP API guide](./docs/HTTP-API.en.md) · [Development](./docs/DEVELOPMENT.en.md) · [Changelog](./CHANGELOG.md)

## Artwork

The WhalePort icon and banner are new fan illustrations inspired by the community character Whale-chan, [DeepSeek Whale-chan](https://github.com/Neko3000/deepseek-whalechan) and [Whale-chan Quips](https://github.com/YuLaiZ/dsh-quip). Thanks to ZipZipPipe, 上善无形, and the community. This is an unofficial project. See the [character credits and usage notes](https://github.com/Neko3000/deepseek-whalechan#-character-ip--fanwork-copyright-attribution) before redistributing the artwork or using it commercially.
