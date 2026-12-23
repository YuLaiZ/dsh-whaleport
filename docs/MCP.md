# 连接 MCP

[返回首页](../README.md) · [English](MCP.en.md)

配好 MCP 后，Claude Code、Cursor、Codex 这些客户端就能直接呼出大肥鱼干活、看进度和取结果。保持 DSH 运行，在 DSH 设置 →「大肥鱼码头」的「接入方式」里切到「MCP」，按你的客户端选择传输方式，也可单独安装 [MCP Skill](../skills/whaleport-mcp/SKILL.md) 让 AI 助手更顺手地派活。

两种方式提供的工具完全一致，日常使用推荐 `stdio`：

| 传输方式 | 适用场景 | 配置方式 |
| --- | --- | --- |
| **stdio**（推荐） | 本地桌面客户端（如 Claude Code、Cursor、Codex） | 客户端直接启动，无需手动配置令牌，支持「复制给 AI」自动配置 |
| **Streamable HTTP** | 需要通过本机 HTTP URL 接入的客户端 | 点击「复制配置」（含当前地址和令牌），手动粘贴到客户端设置 |

在设置页点击「查看配置 JSON」即可展开查看生成的配置格式（具体合并位置以各客户端配置文件为准）。

## stdio

设置页生成的 `stdio` 配置始终绑定当前实例。`args` 末尾包含 `"--profile", "<profile>"`，例如 Desktop 使用 `"--profile", "desktop"`，Web 使用 `"--profile", "web"`。每次调用工具都会重新检查指定实例，停服后不会切换到其他实例。

手动运行 `whaleport mcp` 时，只有一个实例运行可省略 `--profile`。多个实例运行时，命令会列出名称，请用 `--profile <name>` 指定目标。Streamable HTTP 请从目标实例复制地址与令牌。

在 `~/.dsh/whaleport/` 下，Desktop 使用 `connection.json`（默认端口 `17431`），Web 使用 `connection.web.json`（`17432`），其他实例使用 `connection.<profile>.json`（首次启动分配空闲端口）。Desktop 使用内置 Node.js。找不到内置运行时时，Web 使用启动服务的 Node.js。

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

## 验证是否接通

配置完成并重启/重载客户端后，可以通过以下两步确认已经真正连上本机 DSH：

1. 检查客户端的 MCP 工具列表，确认 `whaleport` 下出现了 `workspaces`、`models`、`permissions`、`sessions`、`respond`、`dispatch`、`resume`、`configure`、`stop`、`status`、`wait`、`result` 共 12 个工具。
2. 在对话里直接让 AI 帮你“查询一下 DSH 当前有哪些工作区和可用模型”。如果能正确返回列表（`stdio` 模式仅列出工具还不足以说明连上服务），就说明一切就绪。

## 工具参数参考（供开发调试）

如果你想手动调试 MCP `tools/call` 请求，常见调用格式如下（完整字段和状态说明见 [HTTP API 手册](HTTP-API.md)）：

1. **派发任务（`dispatch`）**：替换绝对路径、模型和强度后调用，保存返回的 `sessionId`。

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

2. **查询或等待（`status` / `wait`）**：`wait` 的客户端工具超时应大于参数中的 `timeoutMs`；超时后用同一 `sessionId` 再次等待即可。

```json
{"name":"wait","arguments":{"sessionId":"session-example","timeoutMs":30000}}
```

3. **读取结果或续用（`result` / `resume`）**：`result` 读取最新快照，需要追加新指令时才调用 `resume`。

4. **定位、改配置或停止（`sessions` / `configure` / `stop`）**：回执丢失或并发多任务时用 `sessions` 定位原会话（不激活冷会话）；运行中用 `configure` 改权限、交互归属或自动转交（至少传一项）；用 `stop` 取消当前活跃回合。

```json
{"name":"sessions","arguments":{"query":"评审","limit":10}}
```

```json
{"name":"configure","arguments":{"sessionId":"session-example","interactionMode":"whaleport","autoHandoff":false}}
```

```json
{"name":"stop","arguments":{"sessionId":"session-example"}}
```

`configure` 先应用权限，失败则立即终止且不改交互模式、不改自动转交、不转交挂起项；切到 `desktop` 会把该会话下全部 WhalePort 挂起项一次性转交当前实例的 DSH 界面并返回 `handedOffCount`；改权限不会自动放行已挂起的请求，之后请重新查看 `pendingDetails`（若挂起的是 PTC `run_code` 工具审批，DSH 宿主切换沙箱模式时可能直接中止原工具调用）。`stop` 返回 `accepted: true`，或根回合已空闲/已卸载时返回 `accepted: false` 与 `alreadyIdle: true`，两者都附带最新快照，子代理或 Workflow 仍在运行时不会被取消。

**权限与交互**。`permissions` 传 `{}` 列出预设，传 `sessionId` 查询当前权限。`dispatch` 和 `resume` 都接受 `permission`、`title`、`client`、`interactionMode` 和 `autoHandoff`。显式标题关闭自动摘要。新建默认 `whaleport`，可指定 `desktop`，续用省略则保留内存中的路由（插件重载后丢失）。`autoHandoff` 控制 `whaleport` 模式下无人领取的交互是否在 60 秒后自动转交界面：新建默认 `true`，`resume` 和 `configure` 省略保留旧值；只有 `wait` 返回该交互才停止计时，`status`、`result`、`sessions` 保持只读。派发与续用回执带实际接收请求的实例 `profile`，重开原会话时按 `profile` + `sessionId` 查 `status`。

先检查 `isError`。`content[0].text` 在失败时为错误文本，成功时为 JSON 字符串。提交中断先核实投递情况。遇到 `input-required`，检查 `pendingDetails` 的来源和授权。下例把一项 WhalePort 请求转交该实例的 DSH 界面。

```json
{"name":"respond","arguments":{"sessionId":"session-example","interactionId":"interaction-example","handoffToDesktop":true}}
```

`continued` 用 `callId` 回答。来源为 `desktop` 时，请在该实例的 DSH 界面中处理。处理后继续 `wait`。

**错误透传**。`status`、`wait`、`result` 原样透传 DSH 的错误原文与字段：回合终态失败放在 `error`（`message`、`code`、HTTP `status`、`providerRetryAfterMs`、`requestId`、`offloadImages`）；宿主仍在重试或子代理失败而根回合继续运行时，快照保持真实 `running` 并附带 `runtimeErrors`（含来源 `sessionId`、`isSubagent`、`retrying` 等），`wait` 遇到未通知过的错误会立即返回。不要仅凭 429 认定额度耗尽，要结合原文判断；确认后告知受影响的会话、模型和状态并询问下一步，保留原会话，未经用户决定不重试、不切模型/供应商/账户、不降推理强度、不重新派发或自行接管。宿主仍在重试时不可直接 `resume`；用户要暂停只 `stop`；仅当用户明确要求切换模型继续时，先 `stop` 确认可续用再 `resume`。MCP 单次 `wait` 上限 30 分钟（`timeoutMs` 最大 `1800000`）。完整参数和回执见 [HTTP API 手册](HTTP-API.md)。
