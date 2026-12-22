import type { Page } from '@playwright/test'

import type * as ClickDepth from '#tests/helpers/canvas/click-depth'

import { editorStore } from '../editor/store'

type Scenes = typeof ClickDepth

/**
 * Builds the click-depth scenes and tells what the pointer did to them. `page` is asked for each
 * time, so a spec can have its driver before it has its page.
 */
export function clickDepthDriver(page: () => Page) {
  const store = () => editorStore(page())

  async function build<Name extends keyof Scenes>(scene: Name) {
    const ids = await (
      await store()
    ).evaluate(async ({ graph, state, clearSelection, requestRender }, name) => {
      const module = '/tests/helpers/canvas/click-depth.ts'
      const scenes: Scenes = await import(module)
      const built = scenes[name](graph, state.currentPageId)
      clearSelection()
      requestRender()
      return built
    }, scene)
    return ids as ReturnType<Scenes[Name]>
  }

  return {
    cards: () => build('createClickDepthCards'),
    nestedBoard: () => build('createNestedBoard'),

    /** Where on the canvas a point of a layer is, from the layer's top left corner. */
    at: async (id: string, right: number, down: number) =>
      (await store()).evaluate(
        ({ graph, state: { zoom, panX, panY } }, [layer, dx, dy]) => {
          const { x, y } = graph.getAbsolutePosition(layer)
          return { x: panX + zoom * (x + dx), y: panY + zoom * (y + dy) }
        },
        [id, right, down] as const
      ),

    state: async () =>
      (await store()).evaluate(({ state }) => ({
        selected: [...state.selectedIds],
        hovered: state.hoveredNodeId
      })),

    children: async (id: string) =>
      (await store()).evaluate(({ graph }, layer) => graph.getNode(layer)?.childIds ?? [], id),

    /** Where a layer is in its parent, or null when it is gone. */
    position: async (id: string) =>
      (await store()).evaluate(({ graph }, layer) => {
        const found = graph.getNode(layer)
        return found ? { x: found.x, y: found.y } : null
      }, id)
  }
}
