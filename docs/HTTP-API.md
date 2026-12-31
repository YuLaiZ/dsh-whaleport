# WhalePort HTTP API

[返回首页](../README.md) · [CLI](CLI.md) · **HTTP API** · [MCP](MCP.md) · [开发指南](DEVELOPMENT.md) · [English](HTTP-API.en.md)

在自己的脚本或程序里，通过本机 HTTP 接口给大肥鱼派活，查询进度、处理审批、获取结果和管理会话。

## 快速接入

1. 打开 DSH 插件 →「大肥鱼码头」→「设置」，确认「服务」显示「运行中」。
2. 在「接入方式」中切换到「HTTP API」。
3. 展开「调用示例」，点击「复制示例」获取当前实例的 `curl` 命令。

HTTP API 可以独立使用，无需安装 CLI 或配置 MCP。如果希望 AI 助手掌握任务派发、权限评估、审批处理和长任务跟进规则，可以同时安装 [HTTP API Skill](../skills/whaleport-http/SKILL.md)。

### 验证连接

点击「复制令牌」，在本机将示例中的 `<TOKEN>` 替换为当前实例的访问令牌，然后在终端执行。成功返回 DSH 已登记的工作区列表，即表示连接正常。

请勿将真实令牌粘贴到 AI 对话或公开日志中。

## 选择实例

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。

下方路径和示例默认连接 Desktop。连接 Web 时，把示例中的文件名改为 `connection.web.json`。端口和令牌必须来自同一个文件。只读字段 `profile` 和 `pid` 标识实例和进程。与 CLI 和 MCP stdio 通过 `--profile` 选择实例不同，HTTP API 直接连接所选连接文件对应的地址，不会在多实例间自动切换。

## 请求与认证

**请求规范**：
- 在接口地址（形如 `http://127.0.0.1:17431/v1`）后直接拼接 `/操作名` 发送 `POST`（不要加查询参数或末尾斜杠）。
- 请求头需包含 `Content-Type: application/json` 与 `Authorization: Bearer <TOKEN>`。
- 请求体为 JSON 对象，大小上限 1 MiB；仅接受本机非浏览器请求。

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

## 十五个操作

方括号表示可选字段。字符串不得为空白。`timeoutMs`、`limit` 为整数，`autoHandoff` 为布尔值，`respond` 还支持下文列出的布尔值和数组。拒绝额外字段。MCP 工具共用这套参数。

| 操作 | 请求字段 | 返回值说明 |
| --- | --- | --- |
| `workspaces` | `{}` | 工作区数组，每项含 `workspaceId`、`workspaceTitle`、`workspacePath`、DSH 0.4 下的 `workspaceAdditionalDirectories` 与 `sessionCount` |
| `models` | `[provider]` | 按 `provider` 分组的数组；每组含 `models` 或 `error`，每个模型含 `model`、`efforts` 及可选 `defaultEffort` |
| `permissions` | `[sessionId]` | 预设目录、可选的会话权限及 `preferencesVersion` / `preferencesError` |
| `preferences` | `{}` | 读取共享调用偏好，返回 `{ content, version, editable, profile }` |
| `setPreferences` | `content, expectedVersion` | 按逻辑版本校验更新或清空共享调用偏好（跨进程写锁，默认关闭外部写入） |
| `sessions` | `[cwd \| workspaceId], [query], [limit]` | 按最近活动排列的顶层会话轻量摘要，不激活冷会话 |
| `dispatch` | `cwd` 或 `workspaceId`（二选一）, `model, prompt, [effort], [permission], [title], [client], [interactionMode], [autoHandoff]` | 新建独立顶层会话并返回接收回执（含命中的 `workspaceId`）；工作区匹配被拒时不创建会话并按优先级返回候选 |
| `resume` | `sessionId, prompt, [model], [effort], [permission], [title], [client], [interactionMode], [autoHandoff], [mode]` | 向空闲、未归档的顶层会话追加消息，或用 `mode: steer` 向运行中会话插队纠偏 |
| `configure` | `sessionId`, `permission` / `interactionMode` / `autoHandoff` / `model` / `effort` 至少一项 | 运行态改配置后的生效值（含会话已记录的 `selection`）与最新快照 |
| `stop` | `sessionId, [agentId]` | 取消回执（`accepted` / `alreadyIdle` / 可选 `stoppedChildren`）与最新快照 |
| `status` | `sessionId` | 获取会话当前最新快照 |
| `progress` | `sessionId, [limit], [agentId], [sinceCursor]` | 只读返回最近步骤摘要、最新游标与（仅查根时）活跃子代理摘要；`limit` 取值 `1`–`50`，默认 `10` |
| `wait` | `sessionId, [timeoutMs]` | 等待回合结束后的快照、需关注的运行期错误或超时对象；预算 `1`–`1800000` ms，默认 `30000` |
| `result` | `sessionId` | 与 `status` 相同，有最终答复时包含 `reply` |
| `respond` | `sessionId`, `interactionId` / `callId`, 一种动作 | 结算或转交回执 |

**参数约束**：
- **`cwd` 与 `workspaceId`**：`dispatch` 二选一且互斥，同时传或都缺省均返回 HTTP 400 `Specify exactly one of cwd and workspaceId.`。按 `cwd` 派发时必须是绝对路径且真实存在的目录，并解析为物理路径：恰好 1 个工作区以该物理路径为主目录（`main-exact` 主目录精确匹配）时直接派发，即使存在父级工作区也不干扰；否则拒绝派发且不创建会话，按 `main-exact` → `additional-exact`（附加目录精确匹配）→ `main-ancestor`（主目录祖先）→ `additional-ancestor`（附加目录祖先）四层优先级全量召回候选工作区（祖先按路径由近到远，同级按注册表顺序，同一工作区去重取最高优先级），错误响应附带 `workspaces` 候选，请从中选出正确工作区后改传 `workspaceId` 重试；均未命中（0 个工作区覆盖该路径）或路径非绝对/不存在时报错不附带候选。按 `workspaceId` 派发时必须是 `workspaces` 返回的精确 ID，不存在时返回 `Unknown DSH workspaceId.`。建议与调用方当前工作区保持一致，不要擅自上浮到公共父目录工作区。
- **`model` 与 `effort`**：`model` 须使用 `models` 返回的完整 `provider/model` 路径；在 `dispatch` 与 `resume` 中传 `effort` 时必须同时传 `model`。`dispatch` 省略 `effort` 时会按模型默认值校验；`resume` 两者都省略时则沿用当前会话的选择。`configure` 可单独传 `effort` 以沿用会话当前模型（会话尚无模型记录时返回 HTTP 400），仅传 `model` 时回落至该模型默认强度。
- **发送前核验**：码头会在派发前核对宿主模型目录、解析后的配置与会话当前选择，任意一项无法确认都会直接报错拒绝发送（注：本机无法预知上游模型供应商内部路由故障）。
- **`autoHandoff`**：布尔值，控制 `whaleport` 模式下无人领取的交互是否在 60 秒后自动转交当前实例的 DSH 界面。新建默认 `true`；`resume` 与 `configure` 省略时保留旧值，显式传入则覆盖。`desktop` 模式无需计时。
- **`limit`**：`sessions` 的 `limit` 取值 `1`–`100`，默认 `20`；`progress` 的 `limit` 取值 `1`–`50`，默认 `10`。`sessions` 的 `cwd` 与 `workspaceId` 最多传一个（`cwd` 须为会话工作区的绝对路径，`workspaceId` 为 `workspaces` 返回的精确 ID），`query` 对标题做大小写不敏感匹配；`progress` 的 `sinceCursor` 为非负整数。

### 逐操作请求参数明细

所有请求体均严格拒绝额外字段（`additionalProperties: false`）；字符串参数不得为空或纯空白。

#### 发现：`workspaces` / `models` / `permissions` / `sessions`

- **`workspaces`**：传 `{}`，无请求字段。
- **`models`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `provider` | 否 | 非空字符串 | 全部供应商 | 供应商 ID，筛选模型目录。 |

- **`preferences`**：传 `{}`，无请求字段。返回 `{ content, version, editable, profile }`；偏好文件异常（超限/编码错误/不可读）时明确报错且不影响其余操作。
- **`setPreferences`**：需在当前实例 WhalePort 设置页开启外部修改开关（默认 `false`）。偏好为自由文本，由调用方 Agent 理解执行，服务端不强制执行且不自动拼接进下游提示词。

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `content` | 是 | 字符串（允许为空） | 无 | 完整 Markdown 正文（上限 16 KiB UTF-8），空或纯空白表示清空并删除文件。 |
| `expectedVersion` | 是 | 16 位小写 hex 或 `null` | 无 | 当前逻辑版本；文件不存在/空文件/全空白时为 `null`。 |

- **`permissions`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 否 | 非空字符串 | — | 顶层会话 ID；省略仅返回预设目录，传入同时返回 `current`。`options[]` 中带 `requiresConfirmation: true` 的预设须先向用户确认风险后再选用。 |

- **`sessions`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `cwd` | 否 | 非空字符串 | 不筛选 | 须等于会话工作区的绝对路径；与 `workspaceId` 互斥。 |
| `workspaceId` | 否 | 非空字符串 | 不筛选 | `workspaces` 返回的精确工作区 ID；与 `cwd` 互斥，不存在时返回 `Unknown DSH workspaceId.`。 |
| `query` | 否 | 非空字符串 | 不筛选 | 对标题做大小写不敏感子串匹配。 |
| `limit` | 否 | 整数 `1`–`100` | `20` | 最多返回的会话数量。 |

#### 派发与续用：`dispatch` / `resume`

- **`dispatch`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `cwd` | 二选一 | 非空字符串 | — | 绝对路径且真实存在，解析为物理路径后按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 四层优先级匹配（恰好 1 个 `main-exact` 直接派发，否则拒绝并附 `workspaces` 候选）；与 `workspaceId` 互斥。建议与调用方当前工作区保持一致，不要擅自上浮到公共父目录工作区。 |
| `workspaceId` | 二选一 | 非空字符串 | — | `workspaces` 返回的精确工作区 ID，与 `cwd` 互斥；不存在时返回 `Unknown DSH workspaceId.`。 |
| `model` | 是 | 非空字符串 | — | `models` 返回的完整 `provider/model` 路由。 |
| `prompt` | 是 | 非空字符串 | — | 完整任务文本，保留换行与约束。 |
| `effort` | 否 | 非空字符串 | 模型默认值 | 须为 `model` 支持的推理强度。 |
| `permission` | 否 | 非空字符串 | 宿主默认 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。 |
| `title` | 否 | 非空字符串 | 自动摘要 | 固定标题并关闭自动摘要，含前缀最多 80 UTF-8 字节。 |
| `client` | 条件必填 | 非空字符串 | — | 开启「客户端」标题前缀时必填（去方括号后最多保留 16 UTF-8 字节）。 |
| `interactionMode` | 否 | `"whaleport"` \| `"desktop"` | `"whaleport"` | 控制后续新交互归属；`desktop` 表示当前 DSH 实例界面。 |
| `autoHandoff` | 否 | 布尔值 | `true` | `whaleport` 模式下 60 秒无人领取自动转交当前实例的 DSH 界面。 |

- **`resume`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 空闲、未归档的顶层会话 ID。 |
| `prompt` | 是 | 非空字符串 | — | 追加的任务指令文本。 |
| `model` | 否 | 非空字符串 | 沿用原会话模型 | 完整 `provider/model` 路由。 |
| `effort` | 否 | 非空字符串 | 模型默认值 / 沿用 | 传 `effort` 时必须同时传 `model`。 |
| `permission` | 否 | 非空字符串 | 不修改 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。 |
| `title` | 否 | 非空字符串 | 不修改 | 含前缀最多 80 UTF-8 字节。 |
| `client` | 条件必填 | 非空字符串 | — | 开启「客户端」标题前缀且显式传入 `title` 时必填。 |
| `interactionMode` | 否 | `"whaleport"` \| `"desktop"` | 保留内存旧值 | 插件重载后内存路由丢失。 |
| `autoHandoff` | 否 | 布尔值 | 保留内存旧值 | 显式传入则覆盖旧值。 |
| `mode` | 否 | `"queue"` \| `"steer"` | `"queue"` | `steer` 允许在会话 `running`（含兄弟子代理运行中）时向主会话插队纠偏（`input-required` 与根会话自身重试期仍拒绝，子代理重试不拦截）。 |

#### 运行态控制：`configure` / `stop`

- **`configure`**（除 `sessionId` 外至少传一项）：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 目标顶层会话 ID。 |
| `permission` | 至少一项 | 非空字符串 | 不修改 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。 |
| `interactionMode` | 至少一项 | `"whaleport"` \| `"desktop"` | 不修改 | 切到 `desktop` 一次性转交该会话全部 WhalePort 挂起项。 |
| `autoHandoff` | 至少一项 | 布尔值 | 保留旧值 | 仅存于内存，插件重载后重置。 |
| `model` | 至少一项 | 非空字符串 | 不修改 | 完整 `provider/model`；仅传 `model` 回落至该模型默认强度。 |
| `effort` | 至少一项 | 非空字符串 | 不修改；指定新模型时使用该模型默认强度 | 目标或当前模型支持的强度；可单独传入沿用当前模型。 |

- **`stop`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 目标顶层会话 ID；子会话和侧会话被拒绝。 |
| `agentId` | 否 | 非空字符串 | 不传（停整棵树） | 仅中断该根会话树内的指定子代理，不动主会话与兄弟子代理；不在树内或目录不可读时返回 HTTP 400。对 `external` 子代理基于树级 `occupiedSlots > 0` 做 best-effort 中断。 |

#### 监控与结果：`status` / `progress` / `wait` / `result`

- **`status`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 顶层会话 ID。只读，不领取交互、不取消 60 秒自动转交计时。 |

- **`progress`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 目标顶层会话 ID。 |
| `limit` | 否 | 整数 `1`–`50` | `10` | 最多返回的步骤条数。 |
| `agentId` | 否 | 非空字符串 | 查根会话 | 根会话树内的子代理 ID（取自 `activeSubagents`）；不含 `external`。 |
| `sinceCursor` | 否 | 非负整数 | 不筛选 | 仅返回该游标之后的步骤（仅覆盖最近有限窗口）。 |

- **`wait`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 只有 `wait` 返回 `input-required` 且带对应 `interactionId` 才算领取。 |
| `timeoutMs` | 否 | 整数 `1`–`1800000` | `30000` | 单次请求等待预算，上限 30 分钟。 |

- **`result`**：

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 顶层会话 ID。只读，与 `status` 相同，有最终答复时包含 `reply`。 |

#### 待决交互：`respond`

`interactionId` 与 `callId` 必须二选一；6 组动作字段（`decision`、`approve`、`selected`/`custom`、`answers`、`cancel`、`handoffToDesktop`）必须单选其一。

| 字段 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 顶层 `rootSessionId`。 |
| `interactionId` | 二选一 | 非空字符串 | — | `source: "whaleport"` 的交互 ID。 |
| `callId` | 二选一 | 非空字符串 | — | 仅用于 `source: "continued"`；禁止配合 `decision`、`cancel`、`handoffToDesktop`。 |
| `decision` | 动作单选 | `"allow-once"` \| `"reject"` \| `"cancel"` | — | 工具审批决定；不得放行超出调用方当前会话权限的操作，超出时应升级给用户。 |
| `approve` | 动作单选 | 布尔值 | — | 批准或拒绝单个计划或权限题；不得批准超出调用方当前会话权限的提权，超出时应升级给用户。 |
| `feedback` | 否 | 非空字符串 | — | 仅用于拒绝计划时附带反馈，要求 `approve: false`；权限题不接受反馈文本。 |
| `selected` | 动作单选 | 不重复非空字符串数组（≥1 项） | — | 单题原始选项标签；可与 `custom` 组合。 |
| `custom` | 动作单选 | 非空字符串 | — | 单题自由文本答案；可与 `selected` 组合。 |
| `answers` | 动作单选 | 对象数组（≥1 项） | — | 元素为 `{id, selected?, custom?}`，`id` 唯一且至少含 `selected` 或 `custom`。 |
| `cancel` | 动作单选 | `true` | — | 取消阻塞提问。 |
| `handoffToDesktop` | 动作单选 | `true` | — | 将当前项单向转交当前实例的 DSH 界面。 |

## 权限、标题与接管

- `permissions` 返回 `available`、`defaultPreset`、`options`（带 `requiresConfirmation: true` 的条目需用户确认风险）。带顶层 `sessionId` 时还可读 `current.sessionId`、`current.preset`，已知非自定义预设另有 `sandbox`、`approval`。服务不可用时返回 `{"available":false,"defaultPreset":null,"options":[]}`。
- `permission` 使用 `options[].value`，不能设置 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。省略时不改宿主权限。只读评审显式传 `read-only`。权限、改名或投递失败后，先核实会话状态再重试，已应用的权限或标题可能保留。
- `title` 固定标题并关闭自动摘要，显式设置后回执含 `title` 和 `titleTruncated`（宿主返回值与请求的带前缀标题不同）。含前缀最多 80 个 UTF-8 字节。新建时省略标题且前缀开启，自动标题生成后尝试补前缀，用户改名会取消补写。
- 标题前缀支持多选，顺序固定为「WPort → 客户端 → 接入方式」。本地配置 `titlePrefixEnabled` 默认开启，`titlePrefixParts` 默认为 `["whaleport"]`。数组至少选一项，按 `whaleport`、`client`、`tool` 去重排序。旧版 `titlePrefixMode` 按单项读取。
- 开启标题前缀并勾选「客户端」时，`dispatch` 和显式传入 `title` 的 `resume` 必须提供客户端短名 `client`。普通 `resume` 无需提供。短名去掉方括号后最多保留 16 个 UTF-8 字节。必填时，缺失或清洗后为空会返回 HTTP 400，不创建会话也不发送消息。全选示例为 `[WPort][Codex][HTTP]`。`/v1` 识别 `X-WhalePort-Source` 的 `cli` 和 `mcp`，其他按 HTTP 标记。标签仅供识别来源。
- `interactionMode` 可选 `whaleport`（新建默认，接管主会话及子代理的新审批和提问）或 `desktop`。续用时省略保留内存中的路由，插件重载后需重新确认。回执和快照在可用时带 `permission`、`interactionMode` 和 `autoHandoff`；派发与续用回执另带实际接收请求的实例 `profile`。
- **60 秒自动转交**：`whaleport` 模式下每个新交互独立计时，60 秒内未被外部 `wait` 领取就自动转交当前实例的 DSH 界面（只改展示位置，绝不自动批准、提权或回答）。只有 `wait` 返回带该 `interactionId` 的 `input-required` 才算领取并停止计时（已领取后再断联不会重启 60 秒计时）；`status`、`result`、`sessions`、`progress` 以及内部检查保持只读，不领取也不取消计时。若通过 `status` 发现需要保留并向用户请示的审批，先调一次 `wait` 领取再询问。自动转交开关随插件重载重置。

<details>
<summary>展开查看：正常工作时（wait 已领取，不再触发 60 秒自动转交）</summary>

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as 调用方
    participant W as WhalePort
    participant D as DSH

    C->>W: 持续 wait
    D->>W: 产生审批请求
    W-->>C: input-required
    Note over W: 标记该交互已被领取，停止计时
    C->>U: 询问是否批准
    Note over U,C: WhalePort 不再自动转交，可在宿主请求仍有效时作答
    U-->>C: 同意
    C->>W: respond
    W->>D: 批准本次操作
    C->>W: 继续 wait
```

</details>

<details>
<summary>展开查看：调用方在领取交互前断联（开启自动转交，60 秒后转交界面）</summary>

```mermaid
sequenceDiagram
    participant C as 调用方
    participant W as WhalePort
    participant D as DSH
    participant U as 用户

    C->>W: dispatch
    W->>D: 开始执行
    Note over C: 领取交互前断联或退出
    Note over D: 任务继续执行
    D->>W: 产生审批请求
    Note over W: 等待 60 秒，始终无人经 wait 领取
    W->>D: 自动转交当前实例界面
    D->>U: 展示审批请求
    U-->>D: 用户处理
    Note over D: 继续执行
```

</details>

## 运行态控制与会话发现

- `configure` 接受 `sessionId` 加 `permission`、`interactionMode`、`autoHandoff`、`model`、`effort` 中至少一项（都不传返回 HTTP 400）。执行顺序：校验会话、预设与模型路由（`model` 须在目录内，`effort` 须受目标或当前模型支持；任一失败立即短路，不改权限、不切交互模式、不改自动转交、不转交挂起项）→ 应用权限并核实（失败则立即终止）→ 写入模型选择（`agent.model.select`，写入根会话 `model/selection`，不改全局默认）→ 更新 `interactionMode` 与 `autoHandoff` → 若切到 `desktop`，把该会话下全部 WhalePort 挂起项一次性转交（不受 `autoHandoff` 限制）。返回 `sessionId`、生效的 `permission` / `interactionMode` / `autoHandoff`、会话已记录的 `selection`（只要会话存在当前模型即附带；表示已记录的选择，运行中或等待审批时下一 step 生效，空闲时下次 `resume` 生效，不打断正在进行的请求或同一 step 内的重试——重试期要立即换模型仍需先 `stop` 再 `resume`）、`handedOffCount` 和最新快照。切回 `whaleport` 只接管后续新交互，已在界面弹出的旧请求留在原处；改权限不会自动放行已挂起的请求，之后请重新查看 `pendingDetails`（若挂起的是 PTC `run_code` 工具审批，DSH 宿主切换沙箱模式时可能直接中止原工具调用）。`permission` 随 DSH 会话持久化且仅作用于目标根会话，不改全局默认，也不承诺同步修改已存在的子代理；`interactionMode` 与 `autoHandoff` 仅存于 WhalePort 内存。
- `stop` 接受 `sessionId` 和可选的 `agentId`，默认取消当前活跃的根回合（保留排队消息）并向活跃后代子代理（含多层嵌套）发送中断信号；传 `agentId` 时仅中断该子代理，不动主会话与其他兄弟子代理。不停止 Workflow 或尚未启动完成的子代理。根回合取消或至少一个子代理中断被接受时返回 `accepted: true`（附带可选 `stoppedChildren` 列出已中断的子代理 ID）；根回合和活跃子代理均空闲或已卸载时返回 `accepted: false` 与 `alreadyIdle: true`。由于取消与中断均异步收敛，两者都附带最新聚合快照，不会返回 `stopped: true`，请结合 `status`、`activeChildren` 与 `occupiedSlots` 判断。会话不存在返回 HTTP 400；子会话和侧会话被拒绝。由于排队消息被保留，取消后可能已开始新回合，响应丢失时不要盲目重发 `stop`。
- `sessions` 接受可选的 `cwd`、`workspaceId`（与 `cwd` 互斥）、`query`、`limit`，返回 `{"sessions":[...]}`，按最近活动倒序，只列顶层、未归档会话，不逐个挂载 Agent 或读取完整事件。每项含 `sessionId`、`title`、`cwd`、可用时的 `workspaceId`、`running`（宿主的根回合布尔值，不等于聚合 `status`）、`updatedAt`，以及内存中尚存的 `interactionMode` / `autoHandoff` 和已挂载会话的 `permission`。用于回执丢失、上下文压缩或并发多任务时定位原会话；完整状态与报错仍经 `status` 查询。
- `progress` 接受 `sessionId` 与可选的 `limit`（`1`–`50`，默认 `10`）、`agentId`、`sinceCursor`（非负整数），只读返回最近落盘的步骤摘要：不领取交互、不取消 60 秒自动转交计时、不激活冷会话。`agentId` 为该根会话树内的子代理 ID（可取自 `activeSubagents`），用于钻取单个子代理；不属于该树、`external` 外部代理（无本地日志）或目录不可读的子代理返回 HTTP 400。`sinceCursor` 仅返回该游标之后的步骤，但只覆盖最近有限窗口。返回 `sessionId`、`agentId`、`cursor`、`lastActivityAt`（窗口为空时省略）、`steps` 与 `truncated`；仅查根会话时附带 `activeSubagents`（无活跃子代理时省略），每项含 `agentId`、可选 `name` 与 `label`、`mode` 和 `state`（`running` 或 `waiting-input`）。已结束的子代理不列出；运行中的 `external` 外部代理无本地 Session，不会出现（仍可通过 `status` 的 `occupiedSlots` 观测）。步骤类型：`turn-start`（`turn`）、`assistant`（`text`）、`tool-call`（`tool`、`summary`）、`tool-result`（`tool`，对应调用落在窗口外时改为 `callId`；`isError`、`summary`）、`job`（`kind`、`status`、`summary`）、`retry`（`retry`、可选 `errorCode` 与 `summary`）、`turn-end`（`reason`、可选 `summary`）。单条文本硬裁剪至 300 字符，总 `steps` 序列化超过 16 KB 时从最早步骤丢弃；`truncated: true` 表示发生裁剪、超出 `limit`，或窗口无法覆盖到 `sinceCursor`（不承诺无遗漏事件消费）。

```json
{"sessionId":"session-example","interactionMode":"desktop","autoHandoff":false}
```

```json
{"sessionId":"session-example","effort":"high"}
```

```json
{"sessionId":"session-example","agentId":"session-example","cursor":354,"lastActivityAt":1798017741038,"steps":[{"seq":354,"time":1798017741038,"type":"assistant","text":"Core entry point located; checking callers next."}],"truncated":false,"activeSubagents":[{"agentId":"session-child","name":"reviewer","label":"Check boundaries","mode":"continuable","state":"running"}]}
```

```json
{"sessionId":"session-example","accepted":true,"status":"running","activeChildren":[]}
```

```json
{"sessions":[{"sessionId":"session-example","title":"[WPort][Codex][HTTP] 测试评审","cwd":"/absolute/project","running":true,"updatedAt":1797912000000,"interactionMode":"whaleport","autoHandoff":true,"permission":"read-only"}]}
```

## 处理待决交互

`pending` 只列阻塞式交互（根会话为字符串 `"approval"`、`"question"` 或 `"other"`，子代理为 `{agentId, event}` 对象）。`pendingDetails` 另含非阻塞的 `continued` 后台提问：它们不会触发 `input-required`，任务运行时仍返回 `running`，完成后可读取 `completed` 和 `reply`，也可用 `resume` 续用空闲会话。查看结果后，可按需用 `respond` 补答仍活跃的提问。

`respond` 的 `sessionId` 使用顶层 `rootSessionId`，子代理由 `isSubagent`、`agentId` 和明细中的 `sessionId` 识别。只选一个定位字段和一种动作。

| `source` | 操作 |
| --- | --- |
| `whaleport` | 按 `interactionId` 处理 `approval`、`question` 或 `plan-review`。`handoffToDesktop: true` 仅转交当前项，不能撤回。 |
| `continued` | 按唯一 `callId` 回答仍活跃的后台提问，不支持工具裁决、取消或转交。 |
| `desktop` | `answerableRemotely: false`，请在该实例的 DSH 界面中处理。 |

工具审批先核对 `toolName` 和 `toolArgumentsPreview`。预览异步读取，可能缺失或截断，不能只凭 `reason` 放行，也不得放行超出调用方当前会话权限的操作（超出时应升级给用户）。`decision` 可选 `allow-once`、`reject`、`cancel`，对应 `settled` 的 `allowed-once`、`rejected`、`cancelled`。

单题可传 `selected`（不重复的原始选项标签数组）和/或 `custom`（文本），仅 `multiSelect` 允许多选。`answers` 数组须按 `questions` 的 `id` 每题答一次。单个计划或权限题可传布尔值 `approve`（不得批准超出调用方当前会话权限的提权），拒绝计划可附 `feedback`。权限题只能选一个精确标签，禁止自定义文本。`cancel: true` 可取消阻塞提问。

### `pendingDetails[]` 与 `questions[]` 字段说明

| 字段 | 说明 |
| --- | --- |
| `source` | `"whaleport"` \| `"desktop"` \| `"continued"`。 |
| `kind` | `"approval"` \| `"question"` \| `"plan-review"`；`desktop` 事件还可能为 `"other"`。 |
| `sessionId` | 实际产生交互的会话 ID。 |
| `rootSessionId` | 接受外部 `respond` 调用的顶层会话 ID。 |
| `agentId` | 实际 Agent 标识。 |
| `isSubagent` | 是否来自子代理。 |
| `interactionId` | WhalePort 持有的交互 ID；`desktop` 与 `continued` 来源为 `null`。 |
| `callId` | 宿主调用 ID，`continued` 后台提问的定位依据。 |
| `createdAt` | 可选，WhalePort 持有交互的创建时间戳（毫秒）。 |
| `answerableRemotely` | 布尔值，是否允许经 `respond` 远程处理。 |
| `toolName` | 可选，工具审批涉及的工具名。 |
| `toolArgumentsPreview` | 可选，异步读取的工具参数预览（超长截断，可能缺失）。 |
| `reason` / `displayReason` | 可选，宿主提供的审批原因与展示原因。 |
| `questions` | 可选，提问或计划评审的题目数组，结构见下表。 |
| `timed` | 可选，是否为带计时的提问。 |
| `note` | 可选，无法远程处理等补充说明。 |

`questions[]` 单题字段：

| 字段 | 说明 |
| --- | --- |
| `id` | 题目唯一标识，提交 `answers` 时按此字段匹配。 |
| `header` / `question` / `detail` | 题头、问题正文与可选补充说明。 |
| `options` | 选项数组；提交 `selected` 时须使用各选项的原始 `label` 精确匹配。 |
| `multiSelect` | 布尔值，仅 `true` 时允许为该题选择多个标签。 |
| `intent` | 可选，`intent.kind` 区分普通提问（缺失或其他）、计划评审（`"plan-review"`）与权限确认（`"approval"`）。仅单项 `plan-review` / `approval` 可用 `approve`；`feedback` 仅适用于拒绝计划，权限题禁止自定义文本。 |

**典型 `pendingDetails` 示例**

WhalePort 持有的工具审批：

```json
{"source":"whaleport","kind":"approval","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":"interaction-example","callId":"call-1","createdAt":1798017741000,"answerableRemotely":true,"toolName":"bash","toolArgumentsPreview":"{\"command\":\"npm test\"}","reason":"Run tests"}
```

已转交当前 DSH 界面的审批：

```json
{"source":"desktop","kind":"approval","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":null,"answerableRemotely":false,"note":"Inspect and respond in the DSH interface for this instance."}
```

可后台补答的 `continued` 提问：

```json
{"source":"continued","kind":"question","sessionId":"session-example","rootSessionId":"session-example","agentId":"session-example","isSubagent":false,"interactionId":null,"callId":"call-2","timed":true,"answerableRemotely":true,"questions":[{"id":"scope","header":"范围","question":"检查哪个目录？","options":[{"label":"src"}],"multiSelect":false}]}
```

```json
{"sessionId":"session-example","interactionId":"interaction-example","answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"UTF-8"}]}
```

回执含 `sessionId`、定位字段、`source`、`kind`、`status` 和 `settled`。正常应答为 `responded`，问答结算为 `answered`，取消为 `cancelled`。转交返回 `handed-off`、`settled: "handed-off-to-desktop"` 和 `handedOffToDesktop: true`。并发应答提示已结算或找不到交互时，重新查 `status`，不要重放旧请求。

## 回执和状态

以下是缩短 ID 后的接收回执示例（`accepted` 表示宿主已收到指令，`profile` 是实际接收请求的实例）：

```json
{
  "sessionId": "session-example",
  "requestId": "request-example",
  "status": "accepted",
  "selection": {"provider": "demo", "model": "review", "reasoningEffort": "max"},
  "permission": "read-only",
  "interactionMode": "whaleport",
  "autoHandoff": true,
  "workspaceId": "workspace-example",
  "profile": "desktop"
}
```

- 后续请使用 `sessionId` 查询最新回合，不支持按 `requestId` 回溯历史答复；重开原会话时按保存的 `profile` + `sessionId` 查 `status`，回执丢失或并发多任务时再用 `sessions` 定位。
- 任务运行或等待期间，不要向同一个 `sessionId` 追加消息或切换模型；运行中纠偏用 `configure` / `stop`。
- 快照字段包含 `sessionId`、`status`、`cursor`（事件游标）、`activeChildren`（活跃子代理 ID）、`occupiedSlots`（占用槽数）、`workflows`（含 `id`、`owner`、`status`、`startedAt`）和 `pending`（阻塞式交互列表）；按状态可能附带 `lastEventAt`、`reason`、`reply`（`selection` 中的 `reasoningEffort` 也可能省略）、`permission`、`interactionMode`、`autoHandoff`、`error` 和 `runtimeErrors`。
- **错误透传**：回合因错误终止时 `status` 为 `failed`、`reason` 为 `error`，并附带宿主 `LlmFailure` 的 6 个字段 `error`（`message` 原文、`code`、HTTP `status`、`providerRetryAfterMs`、`requestId`、`offloadImages`，均可选）。宿主仍在重试或子代理终态失败而根回合继续运行时，快照保持真实 `running` 并附带 `runtimeErrors` 数组，每项含来源 `sessionId`、`rootSessionId`、`isSubagent`、`retrying` 与 `error`，重试中另含 `retryId`、`retry`、`maxRetries`、`delayMs`、`provider`。`wait` 遇到未通知过的 `runtimeErrors` 会优先于继续等待立即返回；同一错误只通知一次，`status` / `result` 始终可见，内容实质变化会再次通知，任意 `turn/end` 清理重试记录。

```json
{"sessionId":"session-example","status":"failed","reason":"error","error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000}}
```

```json
{"sessionId":"session-example","status":"failed","reason":"error","error":{"message":"You have exceeded your current usage quota. Your quota will reset at 20:00.","code":"QUOTA","status":429}}
```

```json
{"sessionId":"session-example","status":"running","runtimeErrors":[{"sessionId":"session-example","rootSessionId":"session-example","isSubagent":false,"retrying":true,"retryId":"retry-7","retry":2,"maxRetries":5,"delayMs":4000,"error":{"message":"Rate limit exceeded. Please retry after 30 seconds.","code":"RATE_LIMIT","status":429,"providerRetryAfterMs":30000}}]}
```

两个 429 示例分别是对话式临时限流（有 `providerRetryAfterMs`、原文要求稍后重试）与额度耗尽（原文说明配额用尽）；即使供应商措辞导致 `code` 仍为 `RATE_LIMIT` 或 `UNKNOWN`，也应以原文为准，不得仅凭 429 认定额度耗尽。确认额度耗尽时立即告知受影响的会话、模型和状态并询问下一步，保留原会话；未经用户决定不重试、不切换模型/供应商/账户、不降推理强度、不重新派发或自行接管。宿主仍在重试时不可直接 `resume`；用户要暂停只 `stop`；仅当用户明确要求切换模型继续时，先 `stop` 确认可续用再 `resume`。

| `status` | 含义与下一步建议 |
| --- | --- |
| `running` | 主回合、消息队列、子代理或 Workflow 仍在运行，或读取期间游标有推进。继续调用 `wait`。 |
| `running` 且 `runtimeErrors` 非空 | 宿主仍在重试或子代理失败。结合错误原文判断原因后再决定是否继续 `wait`；宿主重试中不可 `resume`。 |
| `input-required` | 检查 `pendingDetails`，按来源处理后继续 `wait`。只有 `wait` 返回的交互才算已领取并停止 60 秒计时。 |
| `completed` | 任务已完成，读取 `reply` 中的本回合最终文本并核实结果。 |
| `failed` | 检查 `reason`、`error`（如有）及 DSH 会话记录（含失败或被中止的 Workflow）。 |
| `unknown` | 无法确认完整答复或 Workflow 结局，请先去该实例的 DSH 界面核对。 |
| `timeout` | 返回 `sessionId`、`status`，可能附带 `permission`、`interactionMode` 和 `autoHandoff`。任务继续，用同一 ID 再次 `wait`。 |

**`wait` 行为细节**：
- 轮询约每秒一次，遇到需要人工交互时立即返回；客户端 HTTP 超时设置应大于传入的 `timeoutMs`。
- 主回合转为空闲后，会观察约 4 秒确认状态和游标不再变化才判为稳定（已经静止的历史会话可提前返回）。
- 实时状态包含宿主上报的后代 Workflow，但历史事件补查仅覆盖顶层会话当前回合；如需排查已释放子代理自身的 Workflow，请在该实例的 DSH 界面查看该子代理的历史记录。

### 核心响应结构字段表

#### 接收回执（`dispatch` / `resume`）

| 字段 | 说明 |
| --- | --- |
| `sessionId` | 目标或新建的顶层会话 ID。 |
| `requestId` | 本次提交的 UUID 请求标识（不支持按 `requestId` 回溯历史答复）。 |
| `status` | 固定为 `"accepted"`（宿主已收到指令）。 |
| `selection` | `{provider, model, reasoningEffort?}`，实际校验并写入会话的模型选择。 |
| `permission` | 可选，当前会话生效的权限预设。 |
| `interactionMode` | 可选，当前交互归属（`"whaleport"` 或 `"desktop"`）。 |
| `autoHandoff` | 可选，当前 60 秒自动转交开关。 |
| `title` / `titleTruncated` | 可选，仅显式传 `title` 时返回；`titleTruncated` 表示宿主返回值与带前缀请求不同。 |
| `workspaceId` | 可选，仅 `dispatch` 成功时返回，本次派发命中的工作区 ID。 |
| `mode` | 可选，仅 `resume` 传 `mode: "steer"` 时返回 `"steer"`。 |
| `profile` | 可选，实际接收请求的实例名（如 `"desktop"` / `"web"`）。 |

#### 会话快照（`status` / `result` / `wait` / `stop` / `configure` 附带）

| 字段 | 说明 |
| --- | --- |
| `sessionId` | 顶层会话 ID。 |
| `status` | `"running"` \| `"input-required"` \| `"completed"` \| `"failed"` \| `"unknown"` \| `"timeout"`。 |
| `cursor` | 宿主事件游标。 |
| `activeChildren` | 活跃子代理 ID 数组。 |
| `occupiedSlots` | 占用槽数（含启动/停止阶段及 `external` 外部代理）。 |
| `workflows` | Workflow 数组，每项含 `id`、`owner`、`status`、`startedAt`。 |
| `pending` | 阻塞式待决交互列表。 |
| `pendingDetails` | 待决交互明细（除阻塞项外还包含非阻塞的 `continued` 后台提问）。 |
| `lastEventAt` | 可选，最近事件时间戳。 |
| `reason` | 可选，终态原因（如 `"error"`、`"workflow"`）。 |
| `reply` | 可选，`result` / `status` / `wait` 在 `completed` 时返回本回合最终文本。 |
| `permission` / `interactionMode` / `autoHandoff` | 可选，可用时附带。 |
| `error` | 可选，根回合终态失败时透传的宿主 `LlmFailure` 对象。 |
| `runtimeErrors` | 可选，运行期重试或子代理失败数组。 |

#### 错误对象 `error` 与 `runtimeErrors[]`

| 对象 | 字段 | 说明 |
| --- | --- | --- |
| `error` | `message`, `code`, `status`, `providerRetryAfterMs`, `requestId`, `offloadImages` | 全部可选，原样白名单透传宿主 `LlmFailure`（`status` 为 HTTP 状态码）。 |
| `runtimeErrors[]` | `sessionId`, `rootSessionId`, `isSubagent`, `retrying`, `error` | 来源会话、归属根会话、是否子代理、是否仍在重试及 `error` 对象。 |
| `runtimeErrors[]`（重试中附带） | `retryId`, `retry`, `maxRetries`, `delayMs`, `provider` | 仅重试期或宿主提供时存在。 |

#### `configure` / `stop` / `respond` / `sessions` 专属回执字段

| 操作 | 专属字段 |
| --- | --- |
| `configure` | `sessionId`、生效的 `permission` / `interactionMode` / `autoHandoff`、已记录的 `selection`（存在当前模型时附带）、`handedOffCount`（切 `desktop` 实际转交数量），以及最新快照全部字段。 |
| `stop` | `sessionId`、`accepted`（根取消或至少一个子代理中断被接受为 `true`，均空闲/已卸载为 `false`）、可选 `alreadyIdle: true`、可选 `stoppedChildren`（已中断的子代理 ID 列表），以及最新快照全部字段。 |
| `respond` | `sessionId`、`interactionId` 或 `callId`、`source`、`kind`、`status`（`"responded"` 或 `"handed-off"`）、`settled`（`"allowed-once"` / `"rejected"` / `"cancelled"` / `"answered"` / `"handed-off-to-desktop"`），转交另含 `handedOffToDesktop: true`。 |
| `sessions` | `sessions[]`，每项含 `sessionId`、`title`、`cwd`、可用时的 `workspaceId`、`running`（宿主根回合布尔值）、`updatedAt`，以及可用时的 `interactionMode`、`autoHandoff`、`permission`。 |

#### `progress` 响应字段与步骤类型

| 字段 | 说明 |
| --- | --- |
| `sessionId` / `agentId` | 顶层会话 ID 与实际查询的目标 ID（查子代理时 `agentId` 为该子代理 ID）。 |
| `cursor` | 本次读取到的最新事件游标。 |
| `lastActivityAt` | 可选，窗口最后一条事件时间（窗口为空时省略）。 |
| `steps` | 裁剪后的步骤摘要数组（单条文本 ≤ 300 字符，总序列化 ≤ 16 KB）。 |
| `truncated` | 布尔值，表示发生文本/体积裁剪、超出 `limit`，或窗口未能覆盖 `sinceCursor`。 |
| `activeSubagents` | 可选，仅查根会话且存在活跃子代理时附带，每项含 `agentId`、可选 `name` / `label`、`mode`、`state`（`"running"` \| `"waiting-input"`）。 |

| `steps[].type` | 附加字段 |
| --- | --- |
| `turn-start` | `turn` |
| `assistant` | `text` |
| `tool-call` | `tool`, 可选 `summary` |
| `tool-result` | `isError`, `tool`（调用在窗口外时改为 `callId`）, 可选 `summary` |
| `job` | `kind`, `status`, 可选 `summary` |
| `retry` | `retry`, 可选 `errorCode`, 可选 `summary` |
| `turn-end` | `reason`, 可选 `summary` |

`steps[]` 公共字段：

| 字段 | 说明 |
| --- | --- |
| `seq` | 该步骤对应的宿主事件序号。 |
| `time` | 该步骤对应的宿主事件时间戳（毫秒）。 |
| `type` | WhalePort 映射后的步骤类型，取值见上表。 |

游标与窗口语义：`cursor` 是本次读取到的宿主事件游标，`seq` 是单个可见步骤对应的事件序号，两者之间以及相邻可见步骤之间的 `seq` 不必连续；即使本次 `steps` 为空，`cursor` 也可能推进。根会话与不同子代理应分别保存各自的游标。`truncated` 表示文本/体积裁剪、超出 `limit` 或窗口无法覆盖到 `sinceCursor`，不承诺无遗漏事件消费。

## 常见状态码与排查

HTTP 返回 `200` 时仍需检查 JSON 中的业务 `status` 或模型分组的 `error` 字段。错误响应格式统一为 `{"error":"…"}`。

| HTTP 状态码 / 现象 | 常见原因与处理方式 |
| --- | --- |
| `400` | 参数校验失败、请求体超过 1 MiB、会话不可用或宿主报错。`dispatch` 工作区匹配被拒时返回 `{"error":"…","workspaces":[...]}`，候选按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 排序，每条含 `workspaceId`、`workspaceTitle`、`workspacePath`、`workspaceAdditionalDirectories`（DSH 0.4 始终含，DSH 0.3 省略）、`match`、`matchedDirectory`（始终返回）与 `sessionCount`；无候选或路径非法时仅返回 `{"error":"…"}`。若 `dispatch` 新建会话后选模或投递失败，DSH 可能留下空会话，先按错误信息中的会话 ID 核实后再决定是否重试。 |
| `401` | 访问令牌无效或已在设置页重新生成，请重新读取最新令牌。 |
| `403` | `Host` 不是精确的 `127.0.0.1:端口`，或请求携带了 `Origin` 头（不支持浏览器请求）。 |
| `404` | 未知路径或操作名（返回 `{"error":"Unknown operation."}`）。 |
| `405` | 请求方法不是 `POST`。 |
| 连接失败 / 超时 | 核对设置页当前运行端口与服务状态；连接文件损坏时，在设置页重新启动服务即可重建配置（之后需同步更新客户端令牌）。若提交请求时未收到回执就断连，先到该实例的 DSH 界面核实是否已投递再决定是否重发。 |
