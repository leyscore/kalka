import { reactive } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

/** The timeline of a document while it is open: which frame, and where its playhead is. */
export interface TimelineSession {
  open: boolean
  /** The frame whose layers it shows; it stays when nothing is selected. */
  frameId: string | null
  /** Milliseconds from the start of the frame. */
  time: number
  playing: boolean
}

const sessions = new WeakMap<EditorStore, TimelineSession>()

export function timelineOf(store: EditorStore): TimelineSession {
  let session = sessions.get(store)
  if (!session) {
    session = reactive({ open: false, frameId: null, time: 0, playing: false })
    sessions.set(store, session)
  }
  return session
}

export function openTimeline(store: EditorStore): void {
  Object.assign(timelineOf(store), { open: true, time: 0, playing: false })
}
