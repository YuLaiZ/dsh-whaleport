# Troubleshooting

## CLI setup

- **Multiple WhalePort instances.** Use a listed profile. Pass `--profile <name>` before or after the command. If the target is unclear, ask. Never retry against a different profile.
- **Command missing.** Check the CLI destination in WhalePort settings and try that path with `--version`. On Windows, installing adds `%USERPROFILE%\.local\bin` to the user `PATH`, which takes effect in new terminals. To use the short command name, open a new terminal (Windows) or check that the launcher directory is on PATH (macOS). If the launcher is missing, use the install action or copy the command from the CLI row. If DSH was moved, open it with WhalePort enabled so the plugin can refresh the installed launcher.
- **Installation conflict.** Inspect the existing target. Do not replace a file, directory, or unrelated link. Use a client-specific skill directory only when the shared skill is undiscoverable. Link the original skill directory including its references.
- **Connection file missing or service inactive.** Check that DSH and WhalePort are running. Verify the actual listening address in settings. Run `whaleport workspaces` to test connectivity. Let the CLI handle credentials locally.
- **No prompt received.** Supply `--prompt` or pipe a non-empty task. Avoid shell interpolation in multiline messages.
- **Exit code 2.** Read stdout before deciding what to do. A timeout does not cancel the task. Any result with a non-empty `runtimeErrors` (`running`, or `completed` with a failed subagent) means the host is retrying or a subagent failed; apply the error rule in SKILL.md. `stop` and `configure` snapshots exit the same way.
- **Long wait cut short.** `--timeout-ms` accepts up to 86400000 and `--until-done` has no limit, but the client may cap a single command. Check `status` and run `wait` again on the same ID. `--until-done` and `--timeout-ms` together are rejected.

## Session issues

- **Workspace missing or ambiguous.** Compare the caller agent's current workspace directory to `workspaces`. When dispatch is rejected, read the `workspaces` candidates in the error (`workspaceId`, `workspacePath`, `workspaceAdditionalDirectories`, `match`, `matchedDirectory`, `sessionCount`) and retry with `--workspace-id`; never silently fall back to a shared parent workspace (such as `IdeaProjects`). If no candidate covers the intended project, ask the user to add the workspace or confirm an alternative.
- **Model unavailable or effort rejected.** Refresh `models` and check the exact provider, model, and supported effort IDs. Report any mismatch. Do not silently change the selection.
- **Busy session.** Check pending input and wait for the current task before sending more work.
- **Archived or unsupported session.** Ask the user to restore an archived session in DSH if needed. Use a top-level conversation ID. Side conversations and subagent IDs cannot receive these calls, including `stop` and `configure`; `progress` reaches a subagent only through `--agent` with the root as `SESSION`.
- **`progress` rejected an agent.** `--agent` must be an ID from `activeSubagents` of that root. `external` agents have no local log (watch `occupiedSlots` in `status`), and an unreadable catalog cannot be read. `truncated: true` means part of the range was clipped; fall back to a plain query when completeness matters.
- **No reliable reply.** Check the latest state in DSH. A disconnected client, an empty reply, or uncertain workflow state is insufficient evidence of success.
- **Session not listed.** `sessions` only returns top-level, unarchived sessions and filters by exact workspace path (`--cwd`) or exact workspace ID (`--workspace-id`). Drop `--cwd`, `--workspace-id`, or `--query`, raise `--limit`, or check the receipt `profile`: another instance holds the session.
- **`stop` did not stop everything.** `stop` cancels the active root turn and sends interrupts to active descendant subagents asynchronously (listed in `stoppedChildren`), but does not stop workflows or subagents still starting. Pass `--agent CHILD_ID` to interrupt only one subagent without stopping the root or siblings (errors if outside the tree or unreadable). `accepted: false` with `alreadyIdle: true` means the targeted root/subagent scope was idle or unloaded. Read `status`, `activeChildren` and `occupiedSlots` in the returned snapshot to confirm convergence.
- **`resume --steer` rejected.** Steering works while `running` (including when sibling subagents run or retry), but `input-required` and root-session `retrying: true` states are still rejected—resolve pending input first, or `stop` before continuing a retrying root session.
- **`configure` failed.** An invalid or unavailable preset, a model outside the catalog, an unsupported effort, or no field to change is rejected before anything changes. If the permission step fails, the interaction mode, `autoHandoff`, model, and pending items are untouched. `--effort` alone needs a session with a recorded model. The returned `selection` is the recorded choice for the next step; it does not switch an in-flight request or a same-step retry. `interactionMode` and `autoHandoff` reset after a plugin reload; `permission` persists with the DSH session.

## Errors and retries

- **HTTP 429.** Read `error.message`, `code`, `status` and `providerRetryAfterMs`. A short retry hint is a temporary limit; a quota message is exhaustion even when the code says `RATE_LIMIT` or `UNKNOWN`. If the text is missing, say the cause is unknown.
- **`retrying: true` in `runtimeErrors`.** The host is still retrying; the status stays `running`. Do not `resume`. To pause, `stop` and keep the session. Only an explicit request to continue with another model justifies `stop`, confirm, then `resume`.
- **Same error repeated.** `wait` reports an unchanged error once and then keeps waiting; `status` and `result` keep showing it. A changed message, code or status is reported again. Any `turn/end` clears retry records.
- **Subagent failed, root still running.** `runtimeErrors` carries `isSubagent: true` and the child `sessionId` with `retrying: false`. Report it; do not treat the run as successful.

## Interaction troubleshooting

- If `permissions` cannot confirm the required preset, stop. Check `permission` on the receipt, `titleTruncated` for prefix space.
- When the host enables the Client prefix, pass your own short `--client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `--title`. You can omit it on `resume` without a title. If WhalePort reports `Client name is required`, add your own short name via `--client` and retry the same request through the same channel.
- For concurrent submissions or a busy session, inspect `status` before retrying. For an unknown or settled interaction (troubleshooting label `UNKNOWN_OR_SETTLED`, not a wire error code), refresh `pendingDetails`. The service reports “Interaction not found in this session or already settled.” Another responder may have won. Never replay a stale `respond` or guess between ambiguous continued calls.
- **Approval handed off unexpectedly.** An unclaimed interaction moves to the DSH interface after 60 seconds when `autoHandoff` is on. `status`, `result`, `sessions` and `progress` never claim it; only `wait` does. A handed-off item cannot be withdrawn; the takeover rule in SKILL.md applies only to a pure root turn. Run `wait` once before asking the user, or pass `--no-auto-handoff` when the user says only you may handle interactions.
- Check `interactionMode` after a reload. The DSH interface may own an item after handoff or without interception. For `answerableRemotely: false`, ask the user to resolve it in the DSH interface for this instance and then `wait`.
- If an older bridge also intercepts approvals, check which handler owns the request. Avoid competing responders. Ask the user to choose one handler before a fresh run. Leave existing sessions and plugins intact.
