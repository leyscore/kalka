import { ref, shallowRef } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'

import type { ScreenState, VersionCount } from './themes'

/**
 * How many versions the next message to the main chat asks for, chosen in the composer. It goes
 * back to one once a message has asked for several, so the next change is a plain edit again.
 */
export const versionCount = ref<VersionCount>(1)

/** Work for the chat that starts outside the composer: from the canvas menu or the versions bar. */
export type VersionJob =
  | {
      kind: 'states'
      store: EditorStore
      screenId: string
      /** The states to write, all of them when left out. */
      states?: readonly ScreenState[]
    }
  | { kind: 'mix'; store: EditorStore; setId: string; frameIds: string[]; wish: string }

const queued = shallowRef<VersionJob | null>(null)

/** Hands work to the document's chat, opening it: it starts once the chat is there. */
export function queueVersionJob(job: VersionJob): void {
  useLeftPanel().show('ai')
  queued.value = job
}

/** The waiting job, as it changes, for the chat panel to watch. */
export function queuedVersionJob() {
  return queued
}

/** The job waiting for this document, once: taking it clears it. */
export function takeVersionJob(store: EditorStore): VersionJob | null {
  const job = queued.value
  if (job?.store !== store) return null
  queued.value = null
  return job
}
