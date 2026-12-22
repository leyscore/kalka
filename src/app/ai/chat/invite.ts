import type { EditorStore } from '@/app/editor/active-store'
import { pickCallsign } from '@/app/presence/callsigns'

import { queueChatPrompt } from './queued-prompt'

/**
 * An agent joins with its first task: a name none of `present` has waits in the field, for the
 * person to write what it should do.
 */
export function inviteAgent(store: EditorStore, present: readonly string[]): void {
  queueChatPrompt(store, `@${pickCallsign(new Set(present))} `, { draft: true })
}
