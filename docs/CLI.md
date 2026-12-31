# WhalePort 命令行（CLI）

[返回首页](../README.md) · **CLI** · [HTTP API](HTTP-API.md) · [MCP](MCP.md) · [开发指南](DEVELOPMENT.md) · [English](CLI.en.md)

在终端里用一行命令就能给本机的大肥鱼派活，查进度、处理审批、拿结果、继续原会话也都能直接搞定。

## 快速接入

1. 打开 DSH 插件 →「大肥鱼码头」→「设置」，确认「服务」显示「运行中」。
2. 在「接入方式」中切换到「命令行 (CLI)」。
3. 点击「安装」并确认，将 `whaleport` 命令安装到本机。

如果希望 AI 助手掌握任务派发、权限评估、审批处理和长任务跟进规则，可以同时安装 [CLI Skill](../skills/whaleport-cli/SKILL.md)。

### 验证连接

打开终端，运行：

```sh
whaleport --version
whaleport workspaces
```

第一条命令显示当前 WhalePort 版本，第二条命令返回 DSH 已登记的工作区列表，表示已成功连接。

- **找不到 `whaleport` 时**，Windows 用户请先新开一个终端窗口。如果仍找不到命令，请检查用户 `PATH` 中是否有 `%USERPROFILE%\.local\bin`。macOS 用户请将 `~/.local/bin` 加入 `PATH`。两个平台都可以直接用设置页显示的完整路径运行命令。
- **其他安装方式**：展开折叠区即可选择「手动安装」（复制安装命令自己执行）或「AI 代装」（发给助手帮你安装并测试连接）。完成后点击「刷新」即可更新状态。

## 选择实例

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。

未指定 `--profile` 时，CLI 自动连接唯一运行的实例。多个实例同时运行时，命令会报错并列出名称，请用 `--profile <name>` 指定目标。指定后即使目标停服也不会切换到其他实例。

选项可放在子命令前后。续用会话时沿用相同实例。

```sh
whaleport --profile web workspaces
whaleport models --profile=desktop
whaleport mcp --profile web
```

## 从派发到取回结果

在已登记的工作区根目录运行下面的流程（需要 `jq`，请把模型和强度替换为当前可用的选项）：

```sh
whaleport workspaces
whaleport permissions
whaleport models --provider zai-coding-cn
receipt=$(whaleport dispatch --model zai-coding-cn/glm-5.4 --effort max --permission read-only --title "测试评审" <<'TASK'
只读检查测试覆盖范围。
列出最需要补充的三个用例。
TASK
) || exit 1
sid=$(printf '%s' "$receipt" | jq -er '.sessionId') || exit 1
printf '%s\n' "$sid"
whaleport wait "$sid" --timeout-ms 60000
```

保存返回的 `sid`。如果 `wait` 超时，用同一个 `sid` 再执行一次 `whaleport wait "$sid" --timeout-ms 60000` 即可，不会重复提交任务。收到完整答复后，如需继续追问，执行：

```sh
whaleport resume "$sid" --permission read-only --prompt '展开第一个用例' --wait
```

## 命令速查

```text
whaleport --help | -h | help | --version
whaleport [--profile NAME] <command> [options]
whaleport workspaces
whaleport models [--provider ID]
whaleport permissions [SESSION]
whaleport sessions [--cwd DIR | --workspace-id ID] [--query TEXT] [--limit N]
whaleport dispatch --model PROVIDER/MODEL [--cwd DIR | --workspace-id ID] [--effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport resume SESSION [--model PROVIDER/MODEL [--effort ID]] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--steer] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport configure SESSION [--permission PRESET] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--model PROVIDER/MODEL] [--effort LEVEL]
whaleport stop SESSION [--agent CHILD_ID]
whaleport status SESSION
whaleport progress SESSION [--limit N] [--agent CHILD_ID] [--since-cursor N]
whaleport wait SESSION [--timeout-ms MS | --until-done]
whaleport result SESSION
whaleport respond SESSION (--interaction-id ID | --call-id ID) ACTION
whaleport respond [SESSION] --stdin
whaleport preferences [--set [--content TEXT] [--expected-version VER] | --clear --expected-version VER]
whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http
whaleport mcp [--profile NAME]
```

## 全局选项与内置命令

| 选项 / 命令 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `--profile <NAME>`（或 `--profile=<NAME>`） | 否 | 字母、数字、`.`、`_`、`-` | 自动选择唯一运行实例 | 可放在子命令前后；多实例同时运行时必填，指定后不会切换到其他实例。 |
| `--help` / `-h` / `help` | — | 内置命令 | — | 输出命令行帮助文本。 |
| `--version` | — | 内置命令 | — | 输出当前 CLI 版本号。 |
| `install <component>` | — | `cli` \| `whaleport-cli` \| `whaleport-mcp` \| `whaleport-http` | — | 每次安装一个组件；已有符合来源的 Skill 链接会自动复用，路径冲突时保留原文件不动。 |
| `mcp [--profile NAME]` | — | 内置命令 | — | 启动 [MCP stdio 服务](MCP.md#stdio)；移动过 DSH 或插件目录后需重新复制客户端配置。 |

## 操作命令与完整参数表

以下 15 个底层操作（CLI 收敛为 14 个业务子命令，由单个 `preferences` 子命令承载读取及 `setPreferences` 写入/清空）均向 `stdout` 输出 JSON。

### 发现：`workspaces` / `models` / `permissions` / `sessions`

#### `workspaces`

无参数。返回已登记的 DSH 工作区数组，每项含：

| 字段 | 说明 |
| --- | --- |
| `workspaceId` | 工作区 ID（原 `id`）。 |
| `workspaceTitle` | 工作区标题（原 `title`）。 |
| `workspacePath` | 工作区主目录物理路径（原 `path`）。 |
| `workspaceAdditionalDirectories` | 附加目录字符串数组；仅在 DSH 0.4（宿主提供 `defaultEnvironmentId` 与 `environments.get`）时始终返回，无附加目录时为 `[]`，已剔除主目录并按首次出现去重；DSH 0.3 下省略。 |
| `sessionCount` | 未归档会话数量（排除 `archivedSessionIds`）。 |

#### `models`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `--provider ID` | 否 | 非空字符串 | 全部供应商 | 仅查询指定供应商的模型与支持的推理强度。 |

#### `permissions`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 否 | 位置参数（顶层会话 ID） | — | 省略时仅列出可用预设目录；传入时同时查询 `current.preset`（已知非自定义预设另含 `sandbox`、`approval`）。`options[]` 中带 `requiresConfirmation: true` 的预设须先向用户确认风险后再选用。返回体另含可选的 `preferencesVersion`（逻辑版本号，无偏好或空文件为 `null`）或异常时的 `preferencesError`（出现时应停用旧缓存）。 |

#### `preferences`

读取共享的纯 Markdown 调用偏好（`~/.dsh/whaleport/preferences.md`），返回 `{ content, version, editable, profile }`。文件不存在、空文件或全空白时 `version` 为 `null`。单独读取时不得传写入参数。

#### `setPreferences`

CLI 通过 `whaleport preferences --set` 或 `whaleport preferences --clear` 调用底层 `setPreferences`（需在对应实例的 WhalePort 设置页开启「允许通过当前实例修改」，默认关闭）。偏好为自由文本，由调用方 Agent 按 Skill 理解执行，服务端不强制执行且不自动拼接进下游提示词。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `--set` | 二选一 | 布尔标志 | — | 写入偏好；与 `--clear` 互斥，拒绝空或纯空白内容（防上游管道异常误清空）。 |
| `--clear` | 二选一 | 布尔标志 | — | 清空偏好；与 `--set`、`--content` 互斥，必须显式传 `--expected-version`。 |
| `--content TEXT` | 否 | 字符串 | 从 stdin 读取 | 完整 Markdown 正文（上限 16 KiB UTF-8，读写统一去除前导 BOM 并规范化 CRLF）。 |
| `--expected-version VER` | `--clear` 必填 | 16 位小写 hex | `--set` 省略时为 `null` | 当前逻辑版本号；不匹配时拒绝写入。 |

#### `sessions`

按最近活动倒序列出一个实例下的顶层未归档会话，不激活冷会话。每项含 `sessionId`、`title`、`cwd`、可用时的 `workspaceId`、`running`（宿主的根回合布尔值，不等于聚合 `status`）、`updatedAt`，以及内存中尚存的 `interactionMode` / `autoHandoff` 和已挂载会话的 `permission`。子代理、侧会话和已归档会话被排除。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `--cwd DIR` | 否 | 路径字符串 | 不筛选 | 相对路径会转为绝对路径，须恰好等于会话工作区路径；与 `--workspace-id` 互斥。 |
| `--workspace-id ID` | 否 | 非空字符串 | 不筛选 | 使用 `workspaces` 返回的精确工作区 ID 筛选；与 `--cwd` 互斥，不存在时报 `Unknown DSH workspaceId.`。 |
| `--query TEXT` | 否 | 非空字符串 | 不筛选 | 对会话标题做大小写不敏感子串匹配。 |
| `--limit N` | 否 | 整数 `1`–`100` | `20` | 最多返回的会话数量。 |

### 派发与续用：`dispatch` / `resume`

#### `dispatch`

新建独立顶层会话并异步提交任务，回执附带实际接收请求的实例 `profile`（以及 `interactionMode`、`autoHandoff`、`permission`）和本次派发命中的 `workspaceId`。重开原会话时按 `profile` + `sessionId` 查 `status`。

`--cwd` 与 `--workspace-id` 互斥。两者都省略时，CLI 默认使用当前目录作为 `--cwd`；仅传 `--workspace-id` 时不会自动填充 `cwd`；同时传入两个参数会报错 `Specify exactly one of cwd and workspaceId.`。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `--model PROVIDER/MODEL` | 是 | 非空字符串 | — | 须使用 `models` 返回的完整 `provider/model` 路由。 |
| `--cwd DIR` | 二选一 | 路径字符串 | 未传 `--workspace-id` 时为当前目录 | 相对路径转为绝对路径并解析为物理路径。恰好 1 个工作区以该物理路径为主目录（`main-exact` 主目录精确匹配）时直接派发，即使存在父级工作区也不干扰；否则拒绝派发且不创建会话，按 `main-exact` → `additional-exact`（附加目录精确匹配）→ `main-ancestor`（主目录祖先）→ `additional-ancestor`（附加目录祖先）四层优先级全量召回候选（祖先按路径由近到远，同级按注册表顺序，同一工作区去重取最高优先级），错误中附 `workspaces` 候选，请从中选出正确工作区后改用 `--workspace-id` 重试。均未命中（0 个工作区覆盖该路径）或路径非绝对/不存在时，报错不附带候选。建议与调用方当前工作区保持一致，不要擅自上浮到公共父目录工作区。 |
| `--workspace-id ID` | 二选一 | 非空字符串 | — | 直接使用 `workspaces` 返回的精确工作区 ID，与 `--cwd` 互斥；ID 不存在时报 `Unknown DSH workspaceId.`。 |
| `--effort ID` | 否 | 非空字符串 | 模型默认值 | 须为 `--model` 支持的推理强度。 |
| `--permission PRESET` | 否 | `permissions` 的 `options[].value` | 宿主默认 | 不能写入 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。只读评审建议显式传 `read-only`。 |
| `--title TEXT` | 否 | 非空字符串 | 自动摘要 | 固定标题并关闭自动摘要，含前缀最多 80 个 UTF-8 字节；回执含 `title`、`titleTruncated`。 |
| `--client NAME` | 条件必填 | 非空字符串 | — | 标题前缀默认加 `[WPort]`，顺序固定为「WPort → 客户端 → 接入方式」；开启并勾选「客户端」时必填。全选并传 `Codex` 显示 `[WPort][Codex][CLI]`。 |
| `--interaction-mode` | 否 | `whaleport` \| `desktop` | `whaleport` | 控制后续审批和提问归属；`desktop` 表示当前 DSH 实例界面。 |
| `--auto-handoff` / `--no-auto-handoff` | 否 | 布尔开关（互斥） | `--auto-handoff` | 控制 `whaleport` 模式下无人领取的交互是否在 60 秒后自动转交当前实例的 DSH 界面。只有 `wait` 返回该交互才会停止计时；`status`、`result`、`sessions`、`progress` 保持只读。用户要求只能由主 Agent 处理时传 `--no-auto-handoff`。 |
| `--prompt TEXT` | 条件必填 | UTF-8 字符串 | 从 `stdin` 读取 | 省略时可通过管道或 here-document 传入任务文本；未提供且 `stdin` 为 TTY 时报错，超过 1 MiB 时直接报错且不发请求。 |
| `--wait` | 否 | 布尔开关 | `false` | 先向 `stderr` 输出接收回执，等待结束后向 `stdout` 输出等待结果。 |
| `--timeout-ms MS` | 否 | 整数 `1`–`86400000` | `30000` | 仅可配合 `--wait`，最长 24 小时；与 `--until-done` 互斥。CLI 按单段最多 240 秒分片续等（HTTP/MCP 单次上限仍为 30 分钟）。 |
| `--until-done` | 否 | 布尔开关 | `false` | 仅可配合 `--wait`，与 `--timeout-ms` 互斥；不限时长，一直等到会话收工、需要交互或出现需关注的错误。 |

#### `resume`

向空闲、未归档的顶层会话追加消息（传 `--steer` 可向运行中的会话插队纠偏），并返回回执（同样附带 `profile`）。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 目标原会话 ID。 |
| `--model PROVIDER/MODEL` | 否 | 非空字符串 | 沿用原会话模型 | 显式传入时须为 `models` 返回的完整路由。 |
| `--effort ID` | 否 | 非空字符串 | 模型默认值 / 沿用 | 传 `--effort` 时必须同时传 `--model`。 |
| `--permission PRESET` | 否 | `permissions` 的 `options[].value` | 不修改 | 不能写入 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。用 `whaleport permissions SESSION` 检查 `current.preset`。 |
| `--title TEXT` | 否 | 非空字符串 | 不修改 | 显式传入时固定标题并关闭自动摘要，含前缀最多 80 个 UTF-8 字节。 |
| `--client NAME` | 条件必填 | 非空字符串 | — | 勾选「客户端」前缀且显式传 `--title` 时必填；普通 `resume` 无需提供。 |
| `--interaction-mode` | 否 | `whaleport` \| `desktop` | 保留内存旧值 | 插件重载后内存路由丢失，关心归属时请显式传入。 |
| `--auto-handoff` / `--no-auto-handoff` | 否 | 布尔开关（互斥） | 保留内存旧值 | 显式传入则覆盖旧值。 |
| `--steer` | 否 | 布尔开关 | `false` | 映射为 `mode: "steer"`；允许在会话 `running`（含兄弟子代理运行中）时向主会话插队纠偏（`input-required` 与根会话自身重试期仍拒绝，子代理重试不拦截）。 |
| `--prompt TEXT` | 条件必填 | UTF-8 字符串 | 从 `stdin` 读取 | 省略时从 `stdin` 读取任务文本；未提供且 `stdin` 为 TTY 时报错，超过 1 MiB 时直接报错且不发请求。 |
| `--wait` | 否 | 布尔开关 | `false` | 先向 `stderr` 输出回执，再等待并返回结果。 |
| `--timeout-ms MS` | 否 | 整数 `1`–`86400000` | `30000` | 仅可配合 `--wait`，与 `--until-done` 互斥。 |
| `--until-done` | 否 | 布尔开关 | `false` | 仅可配合 `--wait`，与 `--timeout-ms` 互斥。 |

### 运行态控制：`configure` / `stop`

#### `configure`

运行中修改顶层会话的权限、交互归属、自动转交、模型或推理强度。**除 `SESSION` 外至少传一项。**

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 目标顶层会话。 |
| `--permission PRESET` | 至少一项 | `permissions` 的 `options[].value` | 不修改 | 禁止 `custom`，且不得超过调用方当前会话权限；带 `requiresConfirmation: true` 的预设须先向用户确认风险。改权限不会自动放行已挂起的请求，之后请重新查看 `pendingDetails`（若挂起的是 PTC `run_code` 工具审批，DSH 宿主切换沙箱模式时可能直接中止原工具调用）。随 DSH 会话持久化且仅作用于目标根会话。 |
| `--interaction-mode` | 至少一项 | `whaleport` \| `desktop` | 不修改 | 仅存于内存。切到 `desktop` 会把该会话下 WhalePort 持有的全部挂起项一次性转交当前实例的 DSH 界面（不受 `autoHandoff` 限制），回执含 `handedOffCount`；切回 `whaleport` 只接管后续新交互。 |
| `--auto-handoff` / `--no-auto-handoff` | 至少一项 | 布尔开关（互斥） | 保留旧值 | 仅存于内存，插件重载后重置。 |
| `--model PROVIDER/MODEL` | 至少一项 | 非空字符串 | 不修改 | 须为 `models` 返回的完整 `provider/model`；仅传 `--model` 时回落至该模型默认强度。 |
| `--effort LEVEL` | 至少一项 | 非空字符串 | 不修改；指定新模型时使用该模型默认强度 | 须为目标或当前模型支持的强度；可单独传入以沿用会话当前模型（会话尚无模型记录时报错）。 |

执行顺序：先校验预设与模型路由（任一失败立即短路，不改权限、不改交互模式、不改自动转交、不转交挂起项）→ 应用权限（失败则立即终止）→ 写入根会话的 `model/selection`（不改全局默认模型）→ 更新交互模式与自动转交 → 若切到 `desktop` 则一次性转交挂起项。回执 `selection` 表示会话已记录的选择：运行中或等待审批时下一 step 生效，空闲时下次 `resume` 生效，不会打断正在进行的请求，也不改变同一 step 内正在重试的旧请求（重试期要立即换模型仍需先 `stop` 再 `resume`）。

#### `stop`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 会话不存在会报错；子会话与侧会话 ID 不支持。 |
| `--agent CHILD_ID` | 否 | 非空字符串 | 不传（停整棵树） | 仅中断该根会话树内的指定子代理，不动主会话与兄弟子代理；不在树内或目录不可读时报错。对 `external` 子代理基于树级 `occupiedSlots > 0` 做 best-effort 中断。 |

取消当前活跃的根回合（保留排队消息），并默认向活跃后代子代理（含多层嵌套）发送中断信号；传 `--agent CHILD_ID` 时仅中断该子代理，不取消根回合或其他兄弟子代理。不停止 Workflow 或尚未启动完成的子代理。根回合取消或至少一个子代理中断被接受时返回 `accepted: true`（附带可选 `stoppedChildren` 列出已中断的子代理 ID）；根回合和活跃子代理均空闲或已卸载时返回 `accepted: false` 与 `alreadyIdle: true`。由于取消与中断均异步收敛，两者都附带最新聚合快照，请结合 `status`、`activeChildren` 与 `occupiedSlots` 判断是否真正停下。由于排队消息被保留，取消后可能已开始新回合，回执丢失时不要盲目重发 `stop`。

### 监控与结果：`status` / `progress` / `wait` / `result`

#### `status`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 只读查询聚合快照，不领取交互、不取消 60 秒自动转交计时。 |

#### `progress`

只读查看顶层会话（或 `--agent` 指定的单个子代理）最近落盘的步骤摘要，不领取交互、不取消 60 秒自动转交计时，也不激活冷会话。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 目标顶层会话。 |
| `--limit N` | 否 | 整数 `1`–`50` | `10` | 最多返回的步骤条数。 |
| `--agent CHILD_ID` | 否 | 非空字符串 | 查根会话 | 须为该根会话树内的子代理 ID（可取自 `activeSubagents`）；`external` 外部代理无本地日志、目录不可读的子代理以及不属于该树的 ID 均报错。 |
| `--since-cursor N` | 否 | 非负整数 | 不筛选 | 仅返回上次 `cursor` 之后的步骤，但只覆盖最近有限窗口。 |

返回 `sessionId`、`agentId`、`cursor`、`lastActivityAt`（窗口为空时省略）、`steps` 与 `truncated`；仅查根会话时附带 `activeSubagents`（无活跃子代理时省略），每项含 `agentId`、可选 `name` 与 `label`、`mode` 和 `state`（`running` 或 `waiting-input`）。已结束的子代理不列出，运行中的 `external` 外部代理因无本地 Session 不会出现（仍可通过 `status` 的 `occupiedSlots` 观测）。单条文本硬裁剪至 300 字符，总步骤序列化超过 16 KB 时从最早步骤丢弃；`truncated: true` 表示发生了裁剪、超 `--limit` 截断，或 `--since-cursor` 之前的窗口无法覆盖（不承诺无遗漏事件消费）。事件按步骤落盘，长时间思考或未返回的命令表现为没有新步骤而非半截输出。

步骤类型包括：`turn-start`、`assistant`（`text`）、`tool-call`（`tool`、`summary`）、`tool-result`（`tool`，对应调用落在窗口外时改为 `callId`；`isError`、`summary`）、`job`（`kind`、`status`、`summary`）、`retry`（`retry`、可选 `errorCode` 与 `summary`）和 `turn-end`（`reason`、可选 `summary`）。

#### `wait`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 只有 `wait` 返回 `input-required` 且带该 `interactionId` 时才算领取交互并停止 60 秒自动转交计时。 |
| `--timeout-ms MS` | 否 | 整数 `1`–`86400000` | `30000` | 总等待预算（最长 24 小时）；与 `--until-done` 互斥。CLI 每次最多等待 240 秒，单段超时且仍有剩余预算时自动续等。 |
| `--until-done` | 否 | 布尔开关 | `false` | 不限时长，一直等到会话收工、需要交互或出现需关注的错误；与 `--timeout-ms` 互斥。 |

<details>
<summary>查看 CLI 长等待与超时分片流程</summary>

```mermaid
flowchart TD
    A["开始等待"] --> B["发起单次 wait<br/>最长 240 秒"]
    B --> C{"仅发生分片超时？"}
    C -->|"否"| D["返回结果、交互或错误"]
    C -->|"是"| E{"开启 --until-done<br/>或仍有剩余时间？"}
    E -->|"是"| B
    E -->|"否"| F["返回 timeout"]
```

</details>

#### `result`

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 是 | 位置参数（顶层会话 ID） | — | 只读，与 `status` 相同，有最终答复时包含 `reply`。 |

### 待决交互：`respond`

遇到 `input-required`，从 `pendingDetails` 读取来源，使用顶层会话 ID。来源为 `desktop` 时，请在该实例的 DSH 界面中处理。核对 `toolName` 与 `toolArgumentsPreview`：在调用方当前会话权限与任务范围内可直接裁决，超出调用方当前会话权限时不得放行、应升级给用户，核对 `settled` 后继续 `wait`。

| 参数 | 必填 | 类型 / 取值 | 默认值 | 说明与约束 |
| --- | --- | --- | --- | --- |
| `SESSION` | 条件必填 | 位置参数（顶层 `rootSessionId`） | — | 使用 `--stdin` 且 JSON 中已提供 `sessionId` 时可省略；两处同时提供时必须一致。 |
| `--interaction-id ID` | 二选一 | 非空字符串 | — | 仅用于 `source: "whaleport"` 的请求；与 `--call-id` 互斥。 |
| `--call-id ID` | 二选一 | 非空字符串 | — | 仅用于 `source: "continued"` 的后台提问；不支持 `--decision`、`--cancel`、`--handoff-to-desktop`。 |
| `--decision` | 动作单选 | `allow-once` \| `reject` \| `cancel` | — | 用于工具审批；不得放行超出调用方当前会话权限的操作。 |
| `--approve` | 动作单选 | 布尔开关 | — | 批准单项计划或权限题（不得批准超出调用方当前会话权限的提权）；与 `--reject-plan` 互斥。 |
| `--reject-plan` | 动作单选 | 布尔开关 | — | 拒绝单项计划或权限题；与 `--approve` 互斥。 |
| `--feedback TEXT` | 否 | 非空字符串 | — | 仅用于拒绝计划时附带反馈，须配合 `--reject-plan`；权限题不接受反馈文本。 |
| `--selected LABEL` | 动作单选 | 字符串（可重复） | — | 为单题选择一个或多个原始选项标签，不得重复；可与 `--custom` 组合。 |
| `--custom TEXT` | 动作单选 | 非空字符串 | — | 为单题提供自由文本答案；可与 `--selected` 组合。 |
| `--answers-json JSON` | 动作单选 | JSON 数组字符串 | — | 答案数组，按 `questions` 的 `id` 每题答一次。 |
| `--cancel` | 动作单选 | 布尔开关 | — | 取消阻塞提问。 |
| `--handoff-to-desktop` | 动作单选 | 布尔开关 | — | 将当前交互单向转交至当前实例的 DSH 界面。 |
| `--stdin` | 否 | 布尔开关 | `false` | 从管道读取 JSON 对象并覆盖同名参数；`stdin` 为 TTY 或超过 1 MiB 时直接报错且不发请求。 |

## 常用命令示例

```sh
whaleport respond SESSION --interaction-id ID --decision reject
whaleport respond SESSION --interaction-id ID --reject-plan --feedback 'Revise scope'
whaleport respond SESSION --interaction-id ID --selected A --selected B
whaleport respond SESSION --call-id CALL --custom 'Use UTF-8'
whaleport respond SESSION --interaction-id ID --handoff-to-desktop
whaleport respond SESSION --interaction-id ID --stdin <<'JSON'
{"answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"Line 1\nLine 2"}]}
JSON

whaleport sessions --cwd "$PWD" --query 评审 --limit 10
whaleport configure "$sid" --interaction-mode whaleport --no-auto-handoff
whaleport configure "$sid" --permission workspace-write
whaleport configure "$sid" --model zai-coding-cn/glm-5.4 --effort high
whaleport progress "$sid" --limit 20
whaleport progress "$sid" --agent CHILD_ID --since-cursor 354
whaleport stop "$sid"
```

## 错误与重试期

`status`、`wait`、`result` 会原样透传 DSH 的错误原文与字段：回合终态失败放在 `error`（`message`、`code`、`status`、`providerRetryAfterMs`、`requestId`、`offloadImages`，均可选）；宿主仍在重试或子代理失败而根回合继续运行时放在 `runtimeErrors` 数组（含 `sessionId`、`isSubagent`、`retrying`，重试中另有 `retryId`、`retry`、`maxRetries`、`delayMs`、`provider`）。不要仅凭 HTTP 429 判定额度耗尽，要结合原文判断。确认额度耗尽时立即告知用户受影响的会话、模型和状态并询问下一步，保留原会话；未经用户决定不重试、不切换模型/供应商/账户、不降推理强度、不重新派发或自行接管。宿主仍在重试（`retrying: true`）时不可直接 `resume`；用户要暂停只 `stop`；仅当用户明确要求切换模型继续时，先 `stop` 确认可续用再 `resume`。

## 脚本退出码说明

所有接口命令都向 `stdout` 输出 JSON。`dispatch` 和 `resume` 默认异步返回回执；加 `--wait` 时会先向 `stderr` 输出接收回执，待结束后向 `stdout` 输出等待结果。返回字段详见 [HTTP API 手册](HTTP-API.md)。

| 退出码 | 含义与处理建议 |
| --- | --- |
| `0` | 调用成功且无待处理异常（如 `accepted`，或 `runtimeErrors` 为空的 `running`、`completed`）。仍需读取返回 JSON 中的 `status`。 |
| `1` | 参数错误、服务未启动或连接失败，请查看 `stderr`。若提交期间断连，先去 DSH 核实任务是否已创建。`dispatch` 工作区匹配被拒时，`stderr` 第一行输出 `whaleport: <错误>`，有候选时第二行输出紧凑 JSON 候选数组 `[...]`，按候选的 `workspaceId`、`match`、`matchedDirectory`、`sessionCount` 选出正确工作区后用 `--workspace-id` 重试。 |
| `2` | `status`、`result`、`wait`、`--wait`（以及 `stop`、`configure` 返回的快照）的 JSON 中 `status` 为 `failed`、`unknown`、`timeout` 或 `input-required`，或 `runtimeErrors` 非空（不论 `status` 为何，例如根回合 `completed` 但子代理失败）时，从 `stdout` 读取 `status` 与错误字段按需处理。 |

## 安装路径与平台说明

设置页会用 `~`（macOS）或 `%USERPROFILE%`（Windows）缩写主目录，鼠标悬停在路径上可查看完整路径。支持读取 `.agents/skills` 的 AI 客户端可共用同一份 Skill 链接；如果某个客户端不支持共享目录，通过「复制给 AI」安装时，助手会先列出可用位置请你确认后再安装。

| 组件 | macOS | Windows |
| --- | --- | --- |
| CLI | `~/.local/bin/whaleport` | `%USERPROFILE%\.local\bin\whaleport.cmd` |
| CLI Skill | `~/.agents/skills/whaleport-cli` | `%USERPROFILE%\.agents\skills\whaleport-cli` |
| MCP Skill | `~/.agents/skills/whaleport-mcp` | `%USERPROFILE%\.agents\skills\whaleport-mcp` |
| HTTP API Skill | `~/.agents/skills/whaleport-http` | `%USERPROFILE%\.agents\skills\whaleport-http` |

- **托管启动脚本**由各实例共享，直接调用 Node.js 运行 `bin/whaleport.mjs`。Desktop 使用内置 Node.js。Web 找不到内置运行时时，会使用启动服务的 Node.js。Windows 路径含非 ASCII 字符时，脚本会临时切换到 UTF-8 代码页（65001），退出前恢复原代码页。
- 插件加载时会**自动升级旧版托管脚本**，保留仍然有效的 Node.js 和 CLI 入口路径。任一路径失效时，插件会改用当前实例的路径。未安装 CLI 时不会自动安装，卸载时只删除带托管标记的脚本。
- 在 **Windows** 上，安装命令会尝试将 `%USERPROFILE%\.local\bin` 加入用户 `PATH`，成功后在新终端中生效。卸载后，只有目录为空时才会移除这条路径。macOS 上的安装和卸载都不会修改 shell 配置或 `PATH`。
- 各实例共享 **Skill 链接**。macOS 使用软链接（symlink），Windows 使用目录联接（junction），均指向插件内的 Skill 目录。在设置页点击 Skill 的「复制安装命令」时，会直接生成对应平台的软链接或目录联接命令。
- **Windows PowerShell 引号注意事项**：PowerShell 调用 `.cmd` 脚本时可能会剥离参数里的双引号。简单短句可以直接用 `--prompt`；如果任务文本包含引号、换行或特殊符号，建议存为无 BOM 的 UTF-8 文件 `task.txt`，然后在工作区根目录通过 `cmd.exe` 重定向输入（`resume` 同样适用）：

```powershell
cmd.exe /d /c 'whaleport dispatch --model zai-coding-cn/glm-5.4 --permission read-only --title Review < task.txt'
```
