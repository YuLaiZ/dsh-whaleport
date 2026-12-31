# <img src="icon.png" alt="" width="36" height="36" align="absmiddle"> DSH WhalePort · 大肥鱼码头

[![npm version](https://img.shields.io/npm/v/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![npm downloads](https://img.shields.io/npm/dm/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

简体中文 · [English](./README.en.md) · [GitHub](https://github.com/YuLaiZ/dsh-whaleport)

![三个 Agent 在码头递任务、催进度，大肥鱼正忙着敲键盘](assets/whaleport.webp)

> 「一个一个来啊！本鱼就长了两只手！！！」

**凭什么 Codex 和 Claude Code 都在加班，大肥鱼却在摸鱼？**

大肥鱼码头开张了！Codex 让它写代码，Claude Code 让它做评审，OpenCode 又塞过来一个 Bug。**别排队，一起上！**

通过 CLI、HTTP API 或 MCP，多个 AI 助手和本地脚本可以同时给本机的 DeepSeek Harness（大肥鱼，DSH Desktop / Web）派活。每单都能单独指定工作区、模型和推理强度，大肥鱼在后台分头开工，**一单一个独立会话，不抢你正在聊的窗口。**

拿着各自的 `sessionId`，随时催进度、拍审批、收成果，没干完的还能接着聊。

附赠三套 Agent Skills，手把手教其他 AI 使唤大肥鱼。

---

## 核心特色

- **一条鱼，打好几份工。** 一个助手可以同时派好几单，多个助手也能一起派。每单独占一个 DSH 顶层会话，各跑各的，进度、审批和结果分开处理。大肥鱼还得等子代理和后台 Workflow 全部收工才交卷，甚至能通过 CLI 给自己再派个帮手。
- **三条接入通道，15 个核心操作。** 命令行（CLI）、MCP（stdio 和 Streamable HTTP）和本地 HTTP API 可以同时用。查工作区（含附加目录 `workspaceAdditionalDirectories` 与未归档会话数 `sessionCount`）、模型、权限（含调用偏好版本提醒 `preferencesVersion` / 异常 `preferencesError`）和会话，派活（按调用方当前工作区精确派发，多个工作区共享主目录或未精确命中主目录时拒绝派发并按优先级返回候选工作区，改用 `workspaceId` 重试）、续聊、运行态改配置（含热改模型与推理强度）、停止、答复审批和提问，用 `status` 看聚合状态、用 `progress` 看最新步骤、等任务、取结果，以及读写共享调用偏好（`preferences` / `setPreferences`，纯 Markdown，上限 16 KiB，按实例独立开关且默认关闭外部写入；偏好为自然语言，由调用方 Agent 按 Skill 理解执行，服务端不强制执行且不自动拼接进下游提示词），三条通道都支持。长任务可以分段等：HTTP 和 MCP 单次最长 30 分钟，CLI 逻辑等待最长 24 小时，`--until-done` 可以一直等到收工。
- **给它派活，也给它立规矩。** 每个会话可单独指定 `read-only`、`workspace-write` 等权限预设，不影响手动新建会话的默认权限。审批和提问默认由 WhalePort 接管，审批前能预览工具参数。你可以随时把处理权单向交回当前实例的 DSH 界面，无人领取的审批 60 秒后也会自动转交（可按会话关闭），宿主的报错原文和字段会原样透传。即使停掉 WhalePort，任务也会继续，待处理的审批会自动交回界面。
- **谁派的活，一眼就知道。** 标题前缀可以多选，顺序固定为 `WPort → 客户端 → 接入方式`，例如 `[WPort][Codex][CLI] 检查日志`。没填标题时，等自动摘要生成后再补前缀。勾选「客户端」后，WhalePort 会在新建会话前检查 `client` 短名，漏填时不会留下空会话。
- **授人以鱼，不如教 AI 使唤鱼。** 设置页可分别安装托管 CLI 和三套 Skill（`whaleport-cli`、`whaleport-mcp`、`whaleport-http`），也可以点「复制给 AI」让助手代装。CLI 直接用 DSH 的 Node.js，无需另装。三套 Skill 默认按最低够用预设（如只读）派活，内置以“调用方当前会话权限”为上限的三级审批规则。

**[CLI 命令手册](./docs/CLI.md) · [HTTP API 参考](./docs/HTTP-API.md) · [MCP 工具参考](./docs/MCP.md) · [开发指南](./docs/DEVELOPMENT.md) · [变更记录](./CHANGELOG.md)**

---

## 安装

- **方式一：插件市场安装** — 已装 [dsh-market](https://github.com/dsh-market/dsh-market) 时，在 DSH 左侧栏打开 **「插件市场」**，搜 **`大肥鱼码头`** 或 **`dsh-whaleport`**，一键安装并启用。
- **方式二：手动安装（npm）** — 在 DSH 中进入 **「插件 → 添加插件 → 安装第三方插件」**，输入：

```text
@yulaiz/dsh-whaleport
```

装好后点 **「立即启用」**，按提示重启或重载即可。保持 DSH 开着，进入 **「插件 → 大肥鱼码头 → 设置」** 就能开始接单——挑一种合手的接入方式装好，建议把对应的配套 Skill 也一并装上。

---

## 选择实例

Desktop 和 Web 可以单开，也能同时开着各接各的单——在要用的宿主里分别启用插件就行。Desktop 走内置 Node.js，Web 找不到内置运行时，就直接复用启动服务的 Node.js；托管 CLI 脚本和三套 Skill 全局共用，在任意一边卸载都会影响到所有实例。

各实例的连接配置都放在 `~/.dsh/whaleport/` 下，互不踩脚：Desktop 用 `connection.json`（默认端口 `17431`），Web 用 `connection.web.json`（默认 `17432`），其他自定义实例用 `connection.<profile>.json`（首次启动自动找空闲端口）。

设置页生成的 MCP stdio 配置默认锁死当前实例。终端 CLI 和未指定 `--profile` 的 MCP stdio 在只有一家开张时自动直连；如果 Desktop 和 Web 同时在跑，命令不会替你瞎猜，而是直接报错并列出在线名单，让你用 `--profile <name>` 点名派单——点名之后，就算那家打烊也绝不偷偷改派给别家。

![大肥鱼码头设置页概览：服务状态与标题前缀](docs/images/settings-overview.png)

```sh
whaleport --profile desktop workspaces
whaleport mcp --profile web
```

## 三条接入通道

设置页的「接入方式」摆好了三条并行通道，顺手哪条用哪条，也可以全开着：

- **[命令行（CLI）](./docs/CLI.md)**（默认推荐）：终端里直接用 `whaleport` 派活、催进度、收结果；想让别的 AI 助手也会敲命令来找大肥鱼，记得把 [CLI Skill](./skills/whaleport-cli/SKILL.md) 也装上。
- **[MCP](./docs/MCP.md)**：给 Claude Code、Cursor、Codex 这类原生支持 MCP 的客户端准备。支持 stdio（推荐，免手配令牌，还能让 AI 代配）和 Streamable HTTP，可按需加装 [MCP Skill](./skills/whaleport-mcp/SKILL.md)。
- **[HTTP API](./docs/HTTP-API.md)**：适合本机脚本或你自己的程序直接调用。设置页现成备好了接口地址、`curl` 示例和接口清单，同样提供 [HTTP API Skill](./skills/whaleport-http/SKILL.md)。

![命令行（CLI）接入与 CLI Skill](docs/images/lane-cli.png)

<details>
<summary>展开查看 MCP 接入界面</summary>

![MCP 接入与 MCP Skill](docs/images/lane-mcp.png)

</details>

<details>
<summary>展开查看 HTTP API 接入界面</summary>

![HTTP API 接入与 HTTP API Skill](docs/images/lane-http.png)

</details>

### 安装管理与服务控制

- **轻量确认与独立安装**：CLI 和三套 Skill 都明明白白标出了标准路径，点「安装」或「卸载」都在同排轻确认；展开「其他安装方式」可复制手动命令或「AI 代装」指令。要卸载插件前，建议先在设置页把 CLI 和已装的 Skill 卸干净。
- **本机端口与令牌**：服务只监听 `127.0.0.1`（Desktop 默认 `17431`，Web 默认 `17432`；自启撞端口会自动换一个空闲端口并提示，手动改端口撞了则稳住原服务不动）。换完端口，CLI 和 MCP stdio 自动跟上；点击停止服务不会砍掉正在跑的任务，后续审批和提问自动交回当前实例的 DSH 界面。
- **访问安全**：拿到访问令牌的本机进程可以替你派活、也能代答审批，请只把令牌交给信得过的客户端或本机脚本。

设置页文案和「复制给 AI」的指令会跟着 DSH 界面语言自动切中英文；三套 Skill 本体用英文编写，AI 助手依然会按你对话的语言回复。

---

## CLI 快速上手

CLI 直接复用 DSH 的 Node.js。先摸清门路：查一下已登记的工作区、权限预设和可用模型，把模型和强度换成你手头可用的选项，就能直接派单（Windows PowerShell 用法与完整退出码见 [CLI 手册](./docs/CLI.md)）：

```sh
whaleport workspaces
whaleport permissions
whaleport models
whaleport dispatch --cwd "$PWD" --model deepseek-account/deepseek-flash --effort high --permission read-only --title "测试评审" <<'TASK'
只读评审当前项目。
给出具体位置和验证建议。
TASK
```

*(如果设置页勾选了「客户端」前缀，新建会话或显式传 `--title` 时记得带上 `--client <客户端短名>`。)*

记下回执里的 `sessionId` 和 `profile`，把下面命令中的 `SESSION` 替换为该 `sessionId` 按需执行（多实例同时运行时附带 `--profile <name>`）：

**查看和等待已有任务**

```sh
whaleport status SESSION
whaleport progress SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport result SESSION
```

**需要继续原会话时**

```sh
whaleport resume SESSION --permission read-only --prompt '复评最新改动' --wait
```

**其他按需操作**

| 场景 | 命令示例 |
| --- | --- |
| 定位原会话 | `whaleport sessions --limit 10` |
| 运行态改配置 | `whaleport configure SESSION --interaction-mode desktop` |
| 取消当前回合与活跃子代理 | `whaleport stop SESSION [--agent CHILD_ID]` |

`dispatch` 和 `resume` 默认递完单就立刻返回；带上 `--wait` 会先把回执打到 `stderr`，等大肥鱼干完活再把最终结果打到 `stdout`。`wait` 超时不会取消后台任务，拿同一个 `sessionId` 再等一轮就行；几小时的长活可以用 `--timeout-ms` 给到最长 24 小时，或者用 `--until-done` 一直等到收工（HTTP 和 MCP 单次仍是最长 30 分钟）。

<details>
<summary>展开查看后台派发实战效果（[WPort] 前缀与只读权限）</summary>

![后台派发实战效果：带有 [WPort] 标题前缀与只读权限隔离的 DSH 会话](docs/images/dispatch-in-action.png)

</details>

---

## 权限、标题与交互摘要

- **权限预设**：用 `permissions` 查可选列表，传会话 ID 可看当前生效项；不传 `permission` 时，新会话沿用 DSH 当前默认权限。三套 Skill 要求 DSH 权限与审批不得超过调用方当前会话权限：默认按最低够用预设（如 `read-only`）派活，调用方在自身权限与任务范围内可自主审批或拒绝，超出时再升级给用户（并可让用户选择单次裁决或调高调用方会话权限）。`permissions` 返回的预设若带 `requiresConfirmation: true`（如实验性 `auto` 模式），须先向用户确认风险后再选用。
- **标题前缀**：「标题前缀」默认勾选「WPort」，可按 `WPort → 客户端 → 接入方式` 自由组合，取消最后一项会自动关掉前缀并在重新开启时还原上次勾选项。显式 `title` 含前缀上限为 80 UTF-8 字节。
- **审批与提问**：`dispatch` 默认走 `interactionMode: whaleport`（也可指定 `desktop`）。遇到 `input-required` 先看 `pendingDetails` 核对操作与授权，再用 `respond` 远程拍板，或一键单向转交当前实例的 DSH 界面；非阻塞的 `continued` 后台提问不会挡住读取已完成结果，也不影响续用空闲会话。`whaleport` 模式下无人领取的审批 60 秒后自动转交界面（`--no-auto-handoff` / `autoHandoff: false` 可关闭），只有 `wait` 领取才会停计时，`status` / `result` / `sessions` / `progress` 保持只读。
- **运行态控制与错误透传**：运行中用 `configure` 改权限、交互归属和自动转交，也可按用户明确决定热改 `model` / `effort`（回执 `selection` 表示会话已记录的选择，下一 step 生效，不打断当前请求或同 step 重试，不改全局默认），用 `progress` 只读查看最新步骤、`cursor` 与活跃子代理 `activeSubagents`（运行中的 `external` 外部代理无本地日志，不会列出），用 `stop` 叫停当前回合与活跃子代理（传 `agentId` / `--agent` 可仅中断单个跑偏子代理，再用 `resume` 的 `mode: steer` / `--steer` 在运行中的主会话插队纠偏），用 `sessions` 轻量列出顶层会话（支持按 `cwd` 或 `workspaceId` 筛选）。DSH 的报错原文和 `code`、HTTP `status`、`providerRetryAfterMs` 等字段原样透传（终态在 `error`，运行期重试和子代理失败在 `runtimeErrors`），由调用方结合原文判断原因。
- **MCP & HTTP API**：在「MCP」页签选 stdio 点「复制给 AI」或「复制配置」，或切到 Streamable HTTP 一键复制带地址与令牌的现成配置；HTTP API 直接向 `/v1/<操作名>` 发带 Bearer Token 的 JSON `POST` 即可。

## 调用偏好（可选）

如果你不想每次派活都重复交代“默认用哪个模型、要不要等结果、独立评审开不开新会话”，可以在 **插件 → 大肥鱼码头 → 设置 → 调用偏好** 里写一份自己的纯 Markdown 备忘录（也可直接编辑本机 `~/.dsh/whaleport/preferences.md`，Desktop 与 Web 共享，上限 16 KiB / 约 5,400 汉字，插件升级不会覆盖）。

写法很自由，就像给同事留便签：

```markdown
- 说“让大肥鱼去干”时，默认使用 zai-coding-cn/glm-5.4（effort: max）。
- 独立评审时新开会话，不复用原实施会话。
- 仅要求交给 DSH 时确认送达即可；明确要求跟进时再持续等待。
```

- **如何生效**：安装配套 Skill 后，调用方 Agent 会在需要派发或调度前先查 `permissions` 里的 `preferencesVersion`，仅在有配置且版本变化时读取一次并按规则应用（不会把偏好自动拼进下游任务提示词）。
- **边界与优先级**：偏好的自然语言仅用于调度习惯，不构成额外授权，也不能突破调用方自身权限上限、工作区确认、审批红线或当轮用户的明确指令；服务端不强制执行这些自然语言规则，实际效果取决于调用方 Agent 对 Skill 的遵守与理解。
- **让 AI 助手帮你改**：默认关闭外部写入；在需要信任的实例设置页打开 **允许通过当前实例修改** 后，直接对助手说“帮我记住以后……”即可通过 `preferences` / `setPreferences` 合并写入（未开启时，助手会提示去对应实例开启并给出草稿方便你直接粘贴）。

## 任务与会话恢复生命周期

主流程概览：

```mermaid
flowchart TD
    A["dispatch 派发任务<br/>保存 profile 和 sessionId"] --> B["DSH 后台执行"]
    B --> C{"查看或等待任务"}
    C -->|"仍在运行"| D["progress 查看进展<br/>按需 configure 或 stop"]
    D --> B
    C -->|"需要交互"| E["respond 处理<br/>或在 DSH 界面处理"]
    E --> B
    C -->|"执行完成"| F["result 获取结果"]
    C -->|"出现错误"| G["读取错误并决定下一步"]
```

<details>
<summary>展开查看：客户端退出、上下文压缩或任务中断后如何继续跟进原会话</summary>

```mermaid
flowchart TD
    A["重新打开调用方会话"] --> B{"是否保留原回执"}
    B -->|"有"| C["按原 profile 和 sessionId 查询 status"]
    B -->|"没有"| D["sessions 查找原会话"]
    D --> C
    C --> E{"会话当前状态"}
    E -->|"运行中"| F["progress 查看或 wait 跟进"]
    E -->|"等待交互"| G["检查 pendingDetails"]
    E -->|"已完成"| H["result 获取结果"]
    E -->|"已失败"| I["核对错误并询问用户"]
    I -->|"确认继续且已空闲"| J["resume 原会话"]
```

</details>

- 审批归属与 60 秒自动转交的时序详见 [HTTP API 手册](./docs/HTTP-API.md#权限标题与接管)；关闭自动转交后，审批会由 WhalePort 持续持有，直到被处理、宿主取消或服务释放。
- 宿主仍在重试（`retrying: true`）时不能直接 `resume`；要在重试期立即切换模型，须先 `stop` 确认会话空闲可续用再 `resume`。
- 根回合终态错误随 DSH 会话落盘，可冷读恢复；运行期重试和部分子代理错误保存在插件内存中，已恢复的临时错误会被清理，插件重载也会清空内存状态。

## 美术致谢

图标与横幅为本项目新绘的社区二创插画。大肥鱼（Whale-chan）形象参考了 [DeepSeek Whale-chan](https://github.com/Neko3000/deepseek-whalechan) 与[大肥鱼碎碎念](https://github.com/YuLaiZ/dsh-quip)，感谢 ZipZipPipe、上善无形及社区创作者。本项目与 DeepSeek 官方无隶属关系。转载或商用美术素材前，请查阅[角色来源与使用说明](https://github.com/Neko3000/deepseek-whalechan#-character-ip--fanwork-copyright-attribution)。
