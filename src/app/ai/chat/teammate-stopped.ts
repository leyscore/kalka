import { agentsMessages } from '@kalka/vue'

import type { EditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'

import { shownAgent } from './team'

/**
 * Says that an added agent stopped when its conversation is not the one on screen, where the
 * reason stands under its last message.
 */
export function tellTeammateStopped(store: EditorStore, name: string): void {
  if (shownAgent(store).value !== name) toast.error(agentsMessages.get().failed({ name }))
}
