# 本机 HTTP API

[返回首页](../README.md) · [English](HTTP-API.en.md)

不想装 CLI 也不想配 MCP？自己的脚本或程序里发个本机 HTTP POST，就能随时找大肥鱼干活。

## 连接和认证

在 DSH 设置 →「大肥鱼码头」确认服务正在运行，切到「接入方式」→「HTTP API」，即可直接查看接口地址、请求认证、可复制的 `curl` 调用示例和接口列表。也可以单独安装 [HTTP API Skill](../skills/whaleport-http/SKILL.md)，无需安装 CLI 或配置 MCP。

**请求规范**：
- 在接口地址（形如 `http://127.0.0.1:17431/v1`）后直接拼接 `/操作名` 发送 `POST`（不要加查询参数或末尾斜杠）。
- 请求头需包含 `Content-Type: application/json` 与 `Authorization: Bearer <TOKEN>`。
- 请求体为 JSON 对象，大小上限 1 MiB；仅接受本机非浏览器请求。

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。

下方路径和示例默认连接 Desktop。连接 Web 时，把示例中的文件名改为 `connection.web.json`。端口和令牌必须来自同一个文件。只读字段 `profile` 和 `pid` 标识实例和进程。与 CLI 和 MCP stdio 通过 `--profile` 选择实例不同，HTTP API 直接连接所选连接文件对应的地址，不会在多实例间自动切换。

**自动读取连接配置**：固定写死端口和令牌的话，换端口或重新生成令牌后需要手动改脚本；本机脚本可直接从连接文件读取当前端口和令牌：
- macOS：`~/.dsh/whaleport/connection.json`
- Windows：`%USERPROFILE%\.dsh\whaleport\connection.json`

文件包含 `port`、`token`、`enabled` 和 `active` 字段。令牌可调用全部操作，请只在本机可信脚本中读取，不要打印到日志或分享给他人。

### curl + jq 示例

```sh
conf="$HOME/.dsh/whaleport/connection.json"
port=$(jq -er 'select(.enabled and .active) | .port' "$conf") || exit 1
jq -r '"Authorization: Bearer " + .token' "$conf" |
  curl --noproxy '*' -sS --fail-with-body -H @- -H 'Content-Type: application/json' \
    -d '{}' "http://127.0.0.1:$port/v1/workspaces"
```

### Python 3 示例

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

## 九个操作

方括号表示可选字段。字符串不得为空白。`timeoutMs` 为整数，`respond` 还支持下文列出的布尔值和数组。拒绝额外字段。MCP 工具共用这套参数。

| 操作 | 请求字段 | 返回值说明 |
| --- | --- | --- |
| `workspaces` | `{}` | 工作区数组，含 `id`、`path` 及宿主提供的 `title` |
| `models` | `[provider]` | 按 `provider` 分组的数组；每组含 `models` 或 `error`，每个模型含 `model`、`efforts` 及可选 `defaultEffort` |
| `permissions` | `[sessionId]` | 预设目录与可选的会话权限 |
| `respond` | `sessionId`, `interactionId` / `callId`, 一种动作 | 结算或转交回执 |
| `dispatch` | `cwd, model, prompt, [effort], [effortMode], [fallbackEffort], [permission], [title], [client], [interactionMode]` | 新建独立顶层会话并返回接收回执 |
| `resume` | `sessionId, prompt, [model], [effort], [effortMode], [fallbackEffort], [permission], [title], [client], [interactionMode]` | 向空闲、未归档的顶层会话追加消息并返回回执 |
| `status` | `sessionId` | 获取会话当前最新快照 |
| `result` | `sessionId` | 与 `status` 相同，有最终答复时包含 `reply` |
| `wait` | `sessionId, [timeoutMs]` | 等待回合结束后的快照或超时对象；预算 `1`–`1800000` ms，默认 `30000` |

**参数约束**：
- **`cwd`**：必须是绝对路径，且恰好匹配一个已登记的工作区根目录。
- **`model` 与 `effort`**：`model` 须使用 `models` 返回的完整 `provider/model` 路径；传 `effort` 时必须同时传 `model`。`dispatch` 省略 `effort` 时会按模型默认值校验；`resume` 两者都省略时则沿用当前会话的选择。
- **`effortMode` 与 `fallbackEffort`**：`effortMode` 可选 `fixed`（默认）或 `adaptive`。开启 `adaptive` 后按步骤动态调档（开局规划期高思考 → 执行期降为低档 → 可行动工具报错临时升档 → 超长思考/复读熔断锁低）；`fallbackEffort` 可显式指定降级目标档位（省略时自动选低于基准档的最低非 `off` 档）。启用时回执和快照附带 `effortMode` 与 `fallbackEffort`。
- **发送前核验**：码头会在派发前核对宿主模型目录、解析后的配置与会话当前选择，任意一项无法确认都会直接报错拒绝发送（注：本机无法预知上游模型供应商内部路由故障）。

## 权限、标题与接管

- `permissions` 返回 `available`、`defaultPreset`、`options`。带顶层 `sessionId` 时还可读 `current.sessionId`、`current.preset`，已知非自定义预设另有 `sandbox`、`approval`。服务不可用时返回 `{"available":false,"defaultPreset":null,"options":[]}`。
- `permission` 使用 `options[].value`，不能设置 `custom`。省略时不改宿主权限。只读评审显式传 `read-only`。权限、改名或投递失败后，先核实会话状态再重试，已应用的权限或标题可能保留。
- `title` 固定标题并关闭自动摘要，显式设置后回执含 `title` 和 `titleTruncated`（宿主返回值与请求的带前缀标题不同）。含前缀最多 80 个 UTF-8 字节。新建时省略标题且前缀开启，自动标题生成后尝试补前缀，用户改名会取消补写。
- 标题前缀支持多选，顺序固定为「WPort → 客户端 → 接入方式」。本地配置 `titlePrefixEnabled` 默认开启，`titlePrefixParts` 默认为 `["whaleport"]`。数组至少选一项，按 `whaleport`、`client`、`tool` 去重排序。旧版 `titlePrefixMode` 按单项读取。
- 开启标题前缀并勾选「客户端」时，`dispatch` 和显式传入 `title` 的 `resume` 必须提供客户端短名 `client`。普通 `resume` 无需提供。短名去掉方括号后最多保留 16 个 UTF-8 字节。必填时，缺失或清洗后为空会返回 HTTP 400，不创建会话也不发送消息。全选示例为 `[WPort][Codex][HTTP]`。`/v1` 识别 `X-WhalePort-Source` 的 `cli` 和 `mcp`，其他按 HTTP 标记。标签仅供识别来源。
- `interactionMode` 可选 `whaleport`（新建默认，接管主会话及子代理的新审批和提问）或 `desktop`。续用时省略保留内存中的路由，插件重载后需重新确认。回执和快照在可用时带 `permission` 和 `interactionMode`。

## 处理待决交互

`pending` 只列阻塞式交互。`pendingDetails` 还包含 `continued` 后台提问。它们不会触发 `input-required`，任务运行时仍返回 `running`，完成后可读取 `completed` 和 `reply`，也可用 `resume` 续用空闲会话。查看结果后，可按需用 `respond` 补答。

`respond` 的 `sessionId` 使用顶层 `rootSessionId`，子代理由 `isSubagent`、`agentId` 和明细中的 `sessionId` 识别。只选一个定位字段和一种动作。

| `source` | 操作 |
| --- | --- |
| `whaleport` | 按 `interactionId` 处理 `approval`、`question` 或 `plan-review`。`handoffToDesktop: true` 仅转交当前项，不能撤回。 |
| `continued` | 按唯一 `callId` 回答仍活跃的后台提问，不支持工具裁决、取消或转交。 |
| `desktop` | `answerableRemotely: false`，请在该实例的 DSH 界面中处理。 |

工具审批先核对 `toolName` 和 `toolArgumentsPreview`。预览异步读取，可能缺失或截断，不能只凭 `reason` 放行。`decision` 可选 `allow-once`、`reject`、`cancel`，对应 `settled` 的 `allowed-once`、`rejected`、`cancelled`。

单题可传 `selected`（不重复的原始选项标签数组）和/或 `custom`（文本），仅 `multiSelect` 允许多选。`answers` 数组须按 `questions` 的 `id` 每题答一次。单个计划或权限题可传布尔值 `approve`，拒绝计划可附 `feedback`。权限题只能选一个精确标签，禁止自定义文本。`cancel: true` 可取消阻塞提问。

```json
{"sessionId":"session-example","interactionId":"interaction-example","answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"UTF-8"}]}
```

回执含 `sessionId`、定位字段、`source`、`kind`、`status` 和 `settled`。正常应答为 `responded`，问答结算为 `answered`，取消为 `cancelled`。转交返回 `handed-off`、`settled: "handed-off-to-desktop"` 和 `handedOffToDesktop: true`。并发应答提示已结算或找不到交互时，重新查 `status`，不要重放旧请求。

## 回执和状态

以下是缩短 ID 后的接收回执示例（`accepted` 表示宿主已收到指令）：

```json
{
  "sessionId": "session-example",
  "requestId": "request-example",
  "status": "accepted",
  "selection": {"provider": "demo", "model": "review", "reasoningEffort": "max"}
}
```

- 后续请使用 `sessionId` 查询最新回合，不支持按 `requestId` 回溯历史答复。
- 任务运行或等待期间，不要向同一个 `sessionId` 追加消息或切换模型。
- 快照字段包含 `sessionId`、`status`、`cursor`（事件游标）、`activeChildren`（活跃子代理 ID）、`occupiedSlots`（占用槽数）、`workflows`（含 `id`、`owner`、`status`、`startedAt`）和 `pending`（阻塞式交互列表）；按状态可能附带 `lastEventAt`、`reason` 和 `reply`（`selection` 中的 `reasoningEffort` 也可能省略）。

| `status` | 含义与下一步建议 |
| --- | --- |
| `running` | 主回合、消息队列、子代理或 Workflow 仍在运行，或读取期间游标有推进。继续调用 `wait`。 |
| `input-required` | 检查 `pendingDetails`，按来源处理后继续 `wait`。 |
| `completed` | 任务已完成，读取 `reply` 中的本回合最终文本并核实结果。 |
| `failed` | 检查 `reason` 及 DSH 会话记录（含失败或被中止的 Workflow）。 |
| `unknown` | 无法确认完整答复或 Workflow 结局，请先去该实例的 DSH 界面核对。 |
| `timeout` | 返回 `sessionId`、`status`，可能附带 `permission` 和 `interactionMode`。任务继续，用同一 ID 再次 `wait`。 |

**`wait` 行为细节**：
- 轮询约每秒一次，遇到需要人工交互时立即返回；客户端 HTTP 超时设置应大于传入的 `timeoutMs`。
- 主回合转为空闲后，会观察约 4 秒确认状态和游标不再变化才判为稳定（已经静止的历史会话可提前返回）。
- 实时状态包含宿主上报的后代 Workflow，但历史事件补查仅覆盖顶层会话当前回合；如需排查已释放子代理自身的 Workflow，请在该实例的 DSH 界面查看该子代理的历史记录。

## 常见状态码与排查

HTTP 返回 `200` 时仍需检查 JSON 中的业务 `status` 或模型分组的 `error` 字段。错误响应格式统一为 `{"error":"…"}`。

| HTTP 状态码 / 现象 | 常见原因与处理方式 |
| --- | --- |
| `400` | 操作名有误、参数校验失败、请求体超过 1 MiB、会话不可用或宿主报错。若 `dispatch` 新建会话后选模或投递失败，DSH 可能留下空会话，先按错误信息中的会话 ID 核实后再决定是否重试。 |
| `401` | 访问令牌无效或已在设置页重新生成，请重新读取最新令牌。 |
| `403` | `Host` 不是精确的 `127.0.0.1:端口`，或请求携带了 `Origin` 头（不支持浏览器请求）。 |
| `405` | 请求方法不是 `POST`。 |
| 连接失败 / 超时 | 核对设置页当前运行端口与服务状态；连接文件损坏时，在设置页重新启动服务即可重建配置（之后需同步更新客户端令牌）。若提交请求时未收到回执就断连，先到该实例的 DSH 界面核实是否已投递再决定是否重发。 |
