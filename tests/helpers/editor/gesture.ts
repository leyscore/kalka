import type { EditorStore } from '@/app/editor/active-store'

import type { EditorSession, Point } from './session'
import { editorStore } from './store'

/** Puts the pointer on a point of the page. */
export async function pointAt(editor: EditorSession, at: Point, steps = 1): Promise<void> {
  const { x, y } = await editor.spot(at.x, at.y)
  await editor.page.mouse.move(x, y, { steps })
}

/**
 * Presses at one point of the page, moves to another and stays there, button down, while `look`
 * runs. The button is let go afterwards, whatever `look` finds.
 */
export async function whileDragging<Seen>(
  editor: EditorSession,
  from: Point,
  to: Point,
  look: () => Promise<Seen>
): Promise<Seen> {
  await pointAt(editor, from)
  await editor.canvas.waitForRender()
  await editor.page.mouse.down()
  try {
    await pointAt(editor, to, 8)
    await editor.canvas.waitForRender()
    return await look()
  } finally {
    await editor.page.mouse.up()
    await editor.canvas.waitForRender()
  }
}

/** Reads something of the editor's state, such as the layer under the pointer. */
export async function stateOf<Key extends keyof EditorStore['state']>(
  editor: EditorSession,
  key: Key
): Promise<EditorStore['state'][Key]> {
  const store = await editorStore(editor.page)
  const value = await store.evaluate(({ state }, wanted) => state[wanted], key)
  await store.dispose()
  return value as EditorStore['state'][Key]
}

/** Lights a layer as the pointer over it does, with no pointer to draw. */
export async function lightUp(editor: EditorSession, id: string | null): Promise<void> {
  const store = await editorStore(editor.page)
  await store.evaluate((open, layer) => {
    if (layer !== null && !open.graph.getNode(layer)) throw new Error(`No layer ${layer}`)
    open.setHoveredNode(layer)
    open.requestRender()
  }, id)
  await store.dispose()
  await editor.canvas.waitForRender()
}
