import { createApp, effectScope, shallowReactive } from 'vue'

import { createDefaultEditorState, createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

import { EDITOR_KEY } from '#vue/editor/context'

/**
 * An editor on an empty page whose state Vue follows, as in the app. `inside` runs a composable
 * as a component under the editor would; `close` ends what it started, and the editor.
 */
export function liveEditor() {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const editor = createEditor({
    graph,
    state: shallowReactive(createDefaultEditorState(page.id))
  })
  const app = createApp({ render: () => null }).provide(EDITOR_KEY, editor)
  const scope = effectScope()

  function inside<Made>(use: () => Made): Made {
    const made = scope.run(() => app.runWithContext(use))
    if (made === undefined) throw new Error('The composable ran after its editor was closed')
    return made
  }
  function close(): void {
    scope.stop()
    editor.dispose()
  }
  return { editor, graph, page, inside, close }
}
