# 变更记录 · Changelog

[简体中文](./README.md) · [English](./README.en.md)

本文件记录 `@yulaiz/dsh-whaleport`（大肥鱼码头）各版本的用户可见变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

### 简体中文

- **按会话自适应思考强度（`effortMode: "adaptive"`）**：`dispatch` 与 `resume` 新增可选参数 `effortMode`（`fixed` | `adaptive`，默认 `fixed`）与 `fallbackEffort`（CLI 为 `--effort-mode` / `--fallback-effort`）。启用后通过前置 `agent/request` 钩子与 `llm/stream` / `tools/result` 观测，实现每轮开局规划期高思考、执行期自动降为低档、可行动工具报错临时升档排障、以及单步超长思考或复读循环自动熔断冷却/锁低；未启用会话与手动会话完全零影响。

### English

- **Opt-in per-session adaptive reasoning effort (`effortMode: "adaptive"`)**: Added optional `effortMode` (`fixed` | `adaptive`, default `fixed`) and `fallbackEffort` parameters to `dispatch` and `resume` (`--effort-mode` / `--fallback-effort` in the CLI). When enabled, WhalePort prepends an `agent/request` handler and observes `llm/stream` and `tools/result` to keep initial planning high, lower effort during routine execution, temporarily boost on actionable tool errors, and automatically cool down or lock low on reasoning meltdowns or repeat loops—leaving fixed and unmanaged sessions untouched.

## [0.1.1] - 2026-12-19

### 简体中文

- **CLI 启动脚本**随插件加载自动升级。已安装的旧脚本会保留有效路径，无需重装 CLI。Windows 上，Node.js 或插件路径含中文等非 ASCII 字符时，脚本会临时切换到 UTF-8 代码页，退出前恢复原代码页。修复了中文路径下的 `MODULE_NOT_FOUND` 错误和切换代码页时丢失文件重定向输入的问题。
- 在 Windows 上安装 CLI 时，WhalePort 会将 `%USERPROFILE%\.local\bin` 加入用户 `PATH`，保留 `REG_EXPAND_SZ`、避免重复添加并广播变更。新开终端后生效。卸载时，只有目录为空才移除这条路径。PATH 更新失败时会显示提示，不影响脚本安装或卸载。通过「复制给 AI」安装时，助手可以用完整路径验证连接。macOS 上的 shell 配置和 `PATH` 保持不变。
- 设置页将第三个**标题前缀**选项从「工具」改为「接入方式」，配置键仍为 `tool`。

### English

- **CLI launchers** now upgrade automatically when the plugin loads, keeping valid paths. On Windows, launchers with non-ASCII Node.js or plugin paths temporarily switch to UTF-8 and restore the original code page on exit. This fixes `MODULE_NOT_FOUND` errors on those paths and preserves redirected file input during code page changes.
- **Windows user `PATH` management**: Installing the CLI on Windows adds `%USERPROFILE%\.local\bin` to the current user's `PATH` (preserving `REG_EXPAND_SZ`, deduplicating, and broadcasting the change for new terminals). Uninstalling removes it if no other files remain in that directory. Update failures show a non-fatal warning without blocking script install or uninstall. The AI instructions now use the full path to verify the connection if the terminal cannot find the command. macOS continues to leave shell config and `PATH` untouched.
- **Title prefix label**: Renamed the third title prefix label in Settings from "Tool" to "Method" (keeping the config key `tool` unchanged).

## [0.1.0] - 2026-12-19

### 简体中文

- **多实例**：支持 Desktop、Web 单独或同时运行。两者分别使用 `connection.json`（17431）和 `connection.web.json`（17432），其他实例使用 `connection.<profile>.json`。CLI 与 MCP stdio 自动选择唯一实例，多实例时请传 `--profile <name>`。Web 可直接使用服务进程的 Node.js。
- **三通道后台调度**：支持通过 CLI、MCP（`stdio` 与 `Streamable HTTP`）及本地 HTTP API 创建或续用 DSH 顶层会话，提供 `models`、`workspaces`、`permissions`、`dispatch`、`resume`、`respond`、`status`、`wait`、`result` 共 9 个核心操作，支持后台等待子代理与 Workflow 完成及单次最高 30 分钟的分段长等待。
- **会话级权限与固定顺序标题前缀**：支持按会话指定和切换权限预设（不污染手动新建会话的全局默认权限）；支持显式固定标题或为自动摘要补充固定顺序多选前缀（`WPort → 客户端 → 工具`），并在开启「客户端」前缀时校验 `client` 短名。
- **独占式审批与提问接管**：默认由 WhalePort 接管所派发会话的审批、提问与计划评审（支持工具参数预览、远程裁决及单向转交当前实例的 DSH 界面）；停止本地服务时自动释放并转交挂起交互，同时不中断正在运行的任务。
- **内置运行时与一键管理**：复用 DSH 的 Node.js，无需本机额外安装；设置页支持一键安装/卸载托管 CLI 启动脚本与三套共享 Skill（macOS 使用软链接，Windows 使用目录联接），插件重载时保留其他实例的有效启动入口，并支持「复制给 AI」与自动/手动端口管理。
- **三套配套 Skill 与双语手册**：附带 `whaleport-cli`、`whaleport-mcp`、`whaleport-http` 三套 Skill（统一默认只读、参数核查与分级审批裁决纪律），提供完整的中文/英文插件界面、设置引导及全套技术手册。

### English

- **Multiple instances** support Desktop and Web alone or together. Desktop uses `connection.json` (17431), Web uses `connection.web.json` (17432), and custom profiles use `connection.<profile>.json`. CLI and MCP stdio select a sole instance automatically and require `--profile <name>` when several run. Web can reuse the server’s Node.js executable.
- **Three-lane background delegation**: Start or resume top-level DSH sessions over CLI, MCP (`stdio` and `Streamable HTTP`), or local HTTP API across 9 operations (`models`, `workspaces`, `permissions`, `dispatch`, `resume`, `respond`, `status`, `wait`, `result`), with subagent/workflow waiting and sliced long waits up to 30 minutes.
- **Session-scoped permissions and ordered title prefixes**: Apply session permission presets without changing DSH's global default, pin explicit titles or prefix generated titles in the fixed order `WPort → Client → Tool`, and enforce a short `client` name when the Client prefix is enabled.
- **Exclusive approval and question gating**: Route approvals, questions, and plan reviews through WhalePort by default (with argument previews, remote answers, one-time handoff to the current DSH interface, and automatic handoff when the service stops without cancelling running tasks).
- **Zero-setup runtime and one-click management**: Uses the Node.js runtime from DSH. Manage the CLI launcher and three shared Skills directly in Settings (symlinks on macOS, junctions on Windows) with shared launchers preserved on reload, AI-assisted setup prompts, and local port/token controls.
- **Three companion Skills and bilingual documentation**: Includes `whaleport-cli`, `whaleport-mcp`, and `whaleport-http` (aligned on read-only defaults, inspection, and approval escalation rules), along with bilingual Settings, READMEs, and full reference guides.
