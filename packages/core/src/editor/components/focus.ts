import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

type SwitchPage = (pageId: string) => Promise<void>

export function createComponentFocusActions(ctx: EditorContext) {
  /** Selects a component or a set and centers the view on it, on its own page. */
  async function focusComponent(componentId: string, switchPage: SwitchPage) {
    const component = ctx.graph.getNode(componentId)
    if (component?.type !== 'COMPONENT' && component?.type !== 'COMPONENT_SET') return
    const page = ctx.graph.closest(componentId, ({ type }) => type === 'CANVAS')
    if (page && page.id !== ctx.state.currentPageId) await switchPage(page.id)

    ctx.setSelectedIds(new Set([componentId]))
    const { x, y } = ctx.graph.getAbsolutePosition(componentId)
    const view = ctx.getViewportSize()
    const { zoom } = ctx.state
    ctx.state.panX = view.width / 2 - (x + component.width / 2) * zoom
    ctx.state.panY = view.height / 2 - (y + component.height / 2) * zoom
    ctx.requestRender()
  }

  /** Shows the component an instance follows. */
  async function goToMainComponent(instance: SceneNode | undefined, switchPage: SwitchPage) {
    const main = instance?.componentId ? ctx.graph.getMainComponent(instance.id) : undefined
    if (main) await focusComponent(main.id, switchPage)
  }

  return { focusComponent, goToMainComponent }
}
