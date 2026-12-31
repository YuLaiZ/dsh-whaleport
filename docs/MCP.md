# WhalePort MCP

[返回首页](../README.md) · [CLI](CLI.md) · [HTTP API](HTTP-API.md) · **MCP** · [开发指南](DEVELOPMENT.md) · [English](MCP.en.md)

让 Claude Code、Cursor、Codex 等支持 MCP 的 AI 助手直接给本机的大肥鱼派活，查进度、处理审批、拿结果、继续原会话。

## 快速接入

1. 打开 DSH 插件 →「大肥鱼码头」→「设置」，确认「服务」显示「运行中」。
2. 在「接入方式」中切换到「MCP」。
3. 根据客户端支持的传输方式复制配置，添加到 MCP 客户端中。日常使用推荐 `stdio`。

如果希望 AI 助手掌握任务派发、权限评估、审批处理和长任务跟进规则，可以同时安装 [MCP Skill](../skills/whaleport-mcp/SKILL.md)。

### 选择传输方式

两种方式提供的工具完全一致：

| 传输方式 | 适用场景 | 配置方式 |
| --- | --- | --- |
| **stdio**（推荐） | 本地桌面客户端（如 Claude Code、Cursor、Codex） | 客户端直接启动，无需手动配置令牌，支持「复制给 AI」自动配置 |
| **Streamable HTTP** | 需要通过本机 HTTP URL 接入的客户端 | 点击「复制配置」（含当前地址和令牌），手动粘贴到客户端设置 |

在设置页点击「查看配置 JSON」即可展开查看生成的配置格式（具体合并位置以各客户端配置文件为准）。

## 选择实例

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。Desktop 使用内置 Node.js。找不到内置运行时时，Web 使用启动服务的 Node.js。

设置页生成的 `stdio` 配置始终绑定当前实例。`args` 末尾包含 `"--profile", "<profile>"`，例如 Desktop 使用 `"--profile", "desktop"`，Web 使用 `"--profile", "web"`。每次调用工具都会重新检查指定实例，停服后不会切换到其他实例。

手动运行 `whaleport mcp` 时，只有一个实例运行可省略 `--profile`。多个实例运行时，命令会列出名称，请用 `--profile <name>` 指定目标。Streamable HTTP 请从目标实例复制地址与令牌。

## stdio

点击「复制给 AI」，把说明直接发给支持 MCP 的 AI 客户端即可让它自动完成配置；如果需要重启或重载客户端才能生效，助手会提示你。

如果需要手动填写，请点击「复制配置」（会自动填入本机的实际绝对路径）。`stdio` 模式由客户端用 DSH 使用的 Node.js 直接启动，**无需先安装 CLI**；但如果后续移动了 DSH 或插件目录，需要重新复制配置。

**macOS 配置结构示例**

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

**Windows 配置结构示例**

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

切换到「Streamable HTTP」后点击「复制配置」。设置页的 JSON 预览用 `<TOKEN>` 隐藏了令牌，复制时会填入当前运行地址和真实访问令牌，请直接粘贴到可信客户端的设置中，不要把令牌贴进 AI 对话（如需 AI 自动配置，请切回 `stdio`）。

如果更换了服务端口或重新生成了令牌，需要重新复制配置并重载客户端。该入口仅接受本机无状态 JSON POST 请求，不提供旧版 SSE 传输（完整认证与大小限制见 [HTTP API 手册](HTTP-API.md)）。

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

## 验证连接

配置完成并重启/重载客户端后，可以通过以下两步确认已经真正连上本机 DSH：

1. 检查客户端的 MCP 工具列表，确认 `whaleport` 下出现了 `workspaces`、`models`、`permissions`、`sessions`、`dispatch`、`resume`、`configure`、`stop`、`status`、`progress`、`wait`、`result`、`respond`、`preferences`、`setPreferences` 共 15 个工具。
2. 在对话里让 AI 帮你“查询一下 DSH 当前有哪些工作区和可用模型”，确认能返回实际列表（`stdio` 模式下仅列出工具名还不足以说明已连上服务）。

## 完整工具与参数参考

### 通用校验规则

- 所有工具入参均为 JSON 对象，严格拒绝额外字段（`additionalProperties: false`）。
- 所有字符串参数不得为空或纯空白；单次请求体上限 1 MiB。
- MCP 单次 `wait` 上限为 30 分钟（`timeoutMs` 整数 `1`–`1800000`）。

### 15 个工具总览

| 工具名 | 用途 | 必填参数 | 可选参数 |
| --- | --- | --- | --- |
| `workspaces` | 列出已登记的工作区 | 无 | 无 |
| `models` | 列出模型路由与支持的推理强度 | 无 | `provider` |
| `permissions` | 列出权限预设目录，可选查询会话当前权限及 `preferencesVersion` / `preferencesError` | 无 | `sessionId` |
| `preferences` | 只读获取共享调用偏好、版本号、可编辑状态与当前 `profile` | 无 | 无 |
| `setPreferences` | 按版本校验更新或清空共享调用偏好（需开启当前实例外部修改开关） | `content`, `expectedVersion` | 无 |
| `sessions` | 按最近活动轻量列出顶层未归档会话 | 无 | `cwd`, `workspaceId`, `query`, `limit` |
| `dispatch` | 新建顶层会话并异步提交任务 | `cwd` / `workspaceId`（二选一）, `model`, `prompt` | `effort`, `permission`, `title`, `client`, `interactionMode`, `autoHandoff` |
| `resume` | 向空闲顶层会话追加新指令，或用 `mode: steer` 向运行中会话插队纠偏 | `sessionId`, `prompt` | `model`, `effort`, `permission`, `title`, `client`, `interactionMode`, `autoHandoff`, `mode` |
| `configure` | 运行态修改权限、交互归属、自动转交、模型或推理强度 | `sessionId` + 以下至少一项 | `permission`, `interactionMode`, `autoHandoff`, `model`, `effort` |
| `stop` | 取消会话当前活跃的回合与活跃子代理，或单停指定子代理 | `sessionId` | `agentId` |
| `status` | 只读查看聚合快照与运行期错误 | `sessionId` | 无 |
| `progress` | 只读查看最新步骤摘要与活跃子代理 | `sessionId` | `limit`, `agentId`, `sinceCursor` |
| `wait` | 等待回合、子代理与 Workflow 收工或返回待决交互 | `sessionId` | `timeoutMs` |
| `result` | 只读读取最新状态与最终答复 | `sessionId` | 无 |
| `respond` | 答复或转交一项待决交互 | `sessionId` + 一个定位字段 + 一种动作 | `interactionId`, `callId`, `decision`, `answers`, `selected`, `custom`, `approve`, `feedback`, `cancel`, `handoffToDesktop` |

### 发现工具：`workspaces` / `models` / `permissions` / `sessions`

#### `workspaces`

无参数（传 `{}`）。返回已登记的 DSH 工作区数组，每项含 `workspaceId`（工作区 ID，原 `id`）、`workspaceTitle`（工作区标题，原 `title`）、`workspacePath`（主目录物理路径，原 `path`）、`workspaceAdditionalDirectories`（附加目录字符串数组，仅 DSH 0.4——宿主提供 `defaultEnvironmentId` 与 `environments.get`——时始终返回，无附加目录为 `[]`，已剔除主目录并按首次出现去重，DSH 0.3 省略）与 `sessionCount`（未归档会话数量，排除 `archivedSessionIds`）。

#### `models`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `provider` | 否 | 非空字符串 | 全部供应商 | 供应商 ID，用于筛选模型目录。 |

#### `permissions`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 否 | 非空字符串 | — | 顶层会话 ID。传 `{}` 仅列预设目录；传入时同时查询 `current.preset`（已知非自定义预设另含 `sandbox`、`approval`）。`options[]` 中带 `requiresConfirmation: true` 的预设须先向用户确认风险后再选用。 |

#### `preferences`

无参数（传 `{}`，标 `readOnlyHint: true`）。返回 `{ content, version, editable, profile }`。

#### `setPreferences`

标 `readOnlyHint: false`。需在当前实例 WhalePort 设置页开启外部修改开关（默认关闭）。偏好为自由文本，由调用方 Agent 按 Skill 理解执行，服务端不强制执行且不自动拼接进下游提示词。

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `content` | 是 | 字符串（允许为空） | 无 | 完整 Markdown 正文（上限 16 KiB UTF-8），空或纯空白表示清空并删除文件。 |
| `expectedVersion` | 是 | 16 位小写 hex 或 `null` | 无 | 当前逻辑版本；文件不存在/空文件/全空白时为 `null`。 |

#### `sessions`

按最近活动倒序返回 `{"sessions":[...]}`，不激活冷会话。每项含 `sessionId`、`title`、`cwd`、可用时的 `workspaceId`、`running`（宿主根回合布尔值，不等于聚合 `status`）、`updatedAt`，以及内存中尚存的 `interactionMode` / `autoHandoff` 和已挂载会话的 `permission`。

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `cwd` | 否 | 非空字符串 | 不筛选 | 须为会话工作区的绝对根目录路径；与 `workspaceId` 互斥。 |
| `workspaceId` | 否 | 非空字符串 | 不筛选 | `workspaces` 返回的精确工作区 ID；与 `cwd` 互斥，不存在时报 `Unknown DSH workspaceId.`。 |
| `query` | 否 | 非空字符串 | 不筛选 | 对标题做大小写不敏感子串匹配。 |
| `limit` | 否 | 整数 `1`–`100` | `20` | 最多返回的会话数。 |

### 派发与续用工具：`dispatch` / `resume`

#### `dispatch`

新建顶层会话并异步提交任务，回执附带实际接收请求的实例 `profile`（以及 `interactionMode`、`autoHandoff`、`permission`）和本次派发命中的 `workspaceId`。`cwd` 与 `workspaceId` 二选一且互斥，同时传或都缺省均报错 `Specify exactly one of cwd and workspaceId.`。

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `cwd` | 二选一 | 非空字符串 | — | 绝对路径且真实存在，解析为物理路径后按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 四层优先级匹配（恰好 1 个 `main-exact` 直接派发，否则拒绝并附 `workspaces` 候选）；与 `workspaceId` 互斥。建议与调用方当前工作区保持一致，不要擅自上浮到公共父目录工作区。 |
| `workspaceId` | 二选一 | 非空字符串 | — | `workspaces` 返回的精确工作区 ID，与 `cwd` 互斥；不存在时报 `Unknown DSH workspaceId.`。 |
| `model` | 是 | 非空字符串 | — | `models` 返回的完整 `provider/model` 路由。 |
| `prompt` | 是 | 非空字符串 | — | 完整任务文本，保留换行与约束。 |
| `effort` | 否 | 非空字符串 | 模型默认值 | 须为 `model` 支持的推理强度。 |
| `permission` | 否 | 非空字符串 | 宿主默认 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。 |
| `title` | 否 | 非空字符串 | 自动摘要 | 固定标题并关闭自动摘要，含前缀最多 80 UTF-8 字节；回执含 `title`、`titleTruncated`。 |
| `client` | 条件必填 | 非空字符串 | — | 启用「客户端」标题前缀时必填（短名）。 |
| `interactionMode` | 否 | `"whaleport"` \| `"desktop"` | `"whaleport"` | 控制后续新交互归属；`desktop` 表示当前 DSH 实例界面。 |
| `autoHandoff` | 否 | 布尔值 | `true` | 控制 `whaleport` 模式下无人领取的交互是否在 60 秒后自动转交当前实例的 DSH 界面。 |

#### `resume`

向空闲、未归档的顶层会话追加新指令（或传 `mode: "steer"` 向运行中会话插队纠偏），并返回回执（附带 `profile`）。

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 顶层会话 ID。 |
| `prompt` | 是 | 非空字符串 | — | 追加指令文本。 |
| `model` | 否 | 非空字符串 | 沿用原会话模型 | `models` 返回的完整 `provider/model` 路由。 |
| `effort` | 否 | 非空字符串 | 模型默认值 / 沿用 | 传 `effort` 时必须同时传 `model`。 |
| `permission` | 否 | 非空字符串 | 不修改 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。 |
| `title` | 否 | 非空字符串 | 不修改 | 固定标题并关闭自动摘要，含前缀最多 80 UTF-8 字节。 |
| `client` | 条件必填 | 非空字符串 | — | 启用「客户端」标题前缀且显式传入 `title` 时必填。 |
| `interactionMode` | 否 | `"whaleport"` \| `"desktop"` | 保留内存旧值 | 插件重载后内存路由丢失，关心归属时请显式传入。 |
| `autoHandoff` | 否 | 布尔值 | 保留内存旧值 | 显式传入则覆盖旧值。 |
| `mode` | 否 | `"queue"` \| `"steer"` | `"queue"` | `steer` 允许在会话 `running`（含兄弟子代理运行中）时向主会话插队纠偏（`input-required` 与根会话自身重试期仍拒绝，子代理重试不拦截）。 |

### 运行态控制工具：`configure` / `stop`

#### `configure`

运行态修改顶层会话配置。**除 `sessionId` 外至少传一项。**

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 目标顶层会话 ID。 |
| `permission` | 至少一项 | 非空字符串 | 不修改 | 取自 `permissions` 的 `options[].value`，禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。改权限不会自动放行已挂起的请求，之后请重新查看 `pendingDetails`（若挂起的是 PTC `run_code` 工具审批，DSH 宿主切换沙箱模式时可能直接中止原工具调用）。 |
| `interactionMode` | 至少一项 | `"whaleport"` \| `"desktop"` | 不修改 | 切到 `desktop` 会把该会话下全部 WhalePort 挂起项一次性转交当前实例的 DSH 界面并返回 `handedOffCount`；切回只接管后续新交互。 |
| `autoHandoff` | 至少一项 | 布尔值 | 保留旧值 | 仅存于内存，插件重载后重置。 |
| `model` | 至少一项 | 非空字符串 | 不修改 | 完整 `provider/model` 路由；单独传 `model` 时回落至该模型默认强度。 |
| `effort` | 至少一项 | 非空字符串 | 不修改；指定新模型时使用该模型默认强度 | 目标或当前模型支持的强度；可单独传入以沿用当前模型（会话无模型记录时报错）。 |

`configure` 先校验预设与模型路由（任一失败立即短路，不改权限、不切交互模式、不改自动转交、不转交挂起项），再应用权限。传 `model` / `effort` 时写入根会话的 `model/selection`（不改全局默认），结果中的 `selection` 表示会话已记录的选择：运行中或等待审批时下一 step 生效，空闲时下次 `resume` 生效，不打断当前请求或同一 step 内的重试（重试期要立即换模型仍需先 `stop` 再 `resume`）。

#### `stop`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 取消当前活跃的根回合与活跃子代理（保留排队消息）。 |
| `agentId` | 否 | 非空字符串 | 不传（停整棵树） | 仅中断该根会话树内的指定子代理，不动主会话与兄弟子代理；不在树内或目录不可读时报错。对 `external` 子代理基于树级 `occupiedSlots > 0` 做 best-effort 中断。 |

返回 `accepted: true`（可选 `stoppedChildren` 列出已中断的子代理 ID），或目标范围（根回合与活跃子代理，或指定的单个子代理）均已空闲/已卸载时返回 `accepted: false` 与 `alreadyIdle: true`；不停止 Workflow 或尚未启动完成的子代理。两者都附带最新快照，取消与中断异步收敛，请结合 `status`、`activeChildren` 和 `occupiedSlots` 判断。

### 监控与结果工具：`status` / `progress` / `wait` / `result`

#### `status`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 只读返回聚合快照，不领取交互、不取消 60 秒计时。 |

#### `progress`

只读返回最近落盘的步骤摘要（`turn-start`、`assistant`、`tool-call`、`tool-result`、`job`、`retry`、`turn-end`，单条文本裁剪至 300 字符、总步骤 16 KB）、最新 `cursor` 与 `lastActivityAt`；查根会话时另附活跃子代理 `activeSubagents`（`agentId`、可选 `name` / `label`、`mode`、`state` 为 `running` 或 `waiting-input`，无活跃则省略；已结束的子代理不列出，运行中的 `external` 外部代理因无本地 Session 不会出现，仍可通过 `status` 的 `occupiedSlots` 观测）。

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 目标顶层会话 ID。 |
| `limit` | 否 | 整数 `1`–`50` | `10` | 最多返回的步骤条数。 |
| `agentId` | 否 | 非空字符串 | 查根会话 | 取自 `activeSubagents`，钻取单个子代理；不属于该树、`external` 或目录不可读时返回错误。 |
| `sinceCursor` | 否 | 非负整数 | 不筛选 | 只取游标之后的步骤（仅覆盖最近有限窗口）；无法覆盖或发生裁剪时 `truncated: true`。 |

#### `wait`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 只有 `wait` 返回 `input-required` 且带该 `interactionId` 时才算领取交互并停止 60 秒计时。 |
| `timeoutMs` | 否 | 整数 `1`–`1800000` | `30000` | 单次等待预算上限 30 分钟；客户端工具超时应大于 `timeoutMs`。 |

#### `result`

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 只读，与 `status` 相同，有最终答复时包含 `reply`。 |

### 待决交互工具：`respond`

使用顶层 `rootSessionId` 作为 `sessionId`。**`interactionId` 与 `callId` 必须二选一；以下 6 组动作必须单选其一。**

| 参数 | 必填 | 类型 / 范围 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `sessionId` | 是 | 非空字符串 | — | 顶层 `rootSessionId`。 |
| `interactionId` | 二选一 | 非空字符串 | — | `source: "whaleport"` 的交互 ID。 |
| `callId` | 二选一 | 非空字符串 | — | 仅用于 `source: "continued"` 的后台提问；不可与 `decision`、`cancel`、`handoffToDesktop` 同时使用。 |
| `decision` | 动作单选 | `"allow-once"` \| `"reject"` \| `"cancel"` | — | 工具审批决定；不得放行超出调用方当前会话权限的操作，超出时应升级给用户。 |
| `approve` | 动作单选 | 布尔值 | — | 批准（`true`）或拒绝（`false`）单个计划或权限题；不得批准超出调用方当前会话权限的提权，超出时应升级给用户。 |
| `feedback` | 否 | 非空字符串 | — | 仅用于拒绝计划时附带反馈，要求 `approve: false`；权限题不接受反馈文本。 |
| `selected` | 动作单选 | 不重复非空字符串数组（≥1 项） | — | 单题选中的原始选项标签；可与 `custom` 组合。 |
| `custom` | 动作单选 | 非空字符串 | — | 单题自由文本答案；可与 `selected` 组合。 |
| `answers` | 动作单选 | 对象数组（≥1 项） | — | 每项为 `{id, selected?, custom?}`，`id` 不得重复，且至少含 `selected` 或 `custom` 之一（`additionalProperties: false`）。 |
| `cancel` | 动作单选 | `true` | — | 取消阻塞提问。 |
| `handoffToDesktop` | 动作单选 | `true` | — | 将该项单向转交当前实例的 DSH 界面。 |

### 调试调用示例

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

```json
{"name":"wait","arguments":{"sessionId":"session-example","timeoutMs":30000}}
```

```json
{"name":"progress","arguments":{"sessionId":"session-example","limit":10}}
```

```json
{"name":"sessions","arguments":{"query":"评审","limit":10}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","interactionMode":"whaleport","autoHandoff":false}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","effort":"high"}}
```

```json
{"name":"stop","arguments":{"sessionId":"session-example"}}
```

```json
{"name":"respond","arguments":{"sessionId":"session-example","interactionId":"interaction-example","handoffToDesktop":true}}
```

### 响应信封与核心规则

先检查 `isError`。`content[0].text` 在失败时为错误文本，成功时为 JSON 字符串。`dispatch` 工作区匹配被拒时：有候选则 `content[0].text` 为单份 JSON 字符串 `{"error":"…","workspaces":[...]}`（候选按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 排序，每条含 `workspaceId`、`workspaceTitle`、`workspacePath`、`workspaceAdditionalDirectories`（DSH 0.4 始终含，DSH 0.3 省略）、`match`、`matchedDirectory`（始终返回）与 `sessionCount`），无候选或路径非法时为纯错误文本。提交中断先核实投递情况。遇到 `input-required`，检查 `pendingDetails` 的来源和授权；`continued` 用 `callId` 回答，来源为 `desktop` 时请在该实例的 DSH 界面中处理。处理后继续 `wait`。

**60 秒自动转交**：`autoHandoff` 控制 `whaleport` 模式下无人领取的交互是否在 60 秒后自动转交当前实例的 DSH 界面：新建默认 `true`，`resume` 和 `configure` 省略保留旧值；只有 `wait` 返回该交互才停止计时，`status`、`result`、`sessions`、`progress` 保持只读。交互领取与自动转交时序图见 [HTTP API 手册](HTTP-API.md#权限标题与接管)。

**错误透传**：`status`、`wait`、`result` 原样透传 DSH 的错误原文与字段：回合终态失败放在 `error`（`message`、`code`、HTTP `status`、`providerRetryAfterMs`、`requestId`、`offloadImages`）；宿主仍在重试或子代理失败而根回合继续运行时，快照保持真实 `running` 并附带 `runtimeErrors`（含来源 `sessionId`、`isSubagent`、`retrying` 等），`wait` 遇到未通知过的错误会立即返回。不要仅凭 429 认定额度耗尽，要结合原文判断；确认后告知受影响的会话、模型和状态并询问下一步，保留原会话，未经用户决定不重试、不切模型/供应商/账户、不降推理强度、不重新派发或自行接管。宿主仍在重试时不可直接 `resume`；用户要暂停只 `stop`；仅当用户明确要求切换模型继续时，先 `stop` 确认可续用再 `resume`。完整 `pendingDetails` / `questions` 字段表见 [HTTP API 手册](HTTP-API.md#处理待决交互)，回执、快照及 `progress` 字段表见 [回执和状态](HTTP-API.md#回执和状态)。
