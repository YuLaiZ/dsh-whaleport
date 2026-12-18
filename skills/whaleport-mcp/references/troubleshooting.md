# Troubleshooting

## MCP connection

- **Multiple WhalePort instances.** Use a listed profile. Append `"--profile", "desktop"` or `"--profile", "web"` to stdio args and reconnect. Do not add profile to tool arguments. If the target is unclear, ask. Never retry against a different profile.
- **Tools missing.** Check that the current client has registered the `whaleport` server. Refresh its tool list after connecting. A skill link alone does not register a server.
- **stdio fails to start.** Copy a fresh stdio configuration from WhalePort settings if DSH or the plugin moved. The configuration runs the Node.js executable used by DSH by absolute path and passes the absolute plugin script path and `mcp` as separate arguments. Check that the client can launch it and reach loopback. Let the local process handle credentials. Leave stdout for protocol traffic.
- **Streamable HTTP unavailable.** Ask the user to paste a fresh configuration from WhalePort settings directly into the trusted client and reconnect. Never request the configuration in chat.
- **Tool deadline exceeded.** A client timeout can happen before the server's wait budget expires. Query the same ID and use a shorter `timeoutMs` next time. A failed transport gives no assurance that an earlier send was rejected.
- **Tool returned isError.** Read the diagnostic text. Distinguish a rejected operation from a JSON task status such as `failed`.

## Session issues

- **Workspace missing or ambiguous.** Compare the target directory to `workspaces`. Use the registered root. Ask for clarification if the intended project cannot be identified.
- **Model unavailable or effort rejected.** Refresh `models` and check the exact provider, model, and supported effort IDs. Report any mismatch. Do not silently change the selection.
- **Busy session.** Check pending input and wait for the current task before sending more work.
- **Archived or unsupported session.** Ask the user to restore an archived session in DSH if needed. Use a top-level conversation ID. Side conversations and subagent IDs cannot receive these calls.
- **No reliable reply.** Check the latest state in DSH. A disconnected client, an empty reply, or uncertain workflow state is insufficient evidence of success.

## Interaction troubleshooting

- If `permissions` cannot confirm the required preset, stop. Check `permission` on the receipt, `titleTruncated` for prefix space.
- When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. If WhalePort reports `Client name is required`, add your own short name via `client` and retry the same request through the same channel.
- For concurrent submissions or a busy session, inspect `status` before retrying. For an unknown or settled interaction (troubleshooting label `UNKNOWN_OR_SETTLED`, not a wire error code), refresh `pendingDetails`. The service reports “Interaction not found in this session or already settled.” Another responder may have won. Never replay a stale `respond` or guess between ambiguous continued calls.
- Check `interactionMode` after a reload. The DSH interface may own an item after handoff or without interception. For `answerableRemotely: false`, ask the user to resolve it in the DSH interface for this instance and then `wait`.
- If an older bridge also intercepts approvals, check which handler owns the request. Avoid competing responders. Ask the user to choose one handler before a fresh run. Leave existing sessions and plugins intact.
