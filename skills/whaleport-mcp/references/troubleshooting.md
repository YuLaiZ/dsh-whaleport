# Troubleshooting

## MCP connection

- **Multiple WhalePort instances.** Use a listed profile. Append `"--profile", "desktop"` or `"--profile", "web"` to stdio args and reconnect. Do not add profile to tool arguments. If the target is unclear, ask. Never retry against a different profile.
- **Tools missing.** Check that the current client has registered the `whaleport` server. Refresh its tool list after connecting; it should list thirteen tools. A skill link alone does not register a server.
- **stdio fails to start.** Copy a fresh stdio configuration from WhalePort settings if DSH or the plugin moved. The configuration runs the Node.js executable used by DSH by absolute path and passes the absolute plugin script path and `mcp` as separate arguments. Check that the client can launch it and reach loopback. Let the local process handle credentials. Leave stdout for protocol traffic.
- **Streamable HTTP unavailable.** Ask the user to paste a fresh configuration from WhalePort settings directly into the trusted client and reconnect. Never request the configuration in chat.
- **Tool deadline exceeded.** A client timeout can happen before the server's wait budget expires. Query the same ID and use a shorter `timeoutMs` next time. A single request accepts at most 1800000 ms; longer runs need repeated `wait` calls. A failed transport gives no assurance that an earlier send was rejected.
- **Tool returned isError.** Read the diagnostic text. Distinguish a rejected operation from a JSON task status such as `failed`.

## Session issues

- **Workspace missing or ambiguous.** Compare the caller agent's current workspace directory to `workspaces`. When dispatch is rejected, read the `workspaces` candidates in the error (`workspaceId`, `workspacePath`, `workspaceAdditionalDirectories`, `match`, `matchedDirectory`, `sessionCount`) and retry with `workspaceId`; never silently fall back to a shared parent workspace (such as `IdeaProjects`). If no candidate covers the intended project, ask the user to add the workspace or confirm an alternative.
- **Model unavailable or effort rejected.** Refresh `models` and check the exact provider, model, and supported effort IDs. Report any mismatch. Do not silently change the selection.
- **Busy session.** Check pending input and wait for the current task before sending more work.
- **Archived or unsupported session.** Ask the user to restore an archived session in DSH if needed. Use a top-level conversation ID. Side conversations and subagent IDs cannot receive these calls, including `stop` and `configure`.
- **No reliable reply.** Check the latest state in DSH. A disconnected client, an empty reply, or uncertain workflow state is insufficient evidence of success.
- **Session not listed.** `sessions` only returns top-level, unarchived sessions and filters by exact workspace path (`cwd`) or exact workspace ID (`workspaceId`). Drop `cwd`, `workspaceId`, or `query`, raise `limit`, or check the receipt `profile`: another server holds the session.
- **`stop` did not stop everything.** `stop` cancels the active root turn and sends interrupts to active descendant subagents asynchronously (listed in `stoppedChildren`), but does not stop workflows or subagents still starting. Pass `agentId` to interrupt only one subagent without stopping the root or siblings (errors if outside the tree or unreadable). `accepted: false` with `alreadyIdle: true` means the targeted root/subagent scope was idle or unloaded. Read `status`, `activeChildren` and `occupiedSlots` in the returned snapshot to confirm convergence.
- **`resume` with `mode: "steer"` rejected.** Steering works while `running` (including when sibling subagents run or retry), but `input-required` and root-session `retrying: true` states are still rejected—resolve pending input first, or `stop` before continuing a retrying root session.
- **`configure` failed.** An invalid or unavailable preset, a model outside the catalog or an unsupported effort, or no field to change, is rejected before anything changes. If the permission step fails, the interaction mode, `autoHandoff`, model, and pending items are untouched. `effort` alone needs a session with a recorded model. `interactionMode` and `autoHandoff` reset after a plugin reload; `permission` persists with the DSH session.

## Errors and retries

- **HTTP 429.** Read `error.message`, `code`, `status` and `providerRetryAfterMs`. A short retry hint is a temporary limit; a quota message is exhaustion even when the code says `RATE_LIMIT` or `UNKNOWN`. If the text is missing, say the cause is unknown.
- **`retrying: true` in `runtimeErrors`.** The host is still retrying; the status stays `running`. Do not `resume` (only a root-session retry blocks `mode: "steer"`; subagent retries do not). To pause, `stop` and keep the session. Only an explicit request to continue with another model justifies `stop`, confirm, then `resume`.
- **Same error repeated.** `wait` reports an unchanged error once and then keeps waiting; `status` and `result` keep showing it. A changed message, code or status is reported again. Any `turn/end` clears retry records.
- **Subagent failed, root still running.** `runtimeErrors` carries `isSubagent: true` and the child `sessionId` with `retrying: false`. Report it; do not treat the run as successful.

## Interaction troubleshooting

- If `permissions` cannot confirm the required preset, stop; if it exceeds the caller session's own permission, list the restricted actions and ask the user first. Check `permission` on the receipt, `titleTruncated` for prefix space.
- When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. If WhalePort reports `Client name is required`, add your own short name via `client` and retry the same request through the same channel.
- For concurrent submissions or a busy session, inspect `status` before retrying. For an unknown or settled interaction (troubleshooting label `UNKNOWN_OR_SETTLED`, not a wire error code), refresh `pendingDetails`. The service reports “Interaction not found in this session or already settled.” Another responder may have won. Never replay a stale `respond` or guess between ambiguous continued calls.
- **Approval handed off unexpectedly.** An unclaimed interaction moves to the DSH interface after 60 seconds when `autoHandoff` is on. `status`, `result`, `sessions` and `progress` never claim it; only `wait` does. A handed-off item cannot be withdrawn; the takeover rule in SKILL.md applies only to a pure root turn. Call `wait` once before asking the user, or pass `autoHandoff: false` when the user says only you may handle interactions.
- Check `interactionMode` after a reload. The DSH interface may own an item after handoff or without interception. For `answerableRemotely: false`, ask the user to resolve it in the DSH interface for this instance and then `wait`.
- If an older bridge also intercepts approvals, check which handler owns the request. Avoid competing responders. Ask the user to choose one handler before a fresh run. Leave existing sessions and plugins intact.
