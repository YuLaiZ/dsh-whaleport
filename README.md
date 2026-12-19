# <img src="icon.png" alt="" width="36" height="36" align="absmiddle"> DSH WhalePort · 大肥鱼码头

[![npm version](https://img.shields.io/npm/v/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![npm downloads](https://img.shields.io/npm/dm/@yulaiz/dsh-whaleport)](https://www.npmjs.com/package/@yulaiz/dsh-whaleport) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

简体中文 · [English](./README.en.md) · [GitHub](https://github.com/YuLaiZ/dsh-whaleport)

![三个 Agent 在码头递任务、催进度，大肥鱼正忙着敲键盘](assets/whaleport.webp)

**大肥鱼码头开张了！** 让 Codex、Claude Code、OpenCode 等外部 AI 助手或本地脚本，随时把开发、评审和排查活儿派给本机的 DeepSeek Harness（大肥鱼，DSH Desktop 或 DSH Web）去干。

定好工作区、模型和推理强度，大肥鱼就在后台另开一个独立会话默默把活接下，**绝不抢你手头正聊的窗口**；拿着返回的 `sessionId`，随时催进度、拍审批、收成果，或者沿着原会话接着派下一棒。

---

## 核心特色

- **后台单开接单，不抢主窗口**：每次派活都在 DSH 另起一个独立顶层会话（DSH 自己的会话也能调 CLI 自调度），不打扰手头对话，还会等子代理和后台 Workflow 全部收工才交卷。
- **三条并行通道，9 个核心操作**：命令行（CLI）、MCP（stdio 与 Streamable HTTP）与本地 HTTP API 齐头并进；同一套 9 项操作覆盖查工作区/模型/权限、派发、续用、审批作答、查进度与取结果，支持单次最长 30 分钟的分段长等待。
- **权限不串味，审批可遥控**：按会话独立指定权限预设（`read-only` / `workspace-write` 等），**绝不污染**你手动新建会话时的全局默认权限；审批与提问默认由 WhalePort 远程接管（附带工具参数预览），随时可一键单向转回当前实例的 DSH 界面；就算中途停服，在跑的活也不会断，挂起的审批会自动交回界面处理。
- **多选标题前缀，一眼认清谁派的活**：支持固定顺序多选 `WPort → 客户端 → 接入方式`（如 `[WPort][Codex][CLI] 检查日志`）；没填标题时，会等自动摘要生成后补上前缀；勾选「客户端」后自动把关 `client` 短名，避免漏传留下一堆空白会话。
- **零额外依赖，附赠三套 Skill**：直接复用 DSH 的 Node.js，不用另外折腾运行环境。设置页一键装好托管 CLI 与 `whaleport-cli` / `whaleport-mcp` / `whaleport-http` 三套配套 Skill（默认只读派发、内置三级审批纪律），懒得手配还能直接点「复制给 AI」让助手自己搞定。

---

## 安装

- **方式一：插件市场安装** — 已装 [dsh-market](https://github.com/dsh-market/dsh-market) 时，在 DSH 左侧栏打开 **「插件市场」**，搜 **`大肥鱼码头`** 或 **`dsh-whaleport`**，一键安装并启用。
- **方式二：手动安装（npm）** — 在 DSH 中进入 **「插件 → 添加插件 → 安装第三方插件」**，输入：

```text
@yulaiz/dsh-whaleport
```

装好后点 **「立即启用」**，按提示重启或重载即可。保持 DSH 开着，打开设置里的 **「大肥鱼码头」** 就能开始接单——挑一种合手的接入方式装好，建议把对应的配套 Skill 也一并装上。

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

- **命令行（CLI）**（默认推荐）：终端里直接用 `whaleport` 派活、催进度、收结果；想让别的 AI 助手也会敲命令来找大肥鱼，记得把 [CLI Skill](./skills/whaleport-cli/SKILL.md) 也装上。
- **MCP**：给 Claude Code、Cursor、Codex 这类原生支持 MCP 的客户端准备。支持 stdio（推荐，免手配令牌，还能让 AI 代配）和 Streamable HTTP，可按需加装 [MCP Skill](./skills/whaleport-mcp/SKILL.md)。
- **HTTP API**：适合本机脚本或你自己的程序直接调用。设置页现成备好了接口地址、`curl` 示例和接口清单，同样提供 [HTTP API Skill](./skills/whaleport-http/SKILL.md)。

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

记下回执里的 `sessionId`，换掉下面的 `SESSION`，就能随时催进度、等收工、拿成果，或者沿着同一个会话继续追问：

```sh
whaleport status SESSION
whaleport wait SESSION --timeout-ms 60000
whaleport result SESSION
whaleport resume SESSION --permission read-only --prompt '复评最新改动' --wait
```

`dispatch` 和 `resume` 默认递完单就立刻返回；带上 `--wait` 会先把回执打到 `stderr`，等大肥鱼干完活再把最终结果打到 `stdout`。`wait` 超时不会取消后台任务，拿同一个 `sessionId` 再等一轮就行。

<details>
<summary>展开查看后台派发实战效果（[WPort] 前缀与只读权限）</summary>

![后台派发实战效果：带有 [WPort] 标题前缀与只读权限隔离的 DSH 会话](docs/images/dispatch-in-action.png)

</details>

---

## 权限、标题与交互摘要

- **权限预设**：用 `permissions` 查可选列表，传会话 ID 可看当前生效项；不传 `permission` 时，新会话沿用 DSH 当前默认权限。三套 Skill 默认显式传 `read-only`，只在明确授权的范围内切到 `workspace-write`。
- **标题前缀**：「标题前缀」默认勾选「WPort」，可按 `WPort → 客户端 → 接入方式` 自由组合，取消最后一项会自动关掉前缀并在重新开启时还原上次勾选项。显式 `title` 含前缀上限为 80 UTF-8 字节。
- **审批与提问**：`dispatch` 默认走 `interactionMode: whaleport`（也可指定 `desktop`）。遇到 `input-required` 先看 `pendingDetails` 核对操作与授权，再用 `respond` 远程拍板，或一键单向转交当前实例的 DSH 界面；非阻塞的 `continued` 后台提问不会挡住读取已完成结果，也不影响续用空闲会话。
- **MCP & HTTP API**：在「MCP」页签选 stdio 点「复制给 AI」或「复制配置」，或切到 Streamable HTTP 一键复制带地址与令牌的现成配置；HTTP API 直接向 `/v1/<操作名>` 发带 Bearer Token 的 JSON `POST` 即可。

## 文档导航

[CLI 手册](./docs/CLI.md) · [MCP 手册](./docs/MCP.md) · [HTTP API 手册](./docs/HTTP-API.md) · [开发指南](./docs/DEVELOPMENT.md) · [变更记录](./CHANGELOG.md)

## 美术致谢

图标与横幅为本项目新绘的社区二创插画。大肥鱼（Whale-chan）形象参考了 [DeepSeek Whale-chan](https://github.com/Neko3000/deepseek-whalechan) 与[大肥鱼碎碎念](https://github.com/YuLaiZ/dsh-quip)，感谢 ZipZipPipe、上善无形及社区创作者。本项目与 DeepSeek 官方无隶属关系。转载或商用美术素材前，请查阅[角色来源与使用说明](https://github.com/Neko3000/deepseek-whalechan#-character-ip--fanwork-copyright-attribution)。
