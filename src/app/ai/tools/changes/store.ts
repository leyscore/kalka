import { shallowReactive, shallowRef } from 'vue'

import type { ToolChange } from './types'

/** What the calls of this session's conversations changed, by call. */
const recorded = shallowReactive(new Map<string, ToolChange>())
/** Counts what comes in, a change or its pictures, for the history to know when to save. */
export const toolChangesVersion = shallowRef(0)

export const readToolChange = (toolCallId: string): ToolChange | null =>
  recorded.get(toolCallId) ?? null

export function setToolChange(change: ToolChange): void {
  toolChangesVersion.value++
  recorded.set(change.toolCallId, change)
}

export function clearToolChanges(): void {
  recorded.clear()
}
