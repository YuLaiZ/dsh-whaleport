# 开发指南

[返回首页](../README.md) · [English](DEVELOPMENT.en.md)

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

```text
CLI ─────────────────┐
MCP stdio → CLI ─────┼→ POST /v1/* ─┐
HTTP client ─────────┘              ├→ operations → DSH
MCP Streamable HTTP → POST /mcp ────┘
DSH Settings → /api/whaleport/settings → service / links
```

- `src/client.js` 在宿主中加载设置页。`src/index.js` 注册宿主设置路由，管理回环监听、认证和端口。`src/local.js` 处理连接文件路径、托管启动脚本和 Skill 目录链接。macOS 和 Windows 启动脚本共用 `SHIM_VERSION`。只有已安装的脚本需要更新时才递增这个数字。插件加载时将无版本标记的托管脚本视为版本 0，路径有效时只升级旧版本。
- `bin/whaleport.mjs` 解析 CLI 参数，按需启动 stdio。`src/tools.js` 定义共享参数校验和工具描述。两种 MCP 传输使用同一组工具。
- `src/core.js` 对接工作区、模型、会话、子代理和 Workflow。通过目标会话的 `agent.model.select/current` 设置并核对模型，避免调用会写入手动新建默认值的 `sessionController.selectModel`。

`src/index.js` 将来源和前缀配置传给 `src/core.js`。派发时先设置会话权限与标题，再于 `prompt` 前登记交互模式，失败恢复原模式。模式只保存在内存中。

`src/core.js` 创建 `src/gate.js` 的 `interactionGate(ctx)`，前置监听 `approval/request` 和 `user-questions/request`。按根会话路由，接管时登记待决项、异步读取参数预览并唤醒 `wait`。`status` 合并这些项、后台提问投影和宿主界面事件。`respond` 按 `interactionId` 在门控层结算或调用 `next()` 转交当前实例的 DSH 界面，按 `callId` 则由核心调用 `userQuestions.answer`。两条问答路径共用 `answerOf`。卸载时取消挂起项、唤醒等待者并移除监听。

`src/core.js` 同时创建 `src/effort.js` 的 `effortController(ctx)`，为显式开启 `effortMode: "adaptive"` 的顶层会话前置监听 `agent/request` 并观察 `llm/stream` 与 `tools/result`，实现开局规划高思考、常规执行降档、可行动工具报错临时升档以及超长思考/复读自动熔断冷却或锁低；未启用自适应的会话与普通手动会话完全不受影响。

## 兼容与验证

插件要求 DSH 的 Node.js ≥22.15.0，并支持 DSH `>=0.3.0-rc.1 <0.4.0-0`。升级宿主时检查注入服务、模型解析、会话事件、子代理槽位、Workflow 持久事件、设置页加载和内置 Node.js 的定位与启动。

测试用模拟宿主和 jsdom 检查插件，并通过真实回环连接和子进程验证 CLI 和 MCP。打包脚本将 tgz 写入 `dist/`，在临时 HOME 和空缓存中离线安装，核对文档、资源、重复安装及模拟升级。

接口变更时同步更新[双语手册](HTTP-API.md)、受影响的 Skill 和[变更记录](../CHANGELOG.md)。
