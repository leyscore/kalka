import { useRafFn } from '@vueuse/core'

import type { Editor } from '@kalka/core/editor'

/** Has layers flash on the canvas, which is drawn again on each frame until they are done. */
export function createLayerFlash(editor: Editor) {
  const draw = () => {
    editor.state.renderVersion++
  }
  const { resume, pause } = useRafFn(
    () => {
      if (editor.renderer?.hasActiveFlashes) draw()
      else pause()
    },
    { immediate: false }
  )
  return function flashNodes(ids: readonly string[]): void {
    const { renderer } = editor
    if (!renderer) return
    for (const id of ids) renderer.flashNode(id)
    if (renderer.hasActiveFlashes) draw()
    resume()
  }
}
