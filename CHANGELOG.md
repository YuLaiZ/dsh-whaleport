# 变更记录 · Changelog

[简体中文](./README.md) · [English](./README.en.md)

本文件记录 `@yulaiz/dsh-whaleport`（大肥鱼码头）各版本的用户可见变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.4.0] - 2026-12-31

### 简体中文

> 🎉 咕噜咕噜～大肥鱼祝你 2027 新年快乐！✨ 你的习惯小本本我都背熟啦，新的一年尽管甩活过来，保准一条鱼干出三份活，少掉头发多摸鱼 🐳

- **新增共享调用偏好自定义与三通道读写接口**：新增 `~/.dsh/whaleport/preferences.md`（纯 Markdown，上限 16 KiB，支持受限读取、UTF-8 BOM/CRLF 规范化、基于 `.recover` 互斥恢复的跨进程写锁与原子替换）；新增 `preferences`（只读）与 `setPreferences`（写入）分离操作（总操作数 `13 → 15`，全工具标注 `readOnlyHint`，其中 `wait` 因领取审批并停计时标为 `false`）；CLI 新增 `whaleport preferences`（含 `--set` 拒绝空白 stdin 与 `--clear` 强校验 `--expected-version` 防误清空）；`permissions` 顶层新增 `preferencesVersion` / `preferencesError` 提醒位，保留 `models` / `workspaces` 原数组结构。
- **设置页新增「调用偏好」卡片与按实例独立的外部写入开关**：外部写入开关（`preferencesWritable`）默认关闭并明确提示仅作用于当前实例；支持字数显示（`0 字` / `N 字 · 未保存`）、超过 4 KiB 占比提醒、超过 16 KiB 阻止保存、独立草稿保护（切换开关、刷新、重载失败与版本冲突均保留草稿）及本地路径展示；同步更新设置页总览截图。
- **更新三套 Skill、双语手册与精简 README 核心特色**：补充两层优先级（偏好不构成额外授权）、旧版服务兼容发现链路（先查 `permissions`）、不向 `dispatch` 隐式注入与受控写入/提前判断 `editable` 规则；补充开发文档与 Skill 排障参考；精简并润色中英文 `README` 核心特色并新增「调用偏好（可选）」使用说明。

### English

> 🎉 Bloop bloop~ Happy New Year 2027 from Whale-chan! ✨ I've got your little habit notebook memorized—keep tossing tasks my way this year, and I'll handle three jobs at once while you kick back 🐳

- **Add shared dispatch preferences across CLI, MCP, and HTTP API**: Added `~/.dsh/whaleport/preferences.md` (plain Markdown, 16 KiB limit, bounded raw read, UTF-8 BOM/CRLF normalization, and a cross-process write lock using `.recover` mutual exclusion plus atomic replacement). Added separate `preferences` (read-only) and `setPreferences` (write) operations (13 → 15 operations total, with `readOnlyHint` annotations across all tools—`wait` is `false` because it claims pending approvals and stops the handoff timer). Added `whaleport preferences` on the CLI (`--set` rejects blank stdin; `--clear` requires `--expected-version`). Attached `preferencesVersion` / `preferencesError` on `permissions` while preserving the array shapes of `models` and `workspaces`.
- **Add Dispatch preferences Settings card and per-instance write toggle**: External writes (`preferencesWritable`) default to off with clear instance-scoped copy. Includes character counting (`0 chars` / `N chars · Unsaved`), a usage-percentage warning above 4 KiB, blocking save above 16 KiB, independent draft protection across switch toggles, refreshes, reload errors, and version conflicts, plus local path display and an updated Settings overview screenshot.
- **Update Skills, bilingual docs, and README highlights**: Documented the two-layer priority model (preferences never grant authorization), older-server compatibility discovery via `permissions`, no implicit prompt injection into `dispatch`, and controlled editing with pre-checked `editable` plus instance `profile`. Updated development and troubleshooting references, tightened the bilingual README highlights, and added an optional Dispatch preferences usage section.

## [0.3.2] - 2026-12-30

### 简体中文

- **适配 DeepSeek Harness 0.4 超椭圆主题与圆角体系**：为设置页胶囊按钮、开关轨道/圆钮与成功状态提示补齐 `corner-shape: round`，并将按钮、数字输入框、代码块、分段控件与反馈提示卡片的圆角对齐宿主 `--dsw-radius-sm` / `--dsw-radius-md` 变量。
- **补充带风险确认标记权限预设的提示词与文档说明**：针对 DSH 0.4.1 alpha 在 `permissions` 选项中新增的 `requiresConfirmation: true`（如实验性 `auto` 模式），同步更新工具参数描述、CLI `--help`、三套 Skill 及其参考文档、双语使用手册与回归校验，明确选用前须先向用户确认风险。
- **简化宿主版本兼容范围**：将 `engines.dsh` 简化为连续区间 `>=0.3.0-rc.1 <0.5.0-0`（同时放行此前排除的 `0.4.0` 预览版），并同步双语开发文档。

### English

- **Adapt Settings UI to DeepSeek Harness 0.4 superellipse corners**: Added `corner-shape: round` to pill buttons, switch tracks/thumbs, and success pills in Settings, and aligned button, number input, code block, segmented control, and feedback card radii with host `--dsw-radius-sm` / `--dsw-radius-md` tokens.
- **Document `requiresConfirmation: true` permission presets**: Updated tool descriptions, CLI `--help`, all three Skills and their references, bilingual guides, and regression tests so callers obtain the user's risk confirmation before selecting any permission preset marked `requiresConfirmation: true` (such as the experimental `auto` mode in DSH 0.4.1 alpha).
- **Simplify DSH compatibility range**: Consolidated `engines.dsh` to the continuous range `>=0.3.0-rc.1 <0.5.0-0` (also allowing previously excluded `0.4.0` prereleases) and synced the bilingual development guides.

## [0.3.1] - 2026-12-29

### 简体中文

- **权限与审批上限规则升级**：三套 Skill 在最低够用预设的基础上，新增以调用方当前会话权限为上限的审批规则（明确调用方边界判定方式与 `configure` 提权约束；调用方在自身权限与任务范围内可自主审批/拒绝，超出时升级用户），并同步更新工具描述层（`permission` / `decision` / `approve`）、CLI `--help` 与双语手册。
- **HTTP 早错路径稳定化与安全边界测试**：修复 HTTP 早错路径（超 1 MiB 请求体、错误 Host/Origin、非 POST、未知路由等）未排空请求体导致的偶发连接重置（`EPIPE` / `ECONNRESET`），并补充对应安全边界回归测试。
- **三套 Skill 补充会话新开/复用与子代理约束策略**：在 `whaleport-cli`、`whaleport-mcp`、`whaleport-http` 三套 Skill 的主说明与 `references/session-workflows.md` 中新增 `dispatch`（新开）、`resume`（复用）与 `resume --steer`（运行态纠偏）决策表，并明确通过任务提示词约束 DSH 子代理（小改动、存在并发写风险或已并行多会话时禁止启动子代理；大型只读调研或多模块独立分析时可允许只读子代理且禁止写文件），同步补充回归测试。

### English

- **Caller-capped permission and approval policy**: All three Skills now enforce the caller session's own permission ceiling when selecting the lowest sufficient preset and handling approvals (defining how callers derive their own boundary, covering `configure` upgrades, letting callers decide within their own authority and task scope, and escalating anything beyond it), and synced tool descriptions (`permission`, `decision`, `approve`), CLI `--help`, and bilingual guides.
- **HTTP early-error hardening and security tests**: Drained request bodies with bounded limits on HTTP early-error paths (such as >1 MiB bodies, rejected Host/Origin, non-POST methods, and unknown routes) so clients reliably receive JSON errors instead of `EPIPE`/`ECONNRESET`, and added security boundary regression tests.
- **Session reuse and subagent guidance across all three Skills**: Added a decision table in `whaleport-cli`, `whaleport-mcp`, and `whaleport-http` (`SKILL.md` and `references/session-workflows.md`) covering when to start a new session (`dispatch`), continue an idle one (`resume`), or steer a running one (`resume --steer`), along with prompt templates to forbid DSH subagents on small or write-conflicting tasks and restrict them to read-only analysis when allowed, backed by guide regression tests.

## [0.3.0] - 2026-12-29

### 简体中文

- **工作区字段升级与精确派发（破坏性变更：`workspaces` 字段重命名）**：`workspaces` 返回字段统一升级为 `workspaceId`、`workspaceTitle`、`workspacePath`（原 `id`、`title`、`path`），新增 `sessionCount`（排除已归档会话），并在 DSH 0.4 下始终附带剔除主目录并去重的 `workspaceAdditionalDirectories`（DSH 0.3 省略）。`dispatch` 支持通过 `workspaceId` / `--workspace-id` 精确派发（与 `cwd` / `--cwd` 二选一互斥，回执附带命中的 `workspaceId`）；HTTP/MCP 下 `cwd` 由必填改为与 `workspaceId` 二选一（schema `required` 移除 `cwd`）；按 `cwd` 派发仅在唯一 `main-exact` 命中时直接派发，否则拒绝且不创建会话，并按 `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` 四层优先级全量返回候选（附 `match`、`matchedDirectory`、`sessionCount`）。
- **`sessions` 支持按 `workspaceId` 筛选与归属标识**：新增可选参数 `workspaceId` / `--workspace-id`（与 `cwd` / `--cwd` 互斥），可在 DSH 0.4 同主目录多工作区下精确区分会话；返回的顶层会话在归属已登记工作区时附带 `workspaceId`。
- **设置页迁移至 `plugins.bundle.config` 与速查表同步**：设置页入口由「设置 → 大肥鱼码头」迁移至「插件 → 大肥鱼码头 → 设置」（旧入口移除，保留顶部横幅与既有平铺布局），同步更新设置页内置 HTTP API 速查表及全部 13 个操作与字段的自动化契约检查。
- **HTTP 未知路由返回 `404`（契约变更）与客户端/Windows 健壮性加固**：未知路径或操作名由原先的 `400` 改为直接返回 `404 {"error":"Unknown operation."}` 且不读取请求体；CLI 读取 `stdin` 改为异步流式实现（修复慢管道下可能因 `EAGAIN` 读取失败的问题）并在超过 1 MiB 时本地提前报错不发请求；Windows 连接文件原子替换在偶发 `EPERM`/`EACCES` 时增加短退避重试并在失败时清理临时文件；GitHub Actions CI 新增 `windows-latest` 回归任务。

### English

- **Workspace schema upgrade and exact dispatch (breaking change: `workspaces` fields renamed)**: `workspaces` now returns `workspaceId`, `workspaceTitle`, and `workspacePath` (previously `id`, `title`, and `path`), adds `sessionCount` (excluding archived sessions), and always includes deduplicated `workspaceAdditionalDirectories` with the main directory removed on DSH 0.4 (omitted on DSH 0.3). `dispatch` now accepts `workspaceId` / `--workspace-id` for exact targeting (mutually exclusive with `cwd` / `--cwd`; receipts include the matched `workspaceId`). On HTTP/MCP, `cwd` changed from required to one-of with `workspaceId` (removed from schema `required`). Path-based dispatch proceeds directly only on a unique `main-exact` match; otherwise it rejects without creating a session and returns all matching candidates ordered `main-exact` → `additional-exact` → `main-ancestor` → `additional-ancestor` (with `match`, `matchedDirectory`, and `sessionCount`).
- **`sessions` filtering by `workspaceId` and ownership field**: Added optional `workspaceId` / `--workspace-id` (mutually exclusive with `cwd` / `--cwd`) to distinguish sessions across DSH 0.4 workspaces sharing a main directory; listed top-level sessions include `workspaceId` when assigned to a registered workspace.
- **Settings migrated to `plugins.bundle.config` with quick-reference sync**: Settings moved from **Settings → WhalePort** to **Plugins → WhalePort → Settings** (removing the old entry while keeping the top banner and existing flat layout), updated the built-in HTTP API quick reference in Settings, and added automated contract checks covering all 13 operations and their input fields.
- **HTTP `404` for unknown routes (contract change) and client/Windows hardening**: Unknown paths or operation names now return `404 {"error":"Unknown operation."}` directly instead of `400` without reading the request body; CLI `stdin` reading switched to async streaming (fixing potential `EAGAIN` read failures on slow pipes) and fails locally before sending requests when input exceeds 1 MiB; Windows atomic connection file replacement now retries transient `EPERM`/`EACCES` errors with short backoff and cleans up temporary files on failure; GitHub Actions CI now includes a `windows-latest` test job.

## [0.2.2] - 2026-12-28

### 简体中文

- 支持 DSH 0.4.0-rc.1 起的 0.4 系列，保留 0.3 支持。修复了 DSH 0.4 下 `workspaces` 缺少路径、`dispatch` 无法匹配工作区的问题。多个工作区共享主目录时仍会拒绝派发。

### English

- Added support for DSH 0.4 starting with 0.4.0-rc.1 while retaining 0.3 support. On DSH 0.4, `workspaces` now returns the main directory of each workspace’s default environment, so `dispatch` can match the intended workspace. Dispatch still rejects ambiguous matches.

## [0.2.1] - 2026-12-25

### 简体中文

- **`stop` 支持默认级联停止子代理与定向单停（新增 `agentId` / `--agent`）**：默认执行 `stop` 时除取消活跃根回合（保留排队消息）外，还会递归中断所有活跃后代子代理（含多层嵌套与挂起交互），并返回可选 `stoppedChildren`；槽位有占用时对 `external` 子代理做 best-effort 中断且不误报 `alreadyIdle`。级联停止会通过前置 `agent/pre-step` 抑制被中断子代理的 `subagent-settled` 通知自动反唤醒其直接父会话（遇真实用户消息、主动 `resume`、`interrupt` 抛错剔除、会话释放或超时自动解除）。传入 `agentId` / `--agent CHILD_ID` 时仅中断该指定子代理，不动主会话与兄弟子代理，也不抑制其结算通知。
- **`resume` 支持运行态实时纠偏（新增 `mode: "steer"` / `--steer`）**：默认行为不变（`mode: "queue"` 仍要求会话空闲）。显式传入 `--steer` / `mode: "steer"` 时，允许在会话 `running`（包括仅兄弟子代理仍在运行）时向主会话插队注入纠偏指令，回执附带 `mode: "steer"`，仅拦截 `input-required` 与根会话自身重试（子代理重试不阻断主会话纠偏）。配合 `progress` 与 `stop --agent`，可完成「发现跑偏子代理 → 单停该子代理 → 主会话实时纠偏」的闭环而不浪费其他正常子代理进度。
- **三套 Skill 与双语手册补充工作区对齐规则**：明确派发 `dispatch` 时 `cwd` 必须与调用方 Agent 当前所在工作区路径匹配（除非用户明确指定其他项目），禁止为跨仓阅读或规避审批而擅自上浮到公共父目录工作区；当前目录未注册时先告知用户添加或确认。同时同步更新双语手册顶部速查表/总览表、参数表、回执字段表、开发架构说明与三套 Skill 的故障排查指南。

### English

- **`stop` now cascades to active subagents by default and supports targeted interrupts (`agentId` / `--agent`)**: Running `stop` without `agentId` cancels the active root turn (keeping queued messages) and recursively interrupts active descendant subagents (nested and waiting-input children included), returning optional `stoppedChildren`; occupied `external` subagents receive a best-effort interrupt without falsely reporting `alreadyIdle`. Cascade `stop` also suppresses `subagent-settled` re-wakes on each interrupted child's direct parent through a prepended `agent/pre-step` listener (automatically cleared on user messages, explicit `resume`, failed `interrupt`, session disposal, or TTL expiry). Passing `agentId` / `--agent CHILD_ID` interrupts only that subagent without touching the root turn or sibling subagents, and leaves its settlement notice unsuppressed.
- **`resume` supports live steering (`mode: "steer"` / `--steer`)**: Default behavior is unchanged (`mode: "queue"` still requires an idle session). Passing `--steer` / `mode: "steer"` lets you inject a correction into a `running` session (including while sibling subagents continue), returning `mode: "steer"` in the receipt. Only `input-required` and root-session retries are blocked (subagent retries do not block steering). Combined with `progress` and `stop --agent`, callers can stop one drifting subagent and redirect the root session without wasting healthy sibling work.
- **Workspace alignment rule across all three Skills and bilingual guides**: `dispatch` must set `cwd` to the registered workspace matching the caller agent's current project directory (unless the user explicitly names another project) and never silently move up to a shared parent workspace to read sibling repositories or avoid cross-directory approvals; if unregistered, ask the user to add or confirm a workspace first. Bilingual command/overview tables, parameter tables, receipt schemas, development notes, and Skill troubleshooting guides are all updated in sync.

## [0.2.0] - 2026-12-24

### 简体中文

- **随时停止与运行中修改设置（新增 `stop`、`configure`）**：任务跑偏时可以用 `stop` 随时停止当前回合（保留队列消息）；运行中、空闲或等审批时可以用 `configure` 直接修改会话权限（`permission`，例如从只读切到工作区写入）、模型（`model`）和思考强度（`effort`，允许单独传 `effort` 沿用当前模型）、切换审批归属（`interactionMode`：由调用方 AI 接管 `whaleport`，还是交给当前 DSH 界面 `desktop`），或开关超时自动转交（`autoHandoff`）。切回 DSH 界面时，当前挂起的审批会一并转过去；权限、模型和思考强度修改均先做校验，任一失败不会继续修改其他设置（若切换权限时正好有代码沙箱审批在等待，DSH 可能会中止该审批）。模型与思考强度仅写入当前会话而不改全局默认，对下一步推理（空闲时为下次 `resume`）生效且不打断当前请求或同步重试；返回值附带 `selection` 表示会话已记录的选择。
- **运行期只读查看最新进展（新增 `progress`）**：支持按需查看会话最新步骤摘要（1–50 条、默认 10 条），可通过 `sinceCursor` 在最近有限窗口内做增量查看，单条摘要硬裁剪至 300 字符、总步骤列表上限 16 KB，避免输出爆炸。`progress` 保持纯只读，不会领取审批，也不会取消 60 秒自动转交计时。查根会话时自动附带当前活跃子代理摘要（有本地会话且正在运行，或存在挂起交互的子代理），也支持通过 `--agent` / `agentId` 钻看单个所属子代理的内部步骤。
- **找回之前的会话（新增 `sessions`）**：支持按工作区、标题关键词和数量列出最近的顶层未归档会话（不会唤醒已休眠会话）。调用方客户端重启、上下文压缩丢失会话 ID，或同时跑多个任务时，可以直接查到原会话继续跟进；派发和续用回执现在也会带上实际连接的实例名（`profile`），方便多开时准确恢复。
- **无人接管的审批 60 秒自动转交界面**：默认由调用方 AI 接管审批时，如果 60 秒内没有调用方通过 `wait` 领取，审批会自动转交到当前 DSH 界面，避免长任务卡死在后台（只换展示位置，绝不自动同意；`status`、`result`、`sessions`、`progress` 保持纯只读，不会误取消计时）。不需要自动转交时，可在派发、续用或运行中关闭（`--no-auto-handoff` / `autoHandoff: false`）。
- **任务报错完整透传**：当模型调用失败（如订阅到期、额度耗尽、限流、运行中重试出错或子代理报错）时，WhalePort 会把 DSH 拿到的完整报错原文、错误码和 HTTP 状态码原样传给调用方 AI，不再只返回笼统的 `error`，也不再在出错重试期间一直只显示 `running`；子代理报错后即使子代理已结束释放，仍能看到对应错误。
- **CLI 支持超长等待，配套界面与指南同步**：CLI 的 `wait` 及 `dispatch --wait`、`resume --wait` 新增 `--until-done`（一直等到有结果、报错或需要处理审批）并支持最长 24 小时的 `--timeout-ms`（HTTP API 和 MCP 单次请求仍保持 30 分钟上限）。设置页补齐全部 13 个操作说明；三套 Skill 补充了派发前权限评估、等待与审批归属拆分、根据报错原文判断是否额度耗尽、原会话恢复、以及「已转交 DSH 界面的旧审批在纯根回合且无活跃子代理/Workflow 时经用户确认走 `stop` + `resume` 接管」规则，双语手册补齐全部 13 个操作的参数表和核心响应结构说明，并增加任务执行、会话恢复、长等待与审批转交等流程图。
- **特别感谢** [@zpp1103](https://github.com/zpp1103) 在 [#1](https://github.com/YuLaiZ/dsh-whaleport/pull/1) 中提出的自适应推理强度思路，为本版本的运行态模型与思考强度调整功能提供了灵感。

### English

- **Stop anytime and change settings on the fly (new `stop`, `configure`)**: Use `stop` to cancel the current turn when a task goes off track (queued messages are kept). Use `configure` while a session is running, idle, or waiting for approval to change its permission preset (`permission`, such as switching from read-only to workspace-write), `model`, and reasoning `effort` (pass `effort` alone to keep the current model), switch where approvals go (`interactionMode`: handled by the calling AI as `whaleport`, or shown in the current DSH interface as `desktop`), or toggle auto-handoff (`autoHandoff`). Switching back to the DSH interface hands over any pending approvals together; permission, model, and effort checks run first and abort remaining changes on failure (DSH may abort a pending code-sandbox approval when changing sandbox mode). Model and effort updates apply only to this session without changing the global default, take effect on the next step (or next `resume` when idle), and never interrupt an in-flight request or same-step retry; the returned `selection` reflects the recorded choice.
- **Read-only live progress view (new `progress`)**: Inspect the latest step summaries on demand (1–50 steps, default 10), optionally filtered with `sinceCursor` within the recent bounded window. Individual summaries are clipped to 300 characters and total steps to 16 KB to keep responses bounded. `progress` stays strictly read-only: it never claims approvals or cancels the 60-second auto-handoff timer. Querying the root session also lists active subagents (local-session running or waiting-input children), and `--agent` / `agentId` drills into one child subagent of the tree.
- **Find earlier sessions (new `sessions`)**: List recent top-level unarchived sessions by workspace, title keyword, and limit without waking dormant sessions. When a calling client restarts, context compaction drops a session ID, or several tasks run at once, you can look up the original session and continue it; dispatch and resume receipts now also include the connected instance name (`profile`) so multi-instance recovery stays unambiguous.
- **60-second automatic handoff for unclaimed approvals**: When approvals are routed to the calling AI by default, any approval not claimed via `wait` within 60 seconds is automatically handed over to the current DSH interface so background tasks do not stall (only the display location changes, never auto-approving; `status`, `result`, `sessions`, and `progress` remain strictly read-only and never cancel the timer). You can turn this off at dispatch, resume, or runtime (`--no-auto-handoff` / `autoHandoff: false`).
- **Full task error details passed through**: When a model call fails (such as an expired subscription, exhausted quota, rate limit, retry error, or subagent failure), WhalePort passes DSH's full error message, error code, and HTTP status through to the calling AI instead of returning only a generic `error` or showing `running` throughout retries. Subagent failures remain visible even after the subagent closes.
- **Long CLI waits with updated Settings and guides**: CLI `wait`, `dispatch --wait`, and `resume --wait` add `--until-done` (wait until completion, error, or an approval/question arrives) and support `--timeout-ms` up to 24 hours (HTTP API and MCP stay capped at 30 minutes per request). Settings now covers all 13 operations; all three Skills add pre-dispatch permission checks, separate wait and approval-routing guidance, reading raw errors to identify quota/auth issues, original-session recovery, and user-confirmed `stop` + `resume` takeover rules for already-handed-off root-turn approvals when no subagents or Workflows are active, with both READMEs updated, and the bilingual guides now include complete parameter tables for all 13 operations, core response schemas, and diagrams covering task execution, session recovery, long waits, and approval handoff.
- **Acknowledgements**: Thanks to [@zpp1103](https://github.com/zpp1103) for proposing adaptive reasoning effort in [#1](https://github.com/YuLaiZ/dsh-whaleport/pull/1), which inspired the runtime model and reasoning effort controls in this release.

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
