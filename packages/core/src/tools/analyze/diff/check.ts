import { difference, isEmptyObject, isEqual, pickBy, uniq } from 'es-toolkit'

import {
  buildComponent,
  createElement,
  DESIGN_JSX_SUPPORTED_PROPERTIES,
  jsxNodeFields,
  parseJSXAttributes,
  resolveToTree,
  sceneNodeAttributes,
  type JSXAttributeSource
} from '@kalka/design-jsx'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'

import type { TreeEdit } from './edits'

export type EditStatus = 'applied' | 'removed' | 'moved' | 'added' | 'unchanged' | 'failed'

export interface PatchedLayer {
  path: string
  id: string | null
  status: EditStatus
  /** Names of the attributes an update writes or takes away. */
  changes?: string[]
  error?: string
}

/** What an update writes on its layer. */
export interface LayerUpdate {
  fields: Partial<SceneNode>
  /** Fields to bind, each with its variable's ID. */
  bind: [field: string, variableId: string][]
  /** Fields to unbind. */
  unbind: string[]
}

/** Where a moved layer or the layers an addition renders end up. */
export interface Placement {
  parentId: string
  index: number
  /** The layers to place; an addition's are known once its JSX is rendered. */
  ids: string[]
  jsx?: string
}

/** An edit checked against the document, with what carrying it out takes. */
export interface CheckedEdit {
  result: PatchedLayer
  update?: LayerUpdate
  placement?: Placement
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function editableLayer(graph: SceneGraph, id: string): SceneNode {
  const layer = graph.getNode(id)
  if (!layer) throw new Error(`Node "${id}" not found`)
  assertNodeEditable(graph, id)
  return layer
}

/** Attributes as written; one the renderer would ignore is refused rather than lost. */
function readAttributes(sources: readonly string[]): Map<string, string> {
  const attributes = new Map<string, string>()
  for (const { name, source } of sources.flatMap((text) => parseJSXAttributes(text))) {
    if (!DESIGN_JSX_SUPPORTED_PROPERTIES.has(name))
      throw new Error(`Unsupported attribute "${name}"`)
    attributes.set(name, source)
  }
  return attributes
}

/** Refuses an update whose old values are not the layer's, or whose new attributes it has. */
function refuseStale(
  current: ReadonlyMap<string, string>,
  removed: ReadonlyMap<string, string>,
  added: ReadonlyMap<string, string>
): void {
  const gained = [...added.keys()].filter((name) => !removed.has(name))
  const expected = [...removed, ...gained.map((name) => [name, undefined] as const)]
  const stale = expected.filter(([name, source]) => current.get(name) !== source)
  if (stale.length === 0) return
  const reasons = stale.map(
    ([name, source]) =>
      `${name}: expected ${source ?? 'none'}, found ${current.get(name) ?? '(none)'}`
  )
  throw new Error(`Current state does not match: ${reasons.join('; ')}`)
}

/** The fields and bindings that differ between two sets of attributes of one layer. */
function layerUpdate(
  graph: SceneGraph,
  layer: SceneNode,
  before: JSXAttributeSource[],
  after: JSXAttributeSource[]
): LayerUpdate {
  const [was, wanted] = [before, after].map((attributes) =>
    jsxNodeFields(graph, layer.type, attributes, layer.parentId ?? '')
  )
  return {
    fields: pickBy(wanted.fields, (value, field) => !isEqual(value, was.fields[field])),
    bind: Object.entries(wanted.bindings).filter(([field, id]) => was.bindings[field] !== id),
    unbind: difference(Object.keys(was.bindings), Object.keys(wanted.bindings))
  }
}

type EditOf<Kind extends TreeEdit['kind']> = Extract<TreeEdit, { kind: Kind }>

function checkUpdate(graph: SceneGraph, edit: EditOf<'update'>, force: boolean): CheckedEdit {
  const layer = editableLayer(graph, edit.id)
  const attributes = sceneNodeAttributes(layer.id, graph)
  if (!attributes) throw new Error(`${layer.type} nodes have no JSX attributes`)
  const removed = readAttributes(edit.removed)
  const added = readAttributes(edit.added)
  const target = new Map(attributes.map(({ name, source }) => [name, source]))
  if (!force) refuseStale(target, removed, added)

  for (const name of removed.keys()) target.delete(name)
  for (const [name, source] of added) target.set(name, source)
  const wanted = Array.from(target, ([name, source]) => ({ name, source }))
  const update = layerUpdate(graph, layer, attributes, wanted)
  const changes = uniq([...removed.keys(), ...added.keys()])
  const idle = isEmptyObject(update.fields) && update.bind.length + update.unbind.length === 0
  const status = idle ? 'unchanged' : 'applied'
  return { result: { path: edit.path, id: layer.id, status, changes }, update }
}

function checkMove(graph: SceneGraph, { path, id, index }: EditOf<'move'>): CheckedEdit {
  const { parentId } = editableLayer(graph, id)
  if (!parentId) throw new Error(`Node "${id}" has no parent`)
  return { result: { path, id, status: 'moved' }, placement: { parentId, index, ids: [id] } }
}

function checkAddition(graph: SceneGraph, edit: EditOf<'add'>): CheckedEdit {
  const { path, parentId, index, jsx } = edit
  editableLayer(graph, parentId)
  if (!jsx.trim()) throw new Error('Added node has no JSX')
  // Evaluated now, so JSX that cannot be read fails before anything changes.
  const tree = resolveToTree(createElement(buildComponent(jsx), null))
  if (!tree) throw new Error('Added JSX renders nothing')
  return {
    result: { path, id: null, status: 'added' },
    placement: { parentId, index, ids: [], jsx }
  }
}

function checkEdit(graph: SceneGraph, edit: TreeEdit, force: boolean): CheckedEdit {
  if (edit.kind === 'update') return checkUpdate(graph, edit, force)
  if (edit.kind === 'move') return checkMove(graph, edit)
  if (edit.kind === 'add') return checkAddition(graph, edit)
  const { path, id } = edit
  return { result: { path, id: editableLayer(graph, id).id, status: 'removed' } }
}

/**
 * Checks every edit against the document without changing it. One that cannot be carried out
 * comes back failed, with the reason; `force` lets old values differ from the document's.
 */
export function checkEdits(
  graph: SceneGraph,
  edits: readonly TreeEdit[],
  force: boolean
): CheckedEdit[] {
  return edits.map((edit) => {
    try {
      return checkEdit(graph, edit, force)
    } catch (error) {
      const id = edit.kind === 'add' ? edit.parentId : edit.id
      return { result: { path: edit.path, id, status: 'failed', error: messageOf(error) } }
    }
  })
}
