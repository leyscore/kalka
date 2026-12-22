import { ACP_AGENTS, type ACPAgentID } from '@kalka/core/constants'

import { MCP_INSTALL_TARGET } from '@/app/automation/mcp/failure'

/** Installs Kalka's MCP server at the version that matches the app. */
export const MCP_INSTALL_COMMAND = `npm i -g ${MCP_INSTALL_TARGET}`

const MCP_COMMAND = 'kalka-mcp-http'

/** The public guide for connecting a coding agent, one section per agent. */
const GUIDE_URL =
  'https://github.com/leyscore/kalka/blob/main/packages/docs/programmable/coding-agents.md'

const SIGN_IN: Record<ACPAgentID, string> = {
  'claude-code':
    'Make sure I am signed in to Claude Code: run `claude` and use `/login` if it asks me to sign in.',
  codex: 'Make sure I am signed in to Codex: run `codex login` if I am not.',
  'gemini-cli': 'Make sure I am signed in to Gemini CLI: run `gemini` and choose a sign-in method.'
}

export function codingAgentGuideURL(agentID: ACPAgentID): string {
  return `${GUIDE_URL}#${agentID}`
}

/**
 * Markdown to paste into a coding agent the person already uses, asking it to install what
 * Kalka needs to start it. Written for the agent, so it stays in English.
 */
export function codingAgentSetupPrompt(
  agentID: ACPAgentID,
  { bundledMCP = false }: { bundledMCP?: boolean } = {}
): string {
  const agent = ACP_AGENTS.find(({ id }) => id === agentID)
  if (!agent) return ''
  const { name, command, installCommand = `Install ${name}` } = agent

  // The desktop app runs its own MCP server, so only the agent needs installing.
  const needs = bundledMCP
    ? `the MCP server built into the Kalka app, so only ${name} needs to be installed`
    : `Kalka's local MCP server, so both need to be installed`
  const steps = [`If \`${command}\` is not on my PATH, install it: \`${installCommand}\``]
  if (!bundledMCP) {
    steps.push(
      `If \`${MCP_COMMAND}\` is not on my PATH, install Kalka's MCP server: \`${MCP_INSTALL_COMMAND}\``
    )
  }
  const check = bundledMCP
    ? `the command is found, for example with \`which ${command}\``
    : `both commands are found, for example with \`which ${command}\` and \`which ${MCP_COMMAND}\``
  steps.push(
    `Confirm ${check} (\`where\` on Windows). If a global npm folder is missing from my PATH, tell me how to add it.`,
    SIGN_IN[agentID]
  )

  return [
    `Help me connect ${name} to Kalka, an open-source design editor. Kalka starts ${name} through the Agent Client Protocol and gives it canvas tools through ${needs} on this computer.`,
    'Please do this for me:',
    steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    'Then tell me what you installed and anything I still need to do myself. I will press "Check again" in Kalka\'s AI setup afterwards.',
    `Setup guide: ${codingAgentGuideURL(agentID)}`
  ].join('\n\n')
}
