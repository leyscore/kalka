/** An agent's process ended by itself, in the middle of its work or before it could start. */
export class AgentExitedError extends Error {
  override readonly name = 'AgentExitedError'

  constructor() {
    super('Agent process exited unexpectedly.')
  }
}
