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
whaleport sessions [--cwd DIR] [--query TEXT] [--limit N]
whaleport respond SESSION (--interaction-id ID | --call-id ID) ACTION
whaleport dispatch --model PROVIDER/MODEL [--cwd DIR] [--effort ID] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport resume SESSION [--model PROVIDER/MODEL [--effort ID]] [--permission PRESET] [--title TEXT] [--client NAME] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff] [--prompt TEXT] [--wait [--timeout-ms MS | --until-done]]
whaleport configure SESSION [--permission PRESET] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff]
whaleport stop SESSION
whaleport status SESSION
whaleport result SESSION
whaleport wait SESSION [--timeout-ms MS | --until-done]
whaleport install cli|whaleport-cli|whaleport-mcp|whaleport-http
whaleport mcp [--profile NAME]
```

- `--cwd` 默认为当前目录，相对路径会自动转为绝对路径，须恰好匹配已登记的工作区根目录（不会自动向上查找父目录）。
- 省略 `--prompt` 时，可通过管道或 here-document 传入 UTF-8 任务文本。
- `resume` 不传 `--model` 时沿用原会话的模型选择。
- `--timeout-ms` 取值范围为 `1` 至 `86400000` 毫秒（最长 24 小时），默认 `30000` 毫秒。这是一次等待的总预算，适用于 `wait`、`dispatch --wait` 和 `resume --wait`。CLI 每次最多等待 240 秒，单段超时且仍有剩余预算时会自动继续等待同一会话；HTTP 和 MCP 的单次请求上限仍为 30 分钟。
- `--until-done` 不限时长，一直等到会话收工、需要交互或出现需关注的错误；与 `--timeout-ms` 互斥，且需要配合 `wait`、`dispatch --wait` 或 `resume --wait`。
- `install` 每次安装一个组件；若已有符合来源的 Skill 链接会自动复用，遇到路径冲突则保留原文件不动。
- `mcp` 用于启动 [MCP stdio 服务](MCP.md#stdio)；如果移动过 DSH 或插件目录，请重新复制一次客户端配置。

## 会话选项与代答

`dispatch` 和 `resume` 均支持以下选项。

- `--permission PRESET` 取自 `permissions` 的 `options[].value`，不能写入 `custom`。省略时由宿主管理。用 `whaleport permissions SESSION` 检查 `current.preset`。
- `--title TEXT` 固定标题并关闭自动摘要，回执含 `title`、`titleTruncated`。标题前缀默认加 `[WPort]`，可多选，顺序固定为「WPort → 客户端 → 接入方式」。全选并传入 `--client Codex` 时显示 `[WPort][Codex][CLI]`。含前缀最多 80 个 UTF-8 字节。
- 开启标题前缀并勾选「客户端」时，`dispatch` 和显式传入 `--title` 的 `resume` 必须提供客户端短名 `--client`。普通 `resume` 无需提供。
- `--interaction-mode whaleport|desktop` 控制后续交互。新建默认 `whaleport`，续用时省略会保留当前内存中的路由（插件重载后丢失，需重新指定）。
- `--auto-handoff | --no-auto-handoff` 控制无人领取的交互是否在 60 秒后自动转交当前实例的 DSH 界面。新建 `whaleport` 会话默认开启；`resume` 和 `configure` 省略时保留旧值，显式传入则覆盖。只有 `wait` 返回该交互才会停止计时，`status`、`result`、`sessions` 保持只读。用户要求只能由主 Agent 处理时传 `--no-auto-handoff`。
- 回执附带实际接收请求的实例 `profile`（以及 `interactionMode`、`autoHandoff`、`permission`），重开原会话时按 `profile` + `sessionId` 查 `status`。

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

## 运行态控制与会话发现

- `whaleport configure SESSION [--permission PRESET] [--interaction-mode whaleport|desktop] [--auto-handoff | --no-auto-handoff]`：运行中修改顶层会话的权限、交互归属或自动转交，至少传一项。先应用权限，失败则立即终止，不改交互模式、不改自动转交、不转交挂起项。切到 `desktop` 会把该会话下 WhalePort 持有的全部挂起项一次性转交当前实例的 DSH 界面（不受 `autoHandoff` 限制），回执含 `handedOffCount`；切回 `whaleport` 只接管后续新交互。改权限不会自动放行已挂起的请求，之后请重新查看 `pendingDetails`（若挂起的是 PTC `run_code` 工具审批，DSH 宿主切换沙箱模式时可能直接中止原工具调用）。`permission` 随 DSH 会话持久化；`interactionMode` 与 `autoHandoff` 仅存于 WhalePort 内存，插件重载后重置。
- `whaleport stop SESSION`：取消当前活跃的根回合，保留排队消息。宿主接收取消时返回 `accepted: true`；根回合已空闲或已卸载时返回 `accepted: false` 与 `alreadyIdle: true`（即使子代理或 Workflow 仍在运行，`stop` 也不会取消它们）。两者都附带最新聚合快照，请结合 `status` 与 `activeChildren` 判断是否真正停下。会话不存在会报错；子会话与侧会话 ID 不支持。由于排队消息被保留，取消后可能已开始新回合，回执丢失时不要盲目重发 `stop`。
- `whaleport sessions [--cwd DIR] [--query TEXT] [--limit N]`：按最近活动列出一个实例下的顶层会话，不激活冷会话。`--cwd` 须等于会话工作区的绝对路径，`--query` 对标题做大小写不敏感匹配，`--limit` 为 `1` 至 `100`（默认 `20`）。每项含 `sessionId`、`title`、`cwd`、`running`（宿主的根回合布尔值，不等于聚合 `status`）、`updatedAt`，以及内存中尚存的 `interactionMode` / `autoHandoff` 和已挂载会话的 `permission`。子代理、侧会话和已归档会话被排除。

```sh
whaleport sessions --cwd "$PWD" --query 评审 --limit 10
whaleport configure "$sid" --interaction-mode whaleport --no-auto-handoff
whaleport configure "$sid" --permission workspace-write
whaleport stop "$sid"
```

## 错误与重试期

`status`、`wait`、`result` 会原样透传 DSH 的错误原文与字段：回合终态失败放在 `error`（`message`、`code`、`status`、`providerRetryAfterMs`、`requestId`、`offloadImages`，均可选）；宿主仍在重试或子代理失败而根回合继续运行时放在 `runtimeErrors` 数组（含 `sessionId`、`isSubagent`、`retrying`，重试中另有 `retryId`、`retry`、`maxRetries`、`delayMs`、`provider`）。不要仅凭 HTTP 429 判定额度耗尽，要结合原文判断。确认额度耗尽时立即告知用户受影响的会话、模型和状态并询问下一步，保留原会话；未经用户决定不重试、不切换模型/供应商/账户、不降推理强度、不重新派发或自行接管。宿主仍在重试（`retrying: true`）时不可直接 `resume`；用户要暂停只 `stop`；仅当用户明确要求切换模型继续时，先 `stop` 确认可续用再 `resume`。

## 脚本退出码说明

所有接口命令都向 `stdout` 输出 JSON。`dispatch` 和 `resume` 默认异步返回回执；加 `--wait` 时会先向 `stderr` 输出接收回执，待结束后向 `stdout` 输出等待结果。返回字段详见 [HTTP API 手册](HTTP-API.md)。

| 退出码 | 含义与处理建议 |
| --- | --- |
| `0` | 调用成功。仍需读取返回 JSON 中的 `status`（`accepted`、`running`、`completed` 等均返回 `0`）。 |
| `1` | 参数错误、服务未启动或连接失败，请查看 `stderr`。若提交期间断连，先去 DSH 核实任务是否已创建。 |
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
