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

On HTTP 200 check the operation status or provider-level error. Error responses look like `{"error":"…"}`. For 400 check the operation, arguments, body size, session and host error. For 401 reload the rotated token. For 403 use the exact `127.0.0.1:port` Host and omit Origin. For 405 use POST. Check the active address on connection failure. If delivery is uncertain, inspect DSH before sending again.

## Interaction troubleshooting

- If `permissions` cannot confirm the required preset, stop. Check `permission` on the receipt, `titleTruncated` for prefix space.
- When the host enables the Client prefix, pass your own short `client` name (e.g. `Codex` or `Claude`) on every `dispatch` and on `resume` with `title`. You can omit it on `resume` without a title. If WhalePort reports `Client name is required`, add your own short name via `client` and retry the same request through the same channel.
- For concurrent submissions or a busy session, inspect `status` before retrying. For an unknown or settled interaction (troubleshooting label `UNKNOWN_OR_SETTLED`, not a wire error code), refresh `pendingDetails`. The service reports “Interaction not found in this session or already settled.” Another responder may have won. Never replay a stale `respond` or guess between ambiguous continued calls.
- Check `interactionMode` after a reload. The DSH interface may own an item after handoff or without interception. For `answerableRemotely: false`, ask the user to resolve it in the DSH interface for this instance and then `wait`.
- If an older bridge also intercepts approvals, check which handler owns the request. Avoid competing responders. Ask the user to choose one handler before a fresh run. Leave existing sessions and plugins intact.
