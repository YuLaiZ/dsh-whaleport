# Connect via MCP

[Home](../README.en.md) · [简体中文](MCP.md)

Once connected, MCP clients like Claude Code, Cursor, and Codex can hand off tasks to DSH, check progress, and collect answers directly. Keep DSH running, switch to **MCP** under **Connection methods** in DSH Settings → **WhalePort**, pick a transport, and optionally install [MCP Skill](../skills/whaleport-mcp/SKILL.md) so assistants use the tools smoothly.

Both transports expose the exact same twelve tools. For local desktop use, **stdio** is recommended:

| Transport | Best for | Setup |
| --- | --- | --- |
| **stdio** (Recommended) | Local clients (Claude Code, Cursor, Codex, etc.) | The client starts it directly. No manual token setup is needed. Supports **Copy instructions for AI**. |
| **Streamable HTTP** | Clients connecting over a local HTTP URL | Click **Copy configuration** (includes active URL and token) and paste into client settings |

Expand **View configuration JSON** in Settings to inspect the generated JSON (adjust the config key path to match your client).

## stdio

Settings binds each `stdio` configuration to the current instance. The last two entries in `args` are `"--profile", "<profile>"`, for example `"--profile", "desktop"` or `"--profile", "web"`. Each tool call checks the selected instance and never falls back to another one.

When running `whaleport mcp` manually, you can omit `--profile` if only one instance is running. With multiple instances, the command lists their names and requires `--profile <name>`. For Streamable HTTP, copy the URL and token from the target instance.

Under `~/.dsh/whaleport/`, Desktop uses `connection.json` (default port `17431`), Web uses `connection.web.json` (`17432`), and other profiles use `connection.<profile>.json` (a free port on first start). Desktop uses its bundled Node.js. When that runtime is unavailable, Web uses the Node.js executable running the server.

Click **Copy instructions for AI** and paste the prompt into your AI assistant to have it configure stdio automatically. The assistant will let you know if the client needs a restart or reload.

To configure manually, click **Copy configuration** (which embeds your machine's actual absolute paths). The client runs `whaleport` directly with DSH's Node.js runtime—**no separate CLI installation is required**. If you move DSH or the plugin folder later, copy the configuration again.

**macOS example**

```json
{
  "mcpServers": {
    "whaleport": {
      "command": "/path/to/dsh/runtime/primary-runtime/dependencies/node/bin/node",
      "args": ["/path/to/plugin/bin/whaleport.mjs", "mcp", "--profile", "desktop"]
    }
  }
}
```

**Windows example**

```json
{
  "mcpServers": {
    "whaleport": {
      "command": "C:\\path to dsh\\resources\\runtime\\primary-runtime\\dependencies\\node\\bin\\node.exe",
      "args": ["C:\\path to plugin\\bin\\whaleport.mjs", "mcp", "--profile", "desktop"]
    }
  }
}
```

## Streamable HTTP

Switch to **Streamable HTTP** and click **Copy configuration**. The JSON preview in Settings hides the token as `<TOKEN>`, while the copied configuration fills in the live URL and real token. Paste it directly into trusted client settings and avoid pasting the token into AI chats (switch back to `stdio` if you want AI-assisted setup).

Update the configuration and reconnect whenever the port or token changes. This endpoint only accepts local stateless JSON `POST` requests; legacy SSE is not supported (see the [HTTP API guide](HTTP-API.en.md) for auth and size limits).

```json
{
  "mcpServers": {
    "whaleport": {
      "type": "http",
      "url": "http://127.0.0.1:17431/mcp",
      "headers": {"Authorization": "Bearer <TOKEN>"}
    }
  }
}
```

## Verify the connection

After saving your client settings and restarting/reloading the client:

1. Confirm that `whaleport` exposes all 12 tools: `workspaces`, `models`, `permissions`, `sessions`, `respond`, `dispatch`, `resume`, `configure`, `stop`, `status`, `wait`, and `result`.
2. Ask your AI assistant to list your current DSH workspaces and available models. If it returns the real list (a tool list alone under `stdio` does not verify DSH connectivity), you are ready to go.

## Tool call reference (for debugging)

If you are inspecting or testing raw MCP `tools/call` payloads, use the formats below (see the [HTTP API guide](HTTP-API.en.md) for all fields and session states):

1. **Start a task (`dispatch`)**: Substitute an absolute workspace root, model, and effort, then save the returned `sessionId`.

```json
{
  "name": "dispatch",
  "arguments": {
    "cwd": "/absolute/project",
    "model": "demo/review",
    "effort": "max",
    "permission": "read-only",
    "title": "Test review",
    "prompt": "Review the tests without editing files."
  }
}
```

2. **Check or wait (`status` / `wait`)**: Set your client's tool call timeout higher than `timeoutMs`. After a timeout, call `wait` again with the same `sessionId`.

```json
{"name":"wait","arguments":{"sessionId":"session-example","timeoutMs":30000}}
```

3. **Read or follow up (`result` / `resume`)**: Read the latest snapshot with `result`; call `resume` only when sending a new instruction.

4. **Locate, reconfigure, or stop (`sessions` / `configure` / `stop`)**: Use `sessions` to locate an original session after a lost receipt or when several tasks run (cold sessions are not activated); use `configure` while a session runs to change its permission, routing, or auto-handoff (pass at least one); use `stop` to cancel the active turn.

```json
{"name":"sessions","arguments":{"query":"review","limit":10}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","interactionMode":"whaleport","autoHandoff":false}}
```

```json
{"name":"stop","arguments":{"sessionId":"session-example"}}
```

`configure` applies the permission first; a failure stops at once without touching the interaction mode, auto-handoff, or pending items. Switching to `desktop` hands every WhalePort-held pending item of that session to the DSH interface for this instance once and returns `handedOffCount`; changing the permission never approves a pending request, so re-read `pendingDetails` afterwards (for a pending PTC `run_code` approval, DSH may abort that tool call when switching sandbox mode). `stop` returns `accepted: true`, or `accepted: false` with `alreadyIdle: true` when the root turn was idle or unloaded; both include the latest snapshot, and subagents or workflows still running are not cancelled.

**Permissions and interactions**. Call `permissions` with `{}` for presets or `sessionId` for current permissions. Both `dispatch` and `resume` accept `permission`, `title`, `client`, `interactionMode` and `autoHandoff`. An explicit title disables automatic summaries. New sessions default to `whaleport`. Choose `desktop` to handle requests in the DSH interface for this instance. Omit the mode on resume to retain the in-memory route (lost after a plugin reload). `autoHandoff` controls whether an unclaimed interaction in `whaleport` mode hands off to the interface after 60 seconds: new sessions default to `true`, and `resume` / `configure` keep the old value when omitted. Only a `wait` that returns the interaction stops the timer; `status`, `result`, and `sessions` stay read-only. Dispatch and resume receipts carry `profile`, the instance that actually took the request; reopen an original session with `status` using that `profile` and the `sessionId`.

Check `isError` first. `content[0].text` holds error text on failure or a JSON string on success. Verify delivery before retrying interrupted submissions. On `input-required` check ownership and authorization in `pendingDetails`. This example transfers one WhalePort request to the DSH interface for this instance.

```json
{"name":"respond","arguments":{"sessionId":"session-example","interactionId":"interaction-example","handoffToDesktop":true}}
```

Answer `continued` items by `callId`. For `desktop` items, inspect and respond in the DSH interface for this instance. Continue with `wait` after resolution.

**Error passthrough**. `status`, `wait`, and `result` pass DSH error text and fields through unchanged: a terminal failure of the ended root turn arrives in `error` (`message`, `code`, HTTP `status`, `providerRetryAfterMs`, `requestId`, `offloadImages`); while the host is still retrying or a subagent failed but the root keeps running, the snapshot keeps the real `running` and adds `runtimeErrors` (source `sessionId`, `isSubagent`, `retrying`, and more), and `wait` returns a not-yet-reported error at once. Never conclude quota exhaustion from 429 alone; judge from the text. Once confirmed, tell the user the affected session, model, and state and ask what to do next, keeping the session; until the user decides, do not retry, switch model, provider, or account, lower reasoning effort, dispatch again, or take over the work. While the host is still retrying, never `resume`; to pause, only `stop`; only when the user explicitly asks to continue with another model, `stop` first, confirm the session is reusable, then `resume`. A single MCP `wait` is capped at 30 minutes (`timeoutMs` up to `1800000`). See the [HTTP API guide](HTTP-API.en.md) for all arguments and receipts.
