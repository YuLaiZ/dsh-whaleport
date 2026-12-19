# Troubleshooting

## CLI setup

- **Multiple WhalePort instances.** Use a listed profile. Pass `--profile <name>` before or after the command. If the target is unclear, ask. Never retry against a different profile.
- **Command missing.** Check the CLI destination in WhalePort settings and try that path with `--version`. On Windows, installing adds `%USERPROFILE%\.local\bin` to the user `PATH`, which takes effect in new terminals. To use the short command name, open a new terminal (Windows) or check that the launcher directory is on PATH (macOS). If the launcher is missing, use the install action or copy the command from the CLI row. If DSH was moved, open it with WhalePort enabled so the plugin can refresh the installed launcher.
- **Installation conflict.** Inspect the existing target. Do not replace a file, directory, or unrelated link. Use a client-specific skill directory only when the shared skill is undiscoverable. Link the original skill directory including its references.
- **Connection file missing or service inactive.** Check that DSH and WhalePort are running. Verify the actual listening address in settings. Run `whaleport workspaces` to test connectivity. Let the CLI handle credentials locally.
- **No prompt received.** Supply `--prompt` or pipe a non-empty task. Avoid shell interpolation in multiline messages.
- **Exit code 2.** Read stdout before deciding what to do. A timeout does not cancel the task.

## Session issues

- **Workspace missing or ambiguous.** Compare the target directory to `workspaces`. Use the registered root. Ask for clarification if the intended project cannot be identified.
- **Model unavailable or effort rejected.** Refresh `models` and check the exact provider, model, and supported effort IDs. Report any mismatch. Do not silently change the selection.
- **Busy session.** Check pending input and wait for the current task before sending more work.
- **Archived or unsupported session.** Ask the user to restore an archived session in DSH if needed. Use a top-level conversation ID. Side conversations and subagent IDs cannot receive these calls.
- **No reliable reply.** Check the latest state in DSH. A disconnected client, an empty reply, or uncertain workflow state is insufficient evidence of success.

## Interaction troubleshooting

- If `permissions` cannot confirm the required preset, stop. Check `permission` on the receipt, `titleTruncated` for prefix space.
- When the host enables the Client prefix, pass your own short `--client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `--title`. You can omit it on `resume` without a title. If WhalePort reports `Client name is required`, add your own short name via `--client` and retry the same request through the same channel.
- For concurrent submissions or a busy session, inspect `status` before retrying. For an unknown or settled interaction (troubleshooting label `UNKNOWN_OR_SETTLED`, not a wire error code), refresh `pendingDetails`. The service reports “Interaction not found in this session or already settled.” Another responder may have won. Never replay a stale `respond` or guess between ambiguous continued calls.
- Check `interactionMode` after a reload. The DSH interface may own an item after handoff or without interception. For `answerableRemotely: false`, ask the user to resolve it in the DSH interface for this instance and then `wait`.
- If an older bridge also intercepts approvals, check which handler owns the request. Avoid competing responders. Ask the user to choose one handler before a fresh run. Leave existing sessions and plugins intact.
