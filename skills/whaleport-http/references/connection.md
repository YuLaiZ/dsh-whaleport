# Local HTTP requests

Send a JSON object by POST to the loopback service. Run these examples under the same OS account as DSH. Each reads the current port and token inside the process. Keep the connection file and authorization header out of logs and chat. The Python helper works on macOS and Windows. The shell example requires curl and jq.

The examples target Desktop (`connection.json`, default `17431`). For Web substitute `connection.web.json` (default `17432`), or use `connection.<profile>.json` for a custom profile. Use the saved port and token together. HTTP does not take the CLI option `--profile`.

### curl + jq

```sh
conf="$HOME/.dsh/whaleport/connection.json"
port=$(jq -er 'select(.enabled and .active) | .port' "$conf") || exit 1
jq -r '"Authorization: Bearer " + .token' "$conf" |
  curl --noproxy '*' -sS --fail-with-body -H @- -H 'Content-Type: application/json' \
    -d '{}' "http://127.0.0.1:$port/v1/workspaces"
```

### Python 3

```python
import http.client
import json
from pathlib import Path

def call(operation, **args):
    config = json.loads((Path.home() / ".dsh/whaleport/connection.json").read_text())
    if not (config["enabled"] and config["active"]):
        raise RuntimeError("Start WhalePort in DSH")
    conn = http.client.HTTPConnection("127.0.0.1", config["port"],
                                      timeout=args.get("timeoutMs", 30000) / 1000 + 10)
    try:
        conn.request("POST", "/v1/" + operation, json.dumps(args), {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + config["token"],
        })
        response = conn.getresponse()
        data = json.load(response)
        if response.status != 200:
            raise RuntimeError(response.status, data["error"])
        return data
    finally:
        conn.close()

print(call("models"))
```

## Errors

If model selection or submission fails after session creation, DSH may retain an empty session. Check the session ID in the error before retrying. If the connection file is damaged, start the service in Settings to rebuild it, then update clients with the new token.

On HTTP 200 check the operation status, a non-empty `runtimeErrors`, or the provider-level `error` field. Error responses look like `{"error":"…"}`. A rejected `dispatch` workspace match returns `{"error":"…","workspaces":[...]}` with candidates ranked `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor`; pick the matching `workspaceId` and retry. For 404 verify the operation name and `/v1/` prefix. For 400 check the arguments, body size, session and host error; a `configure` body without `permission`, `interactionMode`, `autoHandoff`, `model` or `effort` (or with a model outside the catalog or an unsupported effort), a missing session on `stop`, a missing `sessionId` on `progress`, an `agentId` outside the session tree, or a subagent ID are all rejected this way before anything changes. For 401 reload the rotated token. For 403 use the exact `127.0.0.1:port` Host and omit Origin. For 405 use POST. Check the active address on connection failure. If delivery is uncertain, inspect DSH before sending again.

## Session issues

- **Session not listed.** `sessions` only returns top-level, unarchived sessions and filters by exact workspace path (`cwd`) or exact workspace ID (`workspaceId`). Drop `cwd`, `workspaceId`, or `query`, raise `limit`, or check the receipt `profile`: another connection file holds the session.
- **`stop` did not stop everything.** `stop` cancels the active root turn and sends interrupts to active descendant subagents asynchronously (listed in `stoppedChildren`), but does not stop workflows or subagents still starting. Pass `agentId` to interrupt only one subagent without stopping the root or siblings (HTTP 400 if outside the tree or unreadable). `accepted: false` with `alreadyIdle: true` means the targeted root/subagent scope was idle or unloaded. Read `status`, `activeChildren` and `occupiedSlots` in the returned snapshot to confirm convergence. Because queued messages are kept, never resend `stop` blindly after a lost response.
- **`resume` with `mode: "steer"` rejected.** Steering works while `running` (including when sibling subagents run or retry), but `input-required` and root-session `retrying: true` states are still rejected—resolve pending input first, or `stop` before continuing a retrying root session.
- **`configure` failed.** An invalid or unavailable preset, a model outside the catalog, an unsupported effort, or no field to change is rejected before anything changes. If the permission step fails, the interaction mode, `autoHandoff`, model, and pending items are untouched. `effort` alone needs a session with a recorded model. `interactionMode` and `autoHandoff` reset after a plugin reload; `permission` persists with the DSH session.
- **Wait cut short.** A single `wait` accepts at most 1800000 ms and the HTTP client timeout must exceed `timeoutMs`. Send `wait` again on the same session for longer runs.

## Errors and retries

- **HTTP 429 inside `error`.** Read `error.message`, `code`, `status` and `providerRetryAfterMs`. A short retry hint is a temporary limit; a quota message is exhaustion even when the code says `RATE_LIMIT` or `UNKNOWN`. If the text is missing, say the cause is unknown. This is the provider status passed through by DSH, not the status of the WhalePort response, which is still 200.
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
