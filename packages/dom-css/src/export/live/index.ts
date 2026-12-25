import type { ControlModel } from '#dom-css/behaviours/controls'
import { cssName } from '#dom-css/behaviours/states/names'
import { allElements } from '#dom-css/behaviours/states/tree'
import { claimName } from '#dom-css/names'
import type { DesignElement, DesignNode } from '#dom-css/types'
import { kebabCase } from 'es-toolkit/string'

import { findLayerByPath } from '@kalka/scene-graph'

import { controlsAround, type ArtboardDrawings } from './drawings'
import { ControlMerger } from './merge'
import { controlTree } from './trees'
import { wireControl } from './wire'

export {
  canBe,
  controlsAround,
  isDisabled,
  onValue,
  TOUCHES,
  type ArtboardDrawings,
  type DrawnState,
  type StateDrawing,
  type Touch
} from './drawings'
export { overlayElement, withOpeners, type OverlayOpener, type OverlayPlace } from './overlays'
export { controlsScript } from './script'

/** What pages with controls have in their stylesheet beside the look of each. */
export const CONTROLS_CSS = [
  // A layer's own `display` would otherwise show it.
  '[hidden]{display:none!important}',
  // The input that takes the focus of a slider is not seen, so the slider shows it.
  ':where([data-control="slider"]:has(>input:focus-visible)){outline:2px solid;outline-offset:2px}',
  '[data-control] ::placeholder{color:inherit;opacity:1}',
  '[data-control] ::-webkit-inner-spin-button{appearance:none;margin:0}'
].join('')

/** The classes that the rules of controls go by, the same for controls of one component. */
export class ControlClasses {
  readonly #names = new Map<string, string>()

  /** `taken` has the class names that mean something in the document already. */
  constructor(private readonly taken: Set<string>) {}

  /** Another class for a control inside one of its own component, which its rules must not reach. */
  root(component: string, control: ControlModel, level: number): string {
    const key = `${component}\0${level}`
    const known = this.#names.get(key)
    if (known) return known
    const name = claimName(cssName(component, kebabCase(control.kind)), this.taken, {
      separator: '-'
    })
    this.#names.set(key, name)
    return name
  }
}

export interface LiveOptions {
  classes: ControlClasses
  /** What the component of a control is called. */
  componentOf: (control: ControlModel) => string
  /** Layers that are links already, by id. */
  isLink: (layerId: string) => boolean
}

/**
 * A screen whose controls work: each is drawn as at rest, is what it is in HTML, and has rules for
 * how it looks in its other states. `artboards` are the sizes it is drawn in, widest first.
 */
export function liveScreen(
  screen: DesignElement,
  artboards: readonly ArtboardDrawings[],
  { classes, componentOf, isLink }: LiveOptions
): DesignElement {
  const [widest] = artboards
  const around = controlsAround(widest.controls)
  const linked = new Set<string>()

  const written = (control: ControlModel): DesignElement | null => {
    const outer = around.get(control) ?? []
    const trees = artboards.flatMap((artboard, at) => {
      const own = artboard.controls.get(control.path)
      const tree = own && controlTree(artboard, own, outer.length)
      if (!tree) return []
      for (const [key, { sourceSceneNodeId: id }] of tree.sources)
        if (id && isLink(id)) linked.add(key.split('\0', 1)[0])
      const isTaken = (path: string) => linked.has(path) || artboard.controls.has(path)
      wireControl(tree.root, { control: own, roles: artboard.roles, isTaken })
      return [{ ...tree, maxWidth: at === 0 ? undefined : artboards[at - 1].width - 1 }]
    })
    if (trees.length === 0 || trees[0].maxWidth !== undefined) return null
    const component = componentOf(control)
    const level = outer.filter((other) => componentOf(other) === component).length
    const name = classes.root(component, control, level)
    const anchors = new Map([[control.path, name]])
    for (const { key, attrs } of allElements(trees[0].root))
      if (attrs.role === 'tab') anchors.set(key, `${name}__trigger`)
    return new ControlMerger(trees, anchors, (path) => {
      const inner = widest.controls.get(path)
      return inner ? written(inner) : null
    }).element()
  }

  const outermost = new Map(
    [...widest.controls.values()]
      .filter((control) => control.path !== '' && around.get(control)?.length === 0)
      .map((control) => [control.path, control])
  )
  const [rest] = widest.states
  const controlsById = new Map<string, ControlModel>()
  for (const control of outermost.values()) {
    const id = findLayerByPath(rest.graph, widest.rootId, control.path)?.id
    if (id) controlsById.set(id, control)
  }
  const visit = (node: DesignNode): DesignNode => {
    if (node.type === 'text') return node
    const control = controlsById.get(node.sourceSceneNodeId ?? '')
    const live = control && written(control)
    return live ?? { ...node, children: node.children.map(visit) }
  }
  return { ...screen, children: screen.children.map(visit) }
}
