import type { EditorContext } from '#core/editor/types'

/** The frame or group a double-click entered: clicks then select among its layers. */
export function createSelectionContainerActions(ctx: EditorContext) {
  function enterContainer(id: string) {
    ctx.state.enteredContainerId = id
  }

  /** Leaves the entered container if it was deleted. */
  function validateEnteredContainer() {
    const id = ctx.state.enteredContainerId
    if (id && !ctx.graph.getNode(id)) ctx.state.enteredContainerId = null
  }

  /** Steps out to the container around the entered one, which becomes the selection. */
  function exitContainer() {
    const id = ctx.state.enteredContainerId
    if (!id) return
    const around = ctx.graph.getNode(id)?.parentId
    ctx.state.enteredContainerId = around && around !== ctx.state.currentPageId ? around : null
    ctx.setSelectedIds(new Set([id]))
  }

  return { validateEnteredContainer, enterContainer, exitContainer }
}
