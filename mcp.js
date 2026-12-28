import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { tools, validate } from './src/tools.js'
import pkg from './package.json'

function server(call) {
  const service = new Server({ name: 'whaleport', version: pkg.version }, { capabilities: { tools: {} } })
  service.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  service.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    try {
      const args = params.arguments ?? {}
      validate(params.name, args)
      const value = await call(params.name, args, signal)
      return { content: [{ type: 'text', text: JSON.stringify(value) }] }
    } catch (e) {
      return Array.isArray(e.workspaces)
        ? { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: e.message, workspaces: e.workspaces }) }] }
        : { isError: true, content: [{ type: 'text', text: e.message }] }
    }
  })
  return service
}
export async function stdio(call) {
  await server(call).connect(new StdioServerTransport())
}
export async function http(req, res, body, call) {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const service = server(call)
  res.once('close', () => void service.close())
  await service.connect(transport)
  await transport.handleRequest(req, res, body)
}
