# WhalePort CLI

[Home](../README.en.md) · [简体中文](CLI.md)

Send tasks straight to your local DSH from the terminal—dispatch work, track progress, read results, and send follow-ups with simple commands.

## Quick install and verification

1. Open DSH Settings → **WhalePort** and make sure **Service** shows **Running**.
2. Under **Command line (CLI)**, click **Install** and confirm (you can also install **CLI Skill** so AI assistants know how to use it).
3. Verify in your terminal:

```sh
whaleport --version
whaleport workspaces
```

- **If `whaleport` is not found**, open a new terminal on Windows. If the command still fails, check that your user `PATH` includes `%USERPROFILE%\.local\bin`. On macOS, add `~/.local/bin` to `PATH`. On either platform, you can use the full path shown in Settings.
- **Other installation methods**: Expand the collapsible section for **Manual install** (copy the command and run it yourself) or **AI install** (paste instructions to your assistant to install and verify). Click **Refresh** afterwards to update status.

## Choose an instance

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start).

Settings pins MCP stdio to the current instance. Without `--profile`, the CLI and MCP stdio automatically select the only running instance. With multiple instances they list the names and require `--profile <name>`. An explicit selection never falls back to another instance.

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
whaleport respond SESSION (--interaction-id ID | --call-id ID) ACTION
whaleport dispatch --model PROVIDER/MODEL [--cwd DIR] [--effort ID] [--effort-mode fixed|adaptive] [--fallback-effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--prompt TEXT] [--wait [--timeout-ms MS]]
whaleport resume SESSION [--model PROVIDER/MODEL [--effort ID]] [--effort-mode fixed|adaptive] [--fallback-effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--prompt TEXT] [--wait [--timeout-ms MS]]
whaleport status SESSION
whaleport result SESSION
whaleport wait SESSION [--timeout-ms MS]
whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http
whaleport mcp [--profile NAME]
```

- `--cwd` defaults to the current directory (relative paths are resolved to absolute) and must match a registered workspace root. The CLI does not search parent directories.
- Omit `--prompt` to supply UTF-8 task text via a pipe or here-document.
- Omit `--model` on `resume` to keep the session's current model selection.
- `--timeout-ms` accepts `1` to `1,800,000` ms (default `30,000`). This is the total wait budget. The CLI waits up to 240 seconds per request and automatically continues waiting on the same session if a request times out with budget remaining.
- `install` installs one component at a time. Existing Skill links pointing to the right source are reused; conflicting targets are left untouched.
- `mcp` starts the [MCP stdio server](MCP.en.md#stdio). Copy the client configuration again if DSH or the plugin directory moves.

## Session options and responses

Both `dispatch` and `resume` accept these options.

- `--permission PRESET` takes an `options[].value` from `permissions`. Omit it for host policy. You cannot set `custom`. Inspect `current.preset` with `whaleport permissions SESSION`.
- `--title TEXT` pins the title and disables automatic summaries. Check `title` and `titleTruncated` on the receipt. The prefix defaults to `[WPort]`. Select multiple tags in the fixed order WPort → Client → Method. With all three selected, `--client Codex` gives `[WPort][Codex][CLI]`. Allow 80 UTF-8 bytes including the prefix.
- When the Client prefix is enabled, `dispatch` and `resume` with an explicit `--title` require a short `--client` name. You can omit it on `resume` without a title.
- `--interaction-mode whaleport|desktop` routes future interactions. New sessions default to `whaleport`. Omit on resume to keep the current in-memory route.
- `--effort-mode fixed|adaptive` controls per-session reasoning effort scheduling (default `fixed`). With `adaptive`, each turn keeps the higher effort during initial planning (first 2 steps), drops to a lower effort during routine execution (auto-picking the lowest non-`off` effort below the base effort, or an explicit `--fallback-effort ID`), briefly boosts back on actionable tool errors, and cools down or locks low if a reasoning meltdown or repeat loop is detected—without affecting unmanaged sessions.

On `input-required`, inspect `pendingDetails` and use the root session ID. Use `--interaction-id` for `whaleport` and `--call-id` for `continued` answers only. For `desktop` items, inspect and respond in the DSH interface for this instance. Verify `toolName` and `toolArgumentsPreview` and act only within authorization. Choose one action per request.

```sh
whaleport respond SESSION --interaction-id ID --decision reject
whaleport respond SESSION --interaction-id ID --reject-plan --feedback 'Revise scope'
whaleport respond SESSION --interaction-id ID --selected A --selected B
whaleport respond SESSION --call-id CALL --custom 'Use UTF-8'
whaleport respond SESSION --interaction-id ID --handoff-to-desktop
whaleport respond SESSION --interaction-id ID --stdin <<'JSON'
{"answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"Line 1\nLine 2"}]}
JSON
```

Tool approvals accept `--decision allow-once|reject|cancel`. For one plan or permission question use `--approve` or `--reject-plan`. Add `--feedback` only for declined plans. `--cancel` cancels a blocking question. `--answers-json` takes an answer array. `--stdin` takes a JSON object overriding matching options with no conflicting session ID. Check `settled` and continue with `wait`.

## Script exit codes

All API commands write JSON to `stdout`. `dispatch` and `resume` return immediately by default; with `--wait`, the receipt goes to `stderr` first and the wait result goes to `stdout`. See the [HTTP API guide](HTTP-API.en.md) for response fields.

| Exit code | Meaning and action |
| --- | --- |
| `0` | Request succeeded. Inspect `status` in the JSON (`accepted`, `running`, `completed`, etc. all exit `0`). |
| `1` | Invalid arguments, stopped service, or connection error. Check `stderr`. If interrupted mid-send, check DSH before retrying. |
| `2` | `status`, `result`, `wait`, or `--wait` returned one of the four states listed here. Read `status` (`failed`, `unknown`, `timeout`, or `input-required`) from `stdout` and handle accordingly. |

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
