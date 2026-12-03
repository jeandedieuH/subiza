import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { assertSafeOutboundUrl } from '@subiza/auth'
import type { McpToolDefinition, McpTransport } from '@subiza/shared'

export interface McpConnectionOptions {
  endpointUrl: string
  transport: McpTransport
  authHeaders?: Record<string, string>
  ssrfAllowlist?: string | undefined
}

function createSsrfCheckedFetch(allowlist?: string | undefined): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    // Validate every request URL before the SDK transport writes to the socket.
    // Redirect validation remains transport-owned; endpoint changes are revalidated on each connect/call.
    await assertSafeOutboundUrl({ url, allowlist })
    return fetch(input, init)
  }) as unknown as typeof fetch
}

export interface McpClientSession {
  listTools(): Promise<McpToolDefinition[]>
  callTool(input: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
  close(): Promise<void>
}

export async function connectMcpClient({
  endpointUrl,
  transport,
  authHeaders = {},
  ssrfAllowlist
}: McpConnectionOptions): Promise<McpClientSession> {
  await assertSafeOutboundUrl({ url: endpointUrl, allowlist: ssrfAllowlist })

  const url = new URL(endpointUrl)
  const requestInit: RequestInit = { headers: authHeaders }
  const fetchImpl = createSsrfCheckedFetch(ssrfAllowlist)
  const client = new Client({ name: 'subiza', version: '0.1.0' })

  if (transport === 'http_sse') {
    await client.connect(
      new SSEClientTransport(url, {
        requestInit,
        // The SDK uses this fetch for POSTs; the initial SSE request still receives requestInit headers.
        fetch: fetchImpl
      } as ConstructorParameters<typeof SSEClientTransport>[1])
    )
  } else {
    await client.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit,
        fetch: fetchImpl
      } as ConstructorParameters<typeof StreamableHTTPClientTransport>[1])
    )
  }

  return {
    async listTools() {
      const result = await client.listTools()
      return result.tools.map((tool) => ({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema:
          tool.inputSchema && typeof tool.inputSchema === 'object'
            ? (tool.inputSchema as Record<string, unknown>)
            : {},
        annotations:
          'annotations' in tool && tool.annotations && typeof tool.annotations === 'object'
            ? (tool.annotations as Record<string, unknown>)
            : {}
      }))
    },
    async callTool({ name, arguments: args }) {
      return client.callTool({ name, arguments: args })
    },
    async close() {
      await client.close()
    }
  }
}

export async function withMcpClient<T>(
  options: McpConnectionOptions,
  callback: (session: McpClientSession) => Promise<T>
): Promise<T> {
  const session = await connectMcpClient(options)
  try {
    return await callback(session)
  } finally {
    await session.close().catch(() => {})
  }
}
