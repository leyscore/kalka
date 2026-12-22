import type { NodeType, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { designJSXProp } from '../schema'
import { childElements, type TreeChild, type TreeNode } from '../tree'
import { containerSlot, gatherLooseParts } from './containers'
import { ControlBuilder, drawingProps } from './control'
import { namesComponent, rekaPartName, rekaRole, type RekaRole } from './index'

/** How the renderer draws what a control is made of. */
export interface ControlRenderer {
  graph: SceneGraph
  /** Draws an element and what is inside it. */
  render(tree: TreeNode, parentId: string, control?: ControlBuilder): Promise<SceneNode>
  /** Draws one layer from an element's props, without what is inside it. */
  create(type: NodeType, tree: TreeNode, parentId: string): SceneNode
  /** Draws an instance of the component an element names. */
  instance(tree: TreeNode, parentId: string): SceneNode
  /** Works out a component set's variant properties from the names of its variants. */
  inferVariants(setId: string): void
}

/** Where an element is being drawn: in which layer, and in which control if any. */
interface Place {
  parentId: string
  control?: ControlBuilder
}

/** Properties that size a frame or lay it out; one that has any is left as written. */
const OWN_LAYOUT = ['flex', 'display', 'w', 'h']

/**
 * A part's props with what JSX may leave out: its Reka name, and a column to stack its layers in,
 * which would otherwise pile up in a fixed box.
 */
function completed(tree: TreeNode, name: string): TreeNode {
  const props: TreeNode['props'] = { ...tree.props, name: tree.props.name ?? name }
  const free = OWN_LAYOUT.every((prop) => designJSXProp(props, prop) === undefined)
  if (free && tree.children.some((child) => typeof child !== 'string')) props.flex = 'col'
  return { ...tree, props }
}

async function renderInside(
  renderer: ControlRenderer,
  children: readonly TreeChild[],
  { parentId, control }: Place
): Promise<void> {
  for (const child of children) {
    if (typeof child !== 'string') await renderer.render(child, parentId, control)
  }
}

async function renderRoot(
  renderer: ControlRenderer,
  tree: TreeNode,
  kind: Extract<RekaRole, { behavesAs: unknown }>['behavesAs'],
  parentId: string
): Promise<SceneNode> {
  const isSet = childElements(tree).some((child) => child.type === 'component')
  const drawing = { ...tree, props: drawingProps(tree.props) }
  const root = renderer.create(isSet ? 'COMPONENT_SET' : 'COMPONENT', drawing, parentId)
  const control = new ControlBuilder(renderer.graph, kind, root.id)
  const children = gatherLooseParts(tree.children, kind)
  await renderInside(renderer, children, { parentId: root.id, control })
  if (isSet) renderer.inferVariants(root.id)
  control.finish(tree.props)
  return root
}

/** A frame for anything but a root or a text, with its children drawn. */
async function renderFrame(
  renderer: ControlRenderer,
  tree: TreeNode,
  { parentId, control }: Place
): Promise<SceneNode> {
  const frame = renderer.create('FRAME', completed(tree, rekaPartName(tree.type)), parentId)
  await renderInside(renderer, tree.children, { parentId: frame.id, control })
  return frame
}

function controlAround(tree: TreeNode, { control }: Place): ControlBuilder {
  if (!control) throw new Error(`<${tree.type}> must be inside its Root`)
  return control
}

function renderInput(
  renderer: ControlRenderer,
  tree: TreeNode,
  value: string,
  place: Place
): SceneNode {
  const control = controlAround(tree, place)
  const props = { ...tree.props, name: tree.props.name ?? 'Text' }
  const text = renderer.create('TEXT', { ...tree, props }, place.parentId)
  control.showValue(value, text, typeof props.name === 'string' ? props.name : 'Text')
  return text
}

/**
 * Draws a Reka UI element: its root as a component with a behaviour, or as a component set when
 * it holds variants, and its parts as the slots and text the behaviour works through. Undefined
 * for an element that is not Reka's.
 */
export async function renderRekaElement(
  renderer: ControlRenderer,
  tree: TreeNode,
  place: Place
): Promise<SceneNode | undefined> {
  const added = containerSlot(tree.type)
  const role: RekaRole | undefined = added ? { slot: added } : rekaRole(tree.type)
  if (!role) return undefined
  if ('behavesAs' in role) {
    if (namesComponent(tree.props)) return renderer.instance(tree, place.parentId)
    return renderRoot(renderer, tree, role.behavesAs, place.parentId)
  }
  if ('shows' in role) return renderInput(renderer, tree, role.shows, place)
  if ('slot' in role) {
    const control = controlAround(tree, place)
    const frame = await renderFrame(renderer, tree, place)
    control.drawPart(role.slot, frame)
    return frame
  }
  const frame = await renderFrame(renderer, tree, place)
  const isPanel = 'inside' in role && role.inside === 'panels'
  if (isPanel && tree.props.visible === undefined) {
    // The design shows the first tab's panel; preview shows the others when they are chosen.
    const [first] = renderer.graph.getChildren(place.parentId)
    if (first.id !== frame.id) renderer.graph.updateNode(frame.id, { visible: false })
  }
  return frame
}
