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
const withExtras = { ownSkills: true }
const bare = { ownSkills: false }

describe('Codex', () => {
  test("gets Kalka's server through its config, with its tools approved", () => {
    const launch = agentLaunch('codex', [builtIn, external], usual, withExtras)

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

  test("starts without the person's other connections to Kalka", () => {
    const kalka = { url: 'https://app.kalka.design/mcp', enabled: false } as const
    const { env } = agentLaunch('codex', [builtIn], usual, { ...withExtras, otherKalka: { kalka } })
    const { mcp_servers: servers } = JSON.parse(env.CODEX_CONFIG)
    expect(servers.kalka).toEqual(kalka)
    expect(servers[CODEX_BUILT_IN_SERVER_NAME].enabled).toBeUndefined()
  })

  test('searches live only once the person allows the web', () => {
    const searchFor = (web: 'off' | 'ask' | 'on') => {
      const { env, mcpServers } = agentLaunch(
        'codex',
        [external],
        { access: 'ask', web },
        withExtras
      )
      expect(mcpServers).toEqual([external])
      return JSON.parse(env.CODEX_CONFIG)
    }
    expect(searchFor('off')).toEqual({ web_search: 'disabled' })
    expect(searchFor('ask')).toEqual({ web_search: 'cached' })
    expect(searchFor('on')).toEqual({ web_search: 'live' })
  })
})

describe("the person's own skills and helper agents", () => {
  test('stay out of Claude Code, which keeps files, Git and the terminal', () => {
    const { meta } = agentLaunch('claude-code', [builtIn], usual, bare)
    const { options } = v.parse(
      v.object({
        claudeCode: v.object({
          options: v.object({ disallowedTools: v.array(v.string()), skills: v.array(v.string()) })
        })
      }),
      meta
    ).claudeCode
    expect(options.skills).toEqual([])
    expect(options.disallowedTools).toEqual(expect.arrayContaining(['Agent', 'Skill', 'Workflow']))
    // Without ToolSearch, Claude Code sends all of Kalka's tools at every call.
    for (const kept of ['Read', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch']) {
      expect(options.disallowedTools).not.toContain(kept)
    }
  })

  test('stay out together with the web where that is off', () => {
    const { meta } = agentLaunch('claude-code', [], { access: 'ask', web: 'off' }, bare)
    expect(meta).toMatchObject({
      claudeCode: {
        options: { disallowedTools: expect.arrayContaining(['WebFetch', 'WebSearch', 'Agent']) }
      }
    })
  })

  test('stay out of Codex', () => {
    const { env } = agentLaunch('codex', [external], usual, bare)
    expect(JSON.parse(env.CODEX_CONFIG)).toEqual({
      web_search: 'cached',
      skills: { include_instructions: false },
      features: { multi_agent: false, multi_agent_v2: false }
    })
  })
})

describe('Claude Code', () => {
  test("allows Kalka's tools and nothing else", () => {
    const launch = agentLaunch('claude-code', [builtIn, external], usual, withExtras)
    expect(launch.mcpServers).toEqual([builtIn, external])
    expect(launch.meta).toEqual({
      claudeCode: { options: { allowedTools: [`mcp__${builtIn.name}__*`] } }
    })
  })

  test('has no tool that writes or runs anything where it only looks', () => {
    const { meta } = agentLaunch(
      'claude-code',
      [builtIn],
      { access: 'read', web: 'off' },
      withExtras
    )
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
  expect(agentLaunch('gemini-cli', [builtIn], usual, withExtras)).toEqual({
    env: {},
    mcpServers: [builtIn]
  })
})
