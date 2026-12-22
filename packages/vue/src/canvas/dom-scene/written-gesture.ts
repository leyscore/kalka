import { drawingHolding, previewDrawing } from '@kalka/core/editor'
import { PreviewedLayers, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { pageStyleEdits } from '@kalka/scene-graph/css-model'

interface StyledElement {
  element: Element
  /** The `style` its page gives it. */
  written: string | null
}

/**
 * Draws a gesture on layers of a page shown from its code, such as a resize, while it lasts: the
 * code is written once it ends, so until then its changes go on the elements themselves.
 */
export class WrittenGesture {
  private readonly layers = new PreviewedLayers()
  private readonly styled = new Map<string, StyledElement>()
  /** SVGs with shapes that changed since they were drawn, by the id of their layer. */
  private readonly drawings = new Set<string>()

  previewed(graph: SceneGraph, id: string, previous: Partial<SceneNode>): void {
    if (graph.isApplyingLayout || graph.isApplyingDerivedLayout) return
    const node = graph.getNode(id)
    if (node && node.writtenElement !== null) this.layers.changed(node, previous)
  }

  /** An edit of a layer is final: its code says it from now on. */
  committed(graph: SceneGraph, id: string): void {
    if (!graph.isApplyingLayout && !graph.isApplyingDerivedLayout) this.layers.forget(id)
  }

  /**
   * Gives a layer's element what the gesture changes and its code does not say yet. `patched`
   * runs a read with the fields of gestures the graph does not have, such as a turn, in place.
   */
  draw(
    graph: SceneGraph,
    node: SceneNode,
    element: Element | undefined,
    patched: <T>(read: () => T) => T
  ): void {
    const drawing = drawingHolding(graph, node.parentId)
    if (drawing) this.drawings.add(drawing.id)
    if (!element || node.writtenElement === null || drawing) return
    const before = { ...node, ...this.layers.before(node.id) }
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    const styled = this.styled.get(node.id)
    const written = styled?.element === element ? styled.written : element.getAttribute('style')
    const edits = Object.entries(patched(() => pageStyleEdits(before, node, parent, written ?? '')))
    if (styled?.element === element) {
      if (written === null) element.removeAttribute('style')
      else element.setAttribute('style', written)
    }
    if (edits.length === 0 || !('style' in element)) {
      this.styled.delete(node.id)
      return
    }
    this.styled.set(node.id, { element, written })
    const { style } = element as HTMLElement | SVGElement
    for (const [property, value] of edits) style.setProperty(property, value)
  }

  /**
   * Has `show` draw each SVG with shapes that changed, from the code it is to have: a shape can
   * be drawn anew and its paint take a gradient, which no style of its element says.
   */
  drawShapes(
    graph: SceneGraph,
    patched: <T>(read: () => T) => T,
    isPatched: (id: string) => boolean,
    show: (root: SceneNode, markup: string) => void
  ): void {
    for (const id of this.drawings) {
      const root = graph.getNode(id)
      const coded = (node: SceneNode) => {
        const before = this.layers.before(node.id)
        // An SVG can hold thousands of shapes, few of which a gesture changes.
        return before || isPatched(node.id) ? { ...node, ...before } : node
      }
      const markup = root && previewDrawing(graph, root, coded, patched)
      if (markup) show(root, markup)
    }
    this.drawings.clear()
  }

  clear(): void {
    this.layers.clear()
    this.drawings.clear()
    this.styled.clear()
  }
}
