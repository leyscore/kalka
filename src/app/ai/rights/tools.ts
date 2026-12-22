import { toolChangesDocument, type ToolDef } from '@kalka/core/tools'

import type { AgentAccess, WebAccess } from '@/app/settings/preferences/choices'

/** What an agent may do, as the person set it under the chat's field. */
export interface AgentRights {
  access: AgentAccess
  web: WebAccess
}

type JudgedTool = Pick<ToolDef, 'execution' | 'capabilities'>

/**
 * Why the person's choices keep a design tool from an agent, said to the agent so it can tell
 * them; null when it may run. Icons, fonts and photos from the services Kalka connects to need
 * no question: only a blocked Internet stops them.
 */
export function toolRefusal(tool: JudgedTool, { access, web }: AgentRights): string | null {
  if (access === 'read' && toolChangesDocument(tool)) {
    return 'The person lets you look and change nothing in this chat. Say what you would change, and that they can allow it under the chat field.'
  }
  if (web === 'off' && tool.capabilities.includes('network:access')) {
    return 'The person turned Internet access off for this chat. Work without it, or say what you need from the web.'
  }
  return null
}
