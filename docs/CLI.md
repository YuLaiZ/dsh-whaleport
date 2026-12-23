# WhalePort 命令行

[返回首页](../README.md) · [English](CLI.en.md)

用一行命令就能把活派给本机的大肥鱼，查进度、拿结果、续聊都能直接在终端搞定。

## 快速安装与验证

1. 打开 DSH 设置 →「大肥鱼码头」，确认「服务」显示「运行中」。
2. 在「接入方式」的「命令行 (CLI)」中，点击「安装」并确认（如需教 AI 助手使用命令，可一起安装「CLI Skill」）。
3. 在终端运行以下命令验证：

```sh
whaleport --version
whaleport workspaces
```

- **找不到 `whaleport` 时**，Windows 用户请先新开一个终端窗口。如果仍找不到命令，请检查用户 `PATH` 中是否有 `%USERPROFILE%\.local\bin`。macOS 用户请将 `~/.local/bin` 加入 `PATH`。两个平台都可以直接用设置页显示的完整路径运行命令。
- **其他安装方式**：展开折叠区即可选择「手动安装」（复制安装命令自己执行）或「AI 代装」（发给助手帮你安装并测试连接）。完成后点击「刷新」即可更新状态。

## 选择实例

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。

设置页生成的 MCP stdio 配置绑定当前实例。未指定 `--profile` 时，CLI 和 MCP stdio 自动连接唯一运行的实例。多个实例同时运行时，命令会报错并列出名称，请用 `--profile <name>` 指定目标。指定后即使目标停服也不会切换到其他实例。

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
whaleport respond SESSION (--interaction-id ID | --call-id ID) ACTION
whaleport dispatch --model PROVIDER/MODEL [--cwd DIR] [--effort ID] [--effort-mode fixed|adaptive] [--fallback-effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--prompt TEXT] [--wait [--timeout-ms MS]]
whaleport resume SESSION [--model PROVIDER/MODEL [--effort ID]] [--effort-mode fixed|adaptive] [--fallback-effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--prompt TEXT] [--wait [--timeout-ms MS]]
whaleport status SESSION
whaleport result SESSION
whaleport wait SESSION [--timeout-ms MS]
whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http
whaleport mcp [--profile NAME]
```

- `--cwd` 默认为当前目录，相对路径会自动转为绝对路径，须恰好匹配已登记的工作区根目录（不会自动向上查找父目录）。
- 省略 `--prompt` 时，可通过管道或 here-document 传入 UTF-8 任务文本。
- `resume` 不传 `--model` 时沿用原会话的模型选择。
- `--timeout-ms` 取值范围为 `1` 至 `1800000` 毫秒，默认 `30000` 毫秒。这是一次等待的总预算。CLI 每次最多等待 240 秒，单段超时且仍有剩余预算时会自动继续等待同一会话。
- `install` 每次安装一个组件；若已有符合来源的 Skill 链接会自动复用，遇到路径冲突则保留原文件不动。
- `mcp` 用于启动 [MCP stdio 服务](MCP.md#stdio)；如果移动过 DSH 或插件目录，请重新复制一次客户端配置。

## 会话选项与代答

`dispatch` 和 `resume` 均支持以下选项。

- `--permission PRESET` 取自 `permissions` 的 `options[].value`，不能写入 `custom`。省略时由宿主管理。用 `whaleport permissions SESSION` 检查 `current.preset`。
- `--title TEXT` 固定标题并关闭自动摘要，回执含 `title`、`titleTruncated`。标题前缀默认加 `[WPort]`，可多选，顺序固定为「WPort → 客户端 → 接入方式」。全选并传入 `--client Codex` 时显示 `[WPort][Codex][CLI]`。含前缀最多 80 个 UTF-8 字节。
- 开启标题前缀并勾选「客户端」时，`dispatch` 和显式传入 `--title` 的 `resume` 必须提供客户端短名 `--client`。普通 `resume` 无需提供。
- `--interaction-mode whaleport|desktop` 控制后续交互。新建默认 `whaleport`，续用时省略会保留当前内存中的路由。
- `--effort-mode fixed|adaptive` 控制思考强度策略（默认 `fixed`）。设为 `adaptive` 时按会话启用自适应调档：每轮开局规划期（前 2 步）保持高思考，常规执行期自动降为低档（默认选模型支持的最低非 `off` 档，也可用 `--fallback-effort ID` 显式指定），工具执行报错时临时升回高思考排障，触发单步超长思考或复读循环时自动熔断冷却/锁低，且不影响未启用的普通会话。

遇到 `input-required`，从 `pendingDetails` 读取来源，使用顶层会话 ID。`whaleport` 用 `--interaction-id`，`continued` 仅能用 `--call-id` 回答。来源为 `desktop` 时，请在该实例的 DSH 界面中处理。核对 `toolName` 与 `toolArgumentsPreview` 后仅执行已授权的动作。下列命令分别对应不同请求，每次只选一种。

```sh
whaleport respond SESSION --interaction-id ID --decision reject
whaleport respond SESSION --interaction-id ID --reject-plan --feedback 'Revise scope'
whaleport respond SESSION --interaction-id ID --selected A --selected B
whaleport respond SESSION --call-id CALL --custom 'Use UTF-8'
whaleport respond SESSION --interaction-id ID --handoff-to-desktop
whaleport respond SESSION --interaction-id ID --stdin <<'JSON'
{"answers":[{"id":"a","selected":["A"]},{"id":"b","custom":"Line 1\nLine 2"}]}
JSON
```

工具审批用 `--decision allow-once|reject|cancel`。单项计划或权限题可用 `--approve` 或 `--reject-plan`，只有拒绝计划时可加 `--feedback`。`--cancel` 取消阻塞提问。`--answers-json` 接收答案数组，`--stdin` 接收覆盖同名参数的 JSON 对象，会话 ID 不得冲突。核对 `settled` 后继续 `wait`。

## 脚本退出码说明

所有接口命令都向 `stdout` 输出 JSON。`dispatch` 和 `resume` 默认异步返回回执；加 `--wait` 时会先向 `stderr` 输出接收回执，待结束后向 `stdout` 输出等待结果。返回字段详见 [HTTP API 手册](HTTP-API.md)。

| 退出码 | 含义与处理建议 |
| --- | --- |
| `0` | 调用成功。仍需读取返回 JSON 中的 `status`（`accepted`、`running`、`completed` 等均返回 `0`）。 |
| `1` | 参数错误、服务未启动或连接失败，请查看 `stderr`。若提交期间断连，先去 DSH 核实任务是否已创建。 |
| `2` | `status`、`result`、`wait` 或 `--wait` 返回以下四种状态之一时，从 `stdout` 读取 `status`（`failed`、`unknown`、`timeout` 或 `input-required`）按需处理。 |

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
