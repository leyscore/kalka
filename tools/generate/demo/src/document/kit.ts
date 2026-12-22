import { renderTree } from '@kalka/core/design-jsx'
import { Frame, Text, type BaseProps, type TreeNode } from '@kalka/design-jsx'
import type { ComponentPropertyDefinition, SceneGraph } from '@kalka/scene-graph'

export const INK = '#172554'
export const MUTED = '#536487'
export const ACCENT = '#4F46E5'
export const TINT = '#EEF2FF'
export const SURFACE = '#FFFFFF'

/** Draws a tree at the end of a layer or of a page, and returns the layer it starts with. */
export async function draw(graph: SceneGraph, parentId: string, tree: TreeNode) {
  const { id } = await renderTree(graph, tree, { parentId })
  const layer = graph.getNode(id)
  if (!layer) throw new Error(`${tree.type} was not drawn`)
  return layer
}

/** A layer that lays out its children, and is as high as they are. */
const layout =
  (flex: 'col' | 'row') =>
  (name: string, props: BaseProps, children: TreeNode[] = []): TreeNode =>
    Frame({ name, flex, w: 'fill', h: 'hug', ...props, children })

export const column = layout('col')
export const row = layout('row')

export const text = (children: string, size: number, props: BaseProps = {}): TreeNode =>
  Text({ font: 'Inter', size, color: INK, ...props, children })

/** The titles of the pages of the demo, and of what they show. */
export const title = (children: string) => text(children, 20, { weight: 600 })
export const subtitle = (children: string) => text(children, 14, { weight: 600 })
/** Small text that says what a layer is. */
export const label = (children: string, props: BaseProps = {}) =>
  text(children, 12, { color: MUTED, ...props })
/** Small text on as many lines as it needs. */
export const note = (children: string, props: BaseProps = {}) =>
  label(children, { w: 'fill', lineHeight: 18, ...props })

/** The white card that holds a page. */
export const board = (name: string, children: TreeNode[]) =>
  column(name, { w: 1056, p: 32, gap: 32, bg: SURFACE }, children)

/** Artwork on a tinted panel, with its title and what to look at under it. */
export const specimen = (name: string, caption: string, panel: BaseProps, artwork: TreeNode[]) =>
  column(name, { gap: 8 }, [
    row(`${name} / artwork`, { justify: 'center', rounded: 12, bg: TINT, ...panel }, artwork),
    subtitle(name),
    note(caption)
  ])

/** A property that instances can change, and the text or visibility that follows it. */
export function property(
  id: string,
  name: string,
  type: 'BOOLEAN' | 'TEXT',
  defaultValue: string
): {
  definition: ComponentPropertyDefinition
  ref: NonNullable<BaseProps['propertyRefs']>[number]
} {
  return {
    definition: { id, name, type, defaultValue },
    ref: { propertyId: id, field: type === 'TEXT' ? 'TEXT' : 'VISIBLE' }
  }
}
export type Property = ReturnType<typeof property>
