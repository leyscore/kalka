import { outputFailure } from '@/app/ai/chat/tool-calls/output'

export type ToolDisplayState = 'pending' | 'done' | 'error'

/**
 * How a tool call reads in the chat. A call can come back whole and still have failed: its output
 * then says so, whichever way the agent's tools report it.
 */
export function toolCallState(call: { state: string; output?: unknown }): ToolDisplayState {
  switch (call.state) {
    case 'output-available':
      return outputFailure(call.output) ? 'error' : 'done'
    case 'output-error':
    case 'output-denied':
      return 'error'
    default:
      return 'pending'
  }
}
