# WhalePort 开发指南

[返回首页](../README.md) · [CLI](CLI.md) · [HTTP API](HTTP-API.md) · [MCP](MCP.md) · **开发指南** · [English](DEVELOPMENT.en.md)

## 从源码构建

建议使用 Node.js 24 和 npm，在源码仓库根目录运行以下命令。安装包包含运行文件、资源和文档。

```sh
npm ci
npm run build
npm test
DSH_PRIMARY_RUNTIME="/path/to/runtime/primary-runtime" sh test/package.sh
```

运行安装包测试时，请把示例路径换成 DSH Desktop 安装目录中的 primary-runtime 目录。

`build.js` 用 esbuild 将 `mcp.js` 和 SDK 打包到 `src/mcp.cjs`，并生成依赖许可清单。修改入口源码后重新构建。`npm test` 和 `npm pack` 会自动构建。从源码加载前也需构建。

本地开发调试时，先运行 `npm run build`，再在 DSH 插件页通过本地目录（`link`）加载仓库根目录，或安装 `npm pack` 生成的 `.tgz` 包；修改源码后按需重新构建并重载 DSH。

## 选择实例

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。

读取 `profileContext.name`，缺省使用 desktop。每次保存时写入 `profile` 和 `pid`。发现实例要求 `enabled` 和 `active` 都为真，存在 PID 时还需确认进程存活。旧文件可缺少 PID。优先使用 `DSH_PRIMARY_RUNTIME`，不把 Electron 当作 Node.js。Desktop 使用内置 Node.js。找不到内置运行时时，Web 使用启动服务的 Node.js。

CLI 和 MCP stdio 自动连接唯一运行的实例。多个实例同时运行时，命令会报错并列出名称，请用 `--profile <name>` 指定目标。指定后即使目标停服也不会切换到其他实例。

## 调用路径

```mermaid
flowchart TB
    subgraph Clients["客户端与设置页"]
        CLI["CLI / MCP stdio"]
        HTTP["HTTP / MCP HTTP"]
        UI["设置页 (src/client.js)"]
    end

    CLI -->|"POST /v1/*"| Index["src/index.js + src/tools.js<br/>认证与 15 工具校验"]
    HTTP -->|"POST /v1/* 或 /mcp"| Index
    UI -->|"/api/whaleport/settings"| Local["src/local.js<br/>连接配置 / 脚本 / Skill"]

    Index --> Core["src/core.js<br/>operations / trackers"]
    Core <--> Gate["src/gate.js<br/>门控与 60s 转交"]
    Core --> DSH["DSH 宿主服务<br/>会话 / 模型 / 子代理 / Workflow / 权限"]
```

- `src/client.js` 在宿主中加载设置页。`src/index.js` 注册宿主设置路由，管理回环监听、认证和端口（`/v1/` 路由放宽为大小写字母，仍受工具白名单严格兜底），将来源、标题前缀和实时 `isPreferencesWritable` 读取函数传给 `src/core.js`，并通过独立的 `savePreferences` 动作供设置页写入共享偏好。`src/local.js` 处理连接文件路径、托管启动脚本、Skill 目录链接以及共享调用偏好文件 `~/.dsh/whaleport/preferences.md`（受限读取上限 `32 KiB + 4` 字节与规范化后 16 KiB 硬上限、BOM/CRLF 规范化、`sha256` 前 16 位逻辑版本、基于 `.recover` 互斥恢复与原子改名清理的跨进程写锁）。macOS 和 Windows 启动脚本共用 `SHIM_VERSION`。只有已安装的脚本需要更新时才递增这个数字。插件加载时将无版本标记的托管脚本视为版本 0，路径有效时只升级旧版本。
- `bin/whaleport.mjs` 解析 CLI 参数，按需启动 stdio，并实现 CLI 长等待分片（单次 HTTP 最长 240 秒，支持最长 24 小时 `--timeout-ms` 与 `--until-done`，与 HTTP/MCP 单次 30 分钟校验分离）。`src/tools.js` 定义 15 个工具的共享参数校验（扩展支持可空联合类型、`allowEmpty` 仅用于 `setPreferences.content` 与 `pattern` 版本格式校验）与工具描述，标注全部工具的 `readOnlyHint`（`wait` 因领取审批并停止计时标为 `false`），两种 MCP 传输共用同一套定义。
- `src/core.js` 对接工作区、模型、会话、子代理和 Workflow：
  - `permissions` 在顶层返回可选的 `preferencesVersion`（未配置/空文件/全空白为 `null`）或异常时的 `preferencesError`，不改变 `models` / `workspaces` 数组结构且不影响原有 13 个操作；新增 `preferences`（只读，含 `editable` 与 `profile`）与 `setPreferences`（锁前预检与锁内实时复检 `preferencesWritable`，默认 `false`），不向 `dispatch` 隐式注入偏好。
  - 通过目标会话的 `agent.model.select/current` 设置并核对模型，避免调用会写入手动新建默认值的 `sessionController.selectModel`。
  - 派发时先设置会话权限与标题，再于 `prompt` 前登记交互模式与 `autoHandoff`，失败恢复原状态。模式与开关只保存在内存中。
  - `errorTracker` 监听 `llm/retry`、`turn/end`、`turn/start` 和 `session/disposed`，白名单透传宿主 `LlmFailure` 的 6 个字段至 `error` 与 `runtimeErrors`；`wait` 按本次快照精确标记已通知项，避免重复提醒或误标。
  - `sessions` 基于 `sessionController.list` 轻量列出顶层未归档会话，不激活冷会话；`stop` 默认取消活跃根回合（保留排队消息）并级联中断活跃后代子代理（传 `agentId` 时仅中断该子代理，不停止 Workflow），区分 `accepted`、`alreadyIdle` 与可选 `stoppedChildren`；级联 `stop` 通过 `settlementSuppressor`（前置 `agent/pre-step` 与 `session/disposed` 监听）按直接父会话抑制被中断子代理的 `subagent-settled` 通知自动反唤醒（含多层嵌套，遇到用户消息、主动 `resume`、`interrupt` 抛错剔除或超时到期自动解除）；`resume` 支持 `mode: steer` 向运行中会话插队纠偏（仅拦截 `input-required` 与根会话自身重试）。
  - `progress` 只读读取有限事件窗口并按单条 300 字符 / 总量 16 KB 硬裁剪，查根时附带 `activeSubagents`（不含无本地日志的 `external` 代理），支持 `agentId` 钻取和有限窗口 `sinceCursor`。
  - `configure` 与 `send()` 共用会话级 `submitting` 互斥锁，前置校验权限预设与 `verify()` 模型路由（失败立即短路），写入根会话 `model/selection`（不改全局默认），切 `desktop` 时一次性转交挂起项并返回 `handedOffCount`。
- `src/core.js` 创建 `src/gate.js` 的 `interactionGate(ctx)`，前置监听 `approval/request` 和 `user-questions/request`。按根会话路由，接管时登记待决项、异步读取参数预览、启动 60 秒 `autoHandoff` 独立计时并唤醒 `wait`。`claim()` 仅在外部 `wait` 返回 `input-required` 时标记领取并停止计时，`status`、`result`、`sessions`、`progress` 保持只读。`status` 合并这些项、后台提问投影和宿主界面事件。`respond` 按 `interactionId` 在门控层结算或调用 `next()` 转交当前实例的 DSH 界面，按 `callId` 则由核心调用 `userQuestions.answer`。两条问答路径共用 `answerOf`。卸载时取消挂起项、唤醒等待者并移除监听。

## 兼容与验证

插件要求 DSH 的 Node.js ≥22.15.0，并支持 DSH `>=0.3.0-rc.1 <0.5.0-0`。DSH 0.3 从 `Workspace.path` 读取工作区主目录，DSH 0.4 读取默认环境的主目录，并通过 `environments.get` 返回附加目录（`workspaceAdditionalDirectories`，无附加目录为 `[]`；DSH 0.3 省略），同时统计排除归档后的 `sessionCount`。`workspaces` 统一返回 `workspaceId`、`workspaceTitle`、`workspacePath`、`workspaceAdditionalDirectories`（DSH 0.4）与 `sessionCount`。`dispatch` 支持 `cwd` 与 `workspaceId`（二选一互斥）：按 `cwd` 派发仅在恰好 1 个 `main-exact`（主目录精确匹配）命中时直接派发，否则拒绝并按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 四层全量返回候选（含 `matchedDirectory`），由调用方改用 `workspaceId` 重试。

升级宿主时检查注入服务、模型解析、会话事件、子代理槽位、Workflow 持久事件、设置页加载和内置 Node.js 的定位与启动。

测试用模拟宿主和 jsdom 检查插件，并通过真实回环连接和子进程验证 CLI 和 MCP。打包脚本将 tgz 写入 `dist/`，在临时 HOME 和空缓存中离线安装，核对文档、资源、重复安装及模拟升级。

接口变更时同步更新 [CLI 手册](CLI.md)、[MCP 手册](MCP.md)、[HTTP API 手册](HTTP-API.md)、受影响的 Skill 和[变更记录](../CHANGELOG.md)。

## 提交贡献前

- **确认职责边界**：先判断新功能是否属于 WhalePort 的调度与控制职责；涉及宿主内部流式拦截或自动策略时，先评估是否更适合做成独立 DSH 插件。
- **核对目标版本宿主源码**：新增宿主事件监听或依赖运行态行为时，对照 `engines.dsh` 支持范围内的实际 DSH 源码确认接口约束。
- **区分验证来源**：说明哪些结论来自模拟宿主测试，哪些经过真实 DSH Desktop / Web 实例验证。
- **同步文档与测试**：变更操作契约或参数时，同步三端中英文手册、受影响的 Skill 及 `test/guides.test.js`。
