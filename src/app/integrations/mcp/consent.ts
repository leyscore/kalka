import type { ToolAnnotations } from '@modelcontextprotocol/client'

import { requestPermissionFromUser, withdrawPermissionRequests } from '@/app/ai/acp/permission'
import type { AgentAccess } from '@/app/settings/preferences/choices'

/** A tool of an outside server, as the chat's agent wants to call it. */
export interface OutsideCall {
  server: string
  tool: string
  annotations?: ToolAnnotations
  args: Record<string, unknown>
}

/** Tools the person allowed for as long as Kalka stays open. */
const allowed = new Set<string>()

/**
 * Whether a call waits for the person. A server says of each tool whether it only reads and
 * whether it can destroy; one that says nothing may do both, as the MCP specification has it.
 */
export function needsConsent(annotations: ToolAnnotations | undefined, access: AgentAccess) {
  if (access === 'full' || annotations?.readOnlyHint) return false
  return access !== 'auto' || annotations?.destructiveHint !== false
}

/** Resolves to whether the call may run, once the person answered if it needs them to. */
export async function mayCall(
  { server, tool, annotations, args }: OutsideCall,
  access: AgentAccess,
  stopped?: AbortSignal
): Promise<boolean> {
  const key = JSON.stringify([server, tool])
  if (!needsConsent(annotations, access) || allowed.has(key)) return true
  if (stopped?.aborted) return false
  const sessionId = `outside:${crypto.randomUUID()}`
  const withdraw = () => withdrawPermissionRequests(sessionId)
  stopped?.addEventListener('abort', withdraw, { once: true })
  const { outcome } = await requestPermissionFromUser({
    sessionId,
    toolCall: {
      toolCallId: sessionId,
      title: `${tool} (${server})`,
      kind: 'other',
      rawInput: args
    },
    options: [
      { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'always', name: 'Allow until Kalka closes', kind: 'allow_always' },
      { optionId: 'no', name: 'Refuse', kind: 'reject_once' }
    ]
  })
  stopped?.removeEventListener('abort', withdraw)
  if (outcome.outcome !== 'selected' || outcome.optionId === 'no') return false
  if (outcome.optionId === 'always') allowed.add(key)
  return true
}
