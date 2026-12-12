import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { CODEX_BUILT_IN_SERVER_NAME, codexLaunch } from '@/app/ai/acp/codex'
import { builtInMCPServer } from '@/app/integrations/mcp'

const CodexConfig = v.object({
  mcp_servers: v.record(
    v.string(),
    v.object({
      url: v.string(),
      http_headers: v.record(v.string(), v.string()),
      default_tools_approval_mode: v.string()
    })
  )
})

const external = { name: 'linear', command: '/usr/bin/linear-mcp', args: [], env: [] }

describe('codexLaunch', () => {
  test("gives Codex Kalka's server through its config, with its tools approved", () => {
    const builtIn = builtInMCPServer({ authorizationToken: 'secret' })
    const launch = codexLaunch([builtIn, external])

    expect(launch.mcpServers).toEqual([external])
    const parsed = v.safeParse(
      v.pipe(v.string(), v.parseJson(), CodexConfig),
      launch.env.CODEX_CONFIG
    )
    if (!parsed.success) throw new Error('CODEX_CONFIG is not the expected JSON')
    const server = parsed.output.mcp_servers[CODEX_BUILT_IN_SERVER_NAME]
    expect(server.default_tools_approval_mode).toBe('approve')
    expect(server.url).toBe('url' in builtIn ? builtIn.url : '')
    expect(server.http_headers.Authorization).toBe('Bearer secret')
  })

  test('keeps a name of its own, apart from the hosted Kalka connector', () => {
    expect(CODEX_BUILT_IN_SERVER_NAME).not.toBe('kalka')
  })

  test('leaves the servers alone when Kalka has none of its own to send', () => {
    expect(codexLaunch([external])).toEqual({ env: {}, mcpServers: [external] })
  })
})
