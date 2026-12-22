import type { Color } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import type { EditorSession } from './session'
import { editorStore } from './store'

type Presence = NonNullable<EditorStore['state']['presenceCursors']>[number]

export const CORAL: Color = { r: 0.92, g: 0.34, b: 0.29, a: 1 }
export const SKY: Color = { r: 0.2, g: 0.55, b: 0.95, a: 1 }

/** Shows the pointers of others on the page, as those in the same room would have theirs. */
export async function showOthers(editor: EditorSession, others: Presence[]): Promise<void> {
  const store = await editorStore(editor.page)
  await store.evaluate((open, cursors) => {
    open.state.presenceCursors = cursors
    open.requestRender()
  }, others)
  await store.dispose()
  await editor.canvas.waitForRender()
}
