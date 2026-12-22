import type { McpServer } from '@agentclientprotocol/sdk'

import type { ACPAgentID } from '@kalka/core/constants'

import type { AgentRights } from '@/app/ai/rights/tools'
import { BUILT_IN_MCP_SERVER_NAME } from '@/app/integrations/mcp/built-in'

/**
 * The name Codex lists Kalka's own server under in an in-app chat. A person's Codex may already
 * call the hosted Kalka connector `kalka`, and Codex then drops the server Kalka sends under that
 * name and routes every call through the hosted one.
 */
export const CODEX_BUILT_IN_SERVER_NAME = 'kalka_app'

/**
 * How Kalka starts an agent: the environment of its ACP program, the servers it sends over ACP,
 * and the `_meta` of its new session.
 */
export interface AgentLaunch {
  env: Record<string, string>
  mcpServers: McpServer[]
  meta?: Record<string, unknown>
}

function isBuiltIn(server: McpServer): server is Extract<McpServer, { type: 'http' }> {
  return 'type' in server && server.type === 'http' && server.name === BUILT_IN_MCP_SERVER_NAME
}

/**
 * Codex asks nothing before a search. Until the person allows the web, it searches OpenAI's own
 * index and opens no site; going online any other way is a question.
 */
const CODEX_WEB_SEARCH = { off: 'disabled', ask: 'cached', on: 'live' } as const

/**
 * Hands Kalka's own server to Codex through its config instead of ACP, so its tools run without
 * an approval each. Codex otherwise asks before every tool that changes the document, and with
 * Auto-review on, each question is a model call of two to three seconds before the edit lands:
 * about a third of the time a page took. Every change these tools make stays in Kalka's undo
 * history. Only a config entry can carry `default_tools_approval_mode`; the adapter rebuilds the
 * entries it receives over ACP from their URL and headers.
 */
function codexLaunch(servers: McpServer[], { web }: AgentRights): AgentLaunch {
  const builtIn = servers.find(isBuiltIn)
  const config = {
    web_search: CODEX_WEB_SEARCH[web],
    ...(builtIn && {
      mcp_servers: {
        [CODEX_BUILT_IN_SERVER_NAME]: {
          url: builtIn.url,
          http_headers: Object.fromEntries(builtIn.headers.map(({ name, value }) => [name, value])),
          default_tools_approval_mode: 'approve'
        }
      }
    })
  }
  return {
    env: { CODEX_CONFIG: JSON.stringify(config) },
    mcpServers: servers.filter((server) => server !== builtIn)
  }
}

/** Claude Code's own tools that go online, and the ones that only look at files. */
const CLAUDE_WEB_TOOLS = ['WebFetch', 'WebSearch']
const CLAUDE_READING_TOOLS = ['Read', 'Glob', 'Grep']

/**
 * Lets Claude Code run Kalka's own tools without a permission prompt or an auto mode review each,
 * for the same reason as Codex; other servers keep the person's own rules. Where it only looks it
 * gets no other built-in tool and none of the person's other servers, whatever their rules say.
 */
function claudeCodeLaunch(servers: McpServer[], { access, web }: AgentRights): AgentLaunch {
  const allowedTools = [
    ...(servers.some(isBuiltIn) ? [`mcp__${BUILT_IN_MCP_SERVER_NAME}__*`] : []),
    ...(web === 'on' ? CLAUDE_WEB_TOOLS : [])
  ]
  const options = {
    allowedTools,
    ...(web === 'off' && { disallowedTools: CLAUDE_WEB_TOOLS }),
    ...(access === 'read' && {
      tools: [...CLAUDE_READING_TOOLS, ...CLAUDE_WEB_TOOLS],
      strictMcpConfig: true
    })
  }
  return { env: {}, mcpServers: servers, meta: { claudeCode: { options } } }
}

/** How Kalka starts the agent `id` with `servers`, for what the person allows it. */
export function agentLaunch(
  id: ACPAgentID,
  servers: McpServer[],
  rights: AgentRights
): AgentLaunch {
  if (id === 'codex') return codexLaunch(servers, rights)
  if (id === 'claude-code') return claudeCodeLaunch(servers, rights)
  return { env: {}, mcpServers: servers }
}
