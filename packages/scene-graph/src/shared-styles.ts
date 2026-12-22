import { omit, pick, pickBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { BLACK } from './constants'
import { copyEffects, copyFill, copyFills, copyLayoutGrids, copyStroke } from './copy'
import { SHARED_TEXT_STYLE_FIELDS } from './fields/text'
import type { SceneGraph, SceneNode, SharedStyle, SharedStyleKind, SharedStyleType } from './index'
import type { Fill, NodeType, Stroke } from './types'

type StyleLinkField =
  | 'fillStyleId'
  | 'strokeStyleId'
  | 'textStyleId'
  | 'effectStyleId'
  | 'gridStyleId'

/** For each way to use a style on a layer: the type of the style, and the fields it involves. */
interface StyleUse {
  type: SharedStyleType
  /** The field that names the style. */
  link: StyleLinkField
  /** The fields that the style sets, which end its use when they are edited. */
  sets: readonly (keyof SceneNode)[]
}

const STYLE_USES: Record<SharedStyleKind, StyleUse> = {
  fill: { type: 'FILL', link: 'fillStyleId', sets: ['fills'] },
  stroke: { type: 'FILL', link: 'strokeStyleId', sets: ['strokes'] },
  text: { type: 'TEXT', link: 'textStyleId', sets: SHARED_TEXT_STYLE_FIELDS },
  effect: { type: 'EFFECT', link: 'effectStyleId', sets: ['effects'] },
  grid: { type: 'GRID', link: 'gridStyleId', sets: ['layoutGrids'] }
}
const STYLE_KINDS = Object.keys(STYLE_USES) as SharedStyleKind[]

/** The fields that link a layer to its shared styles. */
export const STYLE_LINK_FIELDS = STYLE_KINDS.map((kind) => STYLE_USES[kind].link)

export function sharedStyleRefKey(kind: SharedStyleKind): StyleLinkField {
  return STYLE_USES[kind].link
}

export function sharedStyleTypeForKind(kind: SharedStyleKind): SharedStyleType {
  return STYLE_USES[kind].type
}

/** The name Figma gives the page it keeps styles and deleted components on, and never shows. */
export const INTERNAL_PAGE_NAME = 'Internal Only Canvas'

/**
 * The page style definitions go on: the document's internal page, made when there is none yet. On
 * a page of the person's they would go with it: selecting everything there and deleting it, or
 * deleting the page, would take the styles from every other page.
 */
export function stylesPageId(graph: SceneGraph): string {
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  if (internal) return internal.id
  const fields = { name: INTERNAL_PAGE_NAME, internalOnly: true, width: 0, height: 0 }
  return graph.createNode('CANVAS', graph.rootId, fields).id
}

/** Moves style definitions that sit on a page of the person's to the internal page. */
export function moveStylesToInternalPage(graph: SceneGraph): void {
  for (const { id, parentId } of graph.nodesSetting('sharedStyleType')) {
    const parent = parentId ? graph.getNode(parentId) : undefined
    if (parent?.type !== 'CANVAS' || parent.internalOnly) continue
    const page = graph.getNode(stylesPageId(graph))
    if (page) graph.insertChildAt(id, page.id, page.childIds.length)
  }
}

/** Where a node sits in the document, as the child index of each ancestor from the root down. */
function documentPosition(graph: SceneGraph, node: SceneNode): number[] {
  const position: number[] = []
  let current = node
  const seen = new Set<string>()
  while (current.parentId && !seen.has(current.id)) {
    seen.add(current.id)
    const parent = graph.getNode(current.parentId)
    if (!parent) break
    position.unshift(parent.childIds.indexOf(current.id))
    current = parent
  }
  return position
}

function compareDocumentPositions(left: number[], right: number[]): number {
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return left.length - right.length
}

/**
 * The document's styles of a kind, in the order their definitions sit in the document: the order
 * Figma lists local styles in, which moving a style changes.
 */
export function getSharedStyles(graph: SceneGraph, kind: SharedStyleKind): SharedStyle[] {
  const type = sharedStyleTypeForKind(kind)
  const found: Array<{ style: SharedStyle; position: number[] }> = []
  for (const node of graph.nodesSetting('sharedStyleType')) {
    if (node.sharedStyleType !== type || !node.source.id) continue
    found.push({
      style: { id: node.source.id, nodeId: node.id, name: node.name, type },
      position: documentPosition(graph, node)
    })
  }
  return found
    .sort((left, right) => compareDocumentPositions(left.position, right.position))
    .map((entry) => entry.style)
}

/** The fields a text style gives a layer that uses it, copied from the style's definition. */
export function sharedTextStyleValues(style: SceneNode): Partial<SceneNode> {
  const values: Partial<SceneNode> = {}
  for (const field of SHARED_TEXT_STYLE_FIELDS) Object.assign(values, { [field]: style[field] })
  values.fontFeatures = style.fontFeatures.map((feature) => ({ ...feature }))
  return values
}

/** The fields that a style's definition holds. A color style has its paints as fills. */
export function sharedStyleFields(type: SharedStyleType): readonly (keyof SceneNode)[] {
  return STYLE_USES[sharedStyleKindsForType(type)[0]].sets
}

/** The ways to use a style of a type: a color style can paint strokes as well as fills. */
export function sharedStyleKindsForType(type: SharedStyleType): SharedStyleKind[] {
  return STYLE_KINDS.filter((kind) => STYLE_USES[kind].type === type)
}

const PLAIN_STROKE: Stroke = {
  type: 'SOLID',
  color: BLACK,
  opacity: 1,
  visible: true,
  weight: 1,
  align: 'CENTER'
}

const STROKE_SHAPE = ['weight', 'align', 'cap', 'join', 'dashPattern'] as const

/** The paints of a color style as strokes, drawn as the layer's own were. */
function strokePaintsFromStyle({ strokes }: SceneNode, { fills }: SceneNode): Stroke[] {
  return fills.map((fill, index) => {
    const { weight, align, ...rest } = pick(strokes.at(index) ?? strokes.at(0) ?? PLAIN_STROKE, [
      ...STROKE_SHAPE
    ])
    return copyStroke({ ...fill, weight, align, ...pickBy(rest, Boolean) })
  })
}

/**
 * The layer's variable bindings with those of its `list` replaced by the ones the style's `from`
 * list holds, so a paint or effect bound to a variable in a style is bound in every layer using
 * it and follows the variable's modes there.
 */
function bindingsFromStyle(
  target: SceneNode,
  style: SceneNode,
  from: 'fills' | 'effects',
  list: 'fills' | 'strokes' | 'effects'
): Record<string, string> {
  const bindings: Record<string, string> = {}
  for (const [field, variableId] of Object.entries(target.boundVariables)) {
    if (!field.startsWith(`${list}/`)) bindings[field] = variableId
  }
  for (const [field, variableId] of Object.entries(style.boundVariables)) {
    if (field.startsWith(`${from}/`))
      bindings[`${list}/${field.slice(from.length + 1)}`] = variableId
  }
  return bindings
}

/**
 * An edit of a style's paints or effects as it is recorded: a colour given by hand in place of a
 * variable's ends that binding, as in Figma, so the style and its layers keep the colour shown
 * rather than going back to the variable's. An edit that sets bindings itself keeps them.
 */
export function sharedStyleEditChanges(
  style: SceneNode,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  if ('boundVariables' in changes) return changes
  const lists = (['fills', 'effects'] as const).filter((list) => list in changes)
  if (lists.length === 0) return changes
  const kept = Object.fromEntries(
    Object.entries(style.boundVariables).filter(([field]) => {
      const [list, index] = field.split('/')
      const key = field.split('/').at(2)
      if (list !== 'fills' && list !== 'effects') return true
      const next = changes[list]
      if (!next) return true
      const position = Number(index)
      const before: unknown = style[list][position]
      const after: unknown = next[position]
      if (after === undefined) return false
      if (key === undefined) return isEqual(before, after)
      const value = (item: unknown) =>
        typeof item === 'object' && item !== null
          ? Object.entries(item).find(([name]) => name === key)?.[1]
          : undefined
      return isEqual(value(before), value(after))
    })
  )
  if (Object.keys(kept).length === Object.keys(style.boundVariables).length) return changes
  return { ...changes, boundVariables: kept }
}

/** The values a style gives a layer that uses it as `kind`, copied from its definition. */
export function sharedStyleValues(
  kind: SharedStyleKind,
  target: SceneNode,
  style: SceneNode
): Partial<SceneNode> {
  switch (kind) {
    case 'fill':
      return {
        fills: copyFills(style.fills),
        boundVariables: bindingsFromStyle(target, style, 'fills', 'fills')
      }
    case 'stroke':
      return {
        strokes: strokePaintsFromStyle(target, style),
        boundVariables: bindingsFromStyle(target, style, 'fills', 'strokes')
      }
    case 'effect':
      return {
        effects: copyEffects(style.effects),
        boundVariables: bindingsFromStyle(target, style, 'effects', 'effects')
      }
    case 'grid':
      return { layoutGrids: copyLayoutGrids(style.layoutGrids) }
    case 'text':
      return sharedTextStyleValues(style)
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

/** A stroke as the paint a colour style keeps, without its weight and placement. */
function strokePaint(stroke: Stroke): Fill {
  return copyFill(omit(stroke, [...STROKE_SHAPE]))
}

/** The bindings of a layer's `from` list, keyed as the style's `to` list keeps them. */
function listBindings(
  source: SceneNode,
  from: 'fills' | 'strokes' | 'effects',
  to: 'fills' | 'effects'
): Record<string, string> {
  const bindings: Record<string, string> = {}
  for (const [field, variableId] of Object.entries(source.boundVariables)) {
    if (field.startsWith(`${from}/`)) bindings[`${to}/${field.slice(from.length + 1)}`] = variableId
  }
  return bindings
}

/**
 * What a new style made from a layer holds: its paints for a colour style (its strokes' paints
 * when made from the stroke), its effects, its layout guides or its type settings.
 */
export function sharedStyleValuesFromLayer(
  kind: SharedStyleKind,
  source: SceneNode
): Partial<SceneNode> {
  switch (kind) {
    case 'fill':
      return {
        fills: copyFills(source.fills),
        boundVariables: listBindings(source, 'fills', 'fills')
      }
    case 'stroke':
      return {
        fills: source.strokes.map(strokePaint),
        boundVariables: listBindings(source, 'strokes', 'fills')
      }
    case 'effect':
      return {
        effects: copyEffects(source.effects),
        boundVariables: listBindings(source, 'effects', 'effects')
      }
    case 'grid':
      return { layoutGrids: copyLayoutGrids(source.layoutGrids) }
    case 'text':
      return sharedTextStyleValues(source)
    default: {
      const exhaustive: never = kind
      return exhaustive
    }
  }
}

const GRID_LAYERS: ReadonlySet<NodeType> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])

/** Whether a layer can use a style this way: text styles are for text, and grids for frames. */
export function supportsSharedStyle({ type }: SceneNode, kind: SharedStyleKind): boolean {
  if (kind === 'text') return type === 'TEXT'
  return kind === 'grid' ? GRID_LAYERS.has(type) : type !== 'CANVAS'
}

/** The layers that use a style this way. Definitions that point at another one don't count. */
export function sharedStyleConsumers(
  graph: SceneGraph,
  kind: SharedStyleKind,
  styleId: string
): SceneNode[] {
  const { link } = STYLE_USES[kind]
  return graph
    .nodesSetting(link)
    .filter((node) => node[link] === styleId && node.sharedStyleType === null)
}

/** Whether an edit changes what a style gives a layer this way. */
function editsStyle(node: SceneNode, changes: Partial<SceneNode>, kind: SharedStyleKind): boolean {
  if (kind !== 'stroke') return STYLE_USES[kind].sets.some((field) => field in changes)
  // The style has the strokes' paints only: one can be made thicker and still have it.
  const { strokes } = changes
  return strokes !== undefined && !isEqual(strokes.map(strokePaint), node.strokes.map(strokePaint))
}

/** An edit with the end of the styles it goes against, unless it says what becomes of them. */
export function styleDetachmentChanges(
  node: SceneNode,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  const next = { ...changes }
  for (const kind of STYLE_KINDS) {
    const { link } = STYLE_USES[kind]
    if (node[link] && !(link in changes) && editsStyle(node, changes, kind)) next[link] = null
  }
  return next
}
