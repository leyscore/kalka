export type ACPAgentID = 'claude-code' | 'codex' | 'gemini-cli'

/** A coding agent on the user's machine that Kalka talks to over the Agent Client Protocol. */
export interface ACPAgentDef {
  id: ACPAgentID
  name: string
  /** The program that speaks the protocol, and how to start it. */
  command: string
  args: string[]
  /** How to install that program. */
  installCommand?: string
  /** The npm package it comes from, when it is an adapter for the agent. */
  adapterPackage?: string
  /** The agent's own CLI, when the program is an adapter for it. */
  cliCommand?: string
  /** The vendor's installation guide for the agent itself. */
  setupURL?: string
  /**
   * How to sign in to the agent in a terminal, for agents whose ACP `authenticate` cannot do it:
   * the command to run and, when sign-in is a command inside it, the one to type there.
   */
  terminalSignIn?: { command: string; prompt?: string }
}

/** An agent that speaks the protocol through an adapter package, `<cli>-acp` or so. */
function adapted(
  cliCommand: string,
  command: string,
  agent: Pick<ACPAgentDef, 'id' | 'name' | 'setupURL' | 'terminalSignIn'>
): ACPAgentDef {
  const adapterPackage = `@agentclientprotocol/${command}`
  const installCommand = `npm i -g ${adapterPackage}`
  return { ...agent, cliCommand, command, args: [], adapterPackage, installCommand }
}

export const ACP_AGENTS: ACPAgentDef[] = [
  adapted('claude', 'claude-agent-acp', {
    id: 'claude-code',
    name: 'Claude Code',
    setupURL: 'https://code.claude.com/docs/en/setup',
    terminalSignIn: { command: 'claude', prompt: '/login' }
  }),
  adapted('codex', 'codex-acp', {
    id: 'codex',
    name: 'Codex',
    setupURL: 'https://developers.openai.com/codex/cli',
    terminalSignIn: { command: 'codex login' }
  }),
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    setupURL: 'https://geminicli.com/docs/get-started/installation/',
    terminalSignIn: { command: 'gemini', prompt: '/auth' },
    command: 'gemini',
    args: ['--acp'],
    installCommand: 'npm i -g @google/gemini-cli'
  }
]
