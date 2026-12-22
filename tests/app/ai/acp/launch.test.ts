import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { CODEX_BUILT_IN_SERVER_NAME, agentLaunch } from '@/app/ai/acp/launch'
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
const builtIn = builtInMCPServer({ authorizationToken: 'secret' })
const usual = { access: 'ask', web: 'ask' } as const

describe('Codex', () => {
  test("gets Kalka's server through its config, with its tools approved", () => {
    const launch = agentLaunch('codex', [builtIn, external], usual)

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

  test('searches live only once the person allows the web', () => {
    const searchFor = (web: 'off' | 'ask' | 'on') => {
      const { env, mcpServers } = agentLaunch('codex', [external], { access: 'ask', web })
      expect(mcpServers).toEqual([external])
      return JSON.parse(env.CODEX_CONFIG)
    }
    expect(searchFor('off')).toEqual({ web_search: 'disabled' })
    expect(searchFor('ask')).toEqual({ web_search: 'cached' })
    expect(searchFor('on')).toEqual({ web_search: 'live' })
  })
})

describe('Claude Code', () => {
  test("allows Kalka's tools and nothing else", () => {
    const launch = agentLaunch('claude-code', [builtIn, external], usual)
    expect(launch.mcpServers).toEqual([builtIn, external])
    expect(launch.meta).toEqual({
      claudeCode: { options: { allowedTools: [`mcp__${builtIn.name}__*`] } }
    })
  })

  test('has no tool that writes or runs anything where it only looks', () => {
    const { meta } = agentLaunch('claude-code', [builtIn], { access: 'read', web: 'off' })
    expect(meta).toMatchObject({
      claudeCode: {
        options: {
          tools: ['Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch'],
          disallowedTools: ['WebFetch', 'WebSearch'],
          strictMcpConfig: true
        }
      }
    })
  })
})

test('other agents start as before', () => {
  expect(agentLaunch('gemini-cli', [builtIn], usual)).toEqual({ env: {}, mcpServers: [builtIn] })
})
