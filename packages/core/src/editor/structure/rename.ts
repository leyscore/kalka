import { escapeRegExp, upperFirst } from 'es-toolkit/string'

import { findInstanceAncestor, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { recordOverrideSteps } from '#core/editor/components/override-steps'
import type { EditorContext } from '#core/editor/types'

import { selectedLayers } from './selection'

/** Figma's Rename dialog: what to find, a regular expression, and what to put in its place. */
export type RenameSelectionOptions = Record<'match' | 'replacement', string> & {
  /** What the first of the numbers the replacement counts with is. */
  startNumber: number
}

/** The new name of each layer by its id: of none when what to find is no regular expression. */
export type RenameSelectionPreview = {
  names: ReadonlyMap<string, string>
  error: 'invalid-pattern' | null
}

/** "Boolean operation" for BOOLEAN_OPERATION: what a layer is called without a name of its own. */
export function defaultNodeName(type: SceneNode['type']): string {
  return upperFirst(type.replaceAll('_', ' ').toLowerCase())
}

/**
 * What Figma calls a layer drawn in `parentId`: "Group 10" on a page where "Group 9" is the last
 * of its name, wherever and whatever that one is. A layer a script makes is only a "Group".
 */
export function nextNumberedName(graph: SceneGraph, parentId: string, base: string): string {
  const pageOf = (id: string) => graph.closest(id, (node) => node.type === 'CANVAS')?.id
  const page = pageOf(parentId)
  const numbered = new RegExp(`^${escapeRegExp(base)} (\\d+)$`)
  let last = 0
  for (const { id, name } of page ? graph.nodesNamed(`${base} `) : []) {
    const number = Number(numbered.exec(name)?.[1])
    // Finding a layer's page costs more than reading its name, so only for a higher number.
    if (number > last && id !== page && pageOf(id) === page) last = number
  }
  return `${base} ${last + 1}`
}

/** A layer's place among those renamed, for the number it gets. */
interface Turn {
  index: number
  count: number
  start: number
}

/** Fills in `$n`, which counts up, and `$N`, which counts down, as wide as they are written. */
function withNumbers(replacement: string, { index, count, start }: Turn): string {
  return replacement.replace(/\$(n|N)[nN]*/g, (token, first: string) => {
    const offset = first === 'n' ? index : count - 1 - index
    return `${start + offset}`.padStart(token.length - 1, '0')
  })
}

function toPattern(source: string): RegExp | null {
  try {
    return new RegExp(source || '^.*$')
  } catch {
    return null
  }
}

/** The names a rename would give, one that comes out empty being the layer's default. */
function previewRenamedNodes(
  layers: readonly SceneNode[],
  { match, replacement, startNumber }: RenameSelectionOptions
): RenameSelectionPreview {
  const pattern = toPattern(match)
  if (!pattern) return { names: new Map(), error: 'invalid-pattern' }
  const start = Number.isFinite(startNumber) ? Math.trunc(startNumber) : 1
  const names = layers.map(({ id, name, type }, index) => {
    const numbered = withNumbers(replacement, { index, count: layers.length, start })
    return [id, name.replace(pattern, numbered).trim() || defaultNodeName(type)] as const
  })
  return { names: new Map(names), error: null }
}

export function createRenameActions(ctx: EditorContext) {
  function setName(layer: SceneNode, name: string) {
    const { id, name: previous, parentId } = layer
    if (name === previous) return
    // The component gives an instance its layers' names, but not its own.
    const inside = parentId && findInstanceAncestor(ctx.graph, parentId)
    const override = inside ? recordOverrideSteps(ctx.graph, id, 'name') : null
    ctx.graph.updateNode(id, { name })
    ctx.undo.push({
      label: 'Rename',
      forward: () => {
        override?.forward()
        ctx.graph.updateNode(id, { name })
      },
      inverse: () => {
        override?.inverse()
        ctx.graph.updateNode(id, { name: previous })
      }
    })
  }

  /** Names a layer; a blank name gives it back its default one. */
  function renameNode(id: string, name: string) {
    const layer = ctx.graph.getNode(id)
    if (layer) setName(layer, name.trim() || defaultNodeName(layer.type))
  }

  const previewRenameSelected = (options: RenameSelectionOptions) =>
    previewRenamedNodes(selectedLayers(ctx), options)

  function renameSelected(options: RenameSelectionOptions) {
    const layers = selectedLayers(ctx)
    const { names, error } = previewRenamedNodes(layers, options)
    if (error || layers.length === 0) return
    ctx.undo.runBatch('Rename selection', () => {
      for (const layer of layers) setName(layer, names.get(layer.id) ?? layer.name)
    })
  }

  return { renameNode, previewRenameSelected, renameSelected }
}
