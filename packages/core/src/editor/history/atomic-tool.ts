import {
  captureGraphCheckpoint,
  type SceneGraph,
  type SceneNode,
  type Variable
} from '@kalka/scene-graph'

import type { Editor } from '#core/editor/create'
import type { FigmaAPI } from '#core/figma-api'
import { isAtomicTool, type ToolDef } from '#core/tools/schema'

import { diffFields, OUTSIDE_HISTORY_FIELDS, type FieldChanges, type Side } from './diff'
import { liveNodes } from './lookup'

/** The largest document, in layers and variables, worth copying whole for each tool. */
const MAX_TRANSACTION_NODES = 10_000

type MutationEditor = Pick<Editor, 'graph' | 'runLayoutForNode' | 'requestRender' | 'pushUndoStep'>

interface ToolOptions {
  signal?: AbortSignal
  /** Whether the document the tool was called on is still the one open. */
  isLive?: () => boolean
  /** Who ran the tool, for the undo step's name. */
  label?: string
}

type Changed<T> = FieldChanges<T> & { id: string }

interface ToolChanges {
  nodes: Changed<SceneNode>[]
  variables: Changed<Variable>[]
}

type Records<T> = Pick<ReadonlyMap<string, T>, 'get' | 'size'>

/** What differs between two states of the same records. */
function changesBetween<T extends object>(before: Map<string, T>, now: Records<T>) {
  if (now.size > before.size) throw new Error('Atomic tools must not create nodes or variables')
  return [...before].flatMap(([id, previous]) => {
    const current = now.get(id)
    if (!current) throw new Error('Atomic tools must not remove nodes or variables')
    const changes = diffFields(previous, current, OUTSIDE_HISTORY_FIELDS)
    return changes ? [{ id, ...changes }] : []
  })
}

function assertCanRun(
  editor: MutationEditor,
  { graph }: FigmaAPI,
  tool: ToolDef,
  { signal, isLive }: ToolOptions
) {
  if (!isAtomicTool(tool)) throw new Error(`Not an atomic tool: ${tool.name}`)
  signal?.throwIfAborted()
  if (editor.graph !== graph || isLive?.() === false)
    throw new Error('The target document is no longer open')
  if (graph.nodeCount + graph.variables.size > MAX_TRANSACTION_NODES)
    throw new Error('Document too large for atomic agent editing (maximum 10000 nodes)')
}

/** The tool's result, once it is known to be one: a promise or an error it returns is thrown. */
function runTool(figma: FigmaAPI, tool: ToolDef, args: Record<string, unknown>): unknown {
  const result: unknown = tool.execute(figma, args)
  if (result instanceof Promise) throw new Error('Atomic tools must execute synchronously')
  if (result && typeof result === 'object' && 'error' in result)
    throw new Error(String(result.error))
  return result
}

/** Lays out the tool's page and those it changed; a variable can change any page. */
function layOutPages(
  editor: MutationEditor,
  { graph, currentPageId }: { graph: SceneGraph; currentPageId: string },
  { nodes, variables }: ToolChanges
) {
  const pages =
    variables.length > 0
      ? graph.getPages().map(({ id }) => id)
      : nodes.flatMap(({ id }) => graph.closest(id, ({ type }) => type === 'CANVAS')?.id ?? [])
  for (const id of new Set(variables.length > 0 ? pages : [currentPageId, ...pages]))
    editor.runLayoutForNode(id)
}

/** Puts every field a tool changed back as it was on one side of the change. */
function writeSide(graph: SceneGraph, { nodes, variables }: ToolChanges, side: Side) {
  for (const { id, [side]: state } of variables) {
    const variable = graph.variables.get(id)
    if (!variable) continue
    Object.assign(variable, structuredClone(state.values))
    for (const field of state.missing) Reflect.deleteProperty(variable, field)
  }
  graph.preserveSourceMetadataDuring(() => {
    for (const { id, [side]: state } of nodes)
      graph.restoreNodeProperties(id, structuredClone(state.values), state.missing)
  })
}

/**
 * Runs an agent's tool as one undo step that covers every page, or not at all: when the tool
 * fails, the document goes back to what it was. Nothing is awaited between the copy and the
 * commit, so that no event, other agent or cancellation can come in between. Tools that are not
 * synchronous run elsewhere and are not exposed through WebMCP.
 */
export function executeAtomicTool(
  editor: MutationEditor,
  figma: FigmaAPI,
  tool: ToolDef,
  args: Record<string, unknown>,
  options: ToolOptions = {}
): unknown {
  assertCanRun(editor, figma, tool, options)
  const { graph, currentPageId } = figma
  const checkpoint = captureGraphCheckpoint(graph)
  const changesNow = (): ToolChanges => ({
    variables: changesBetween(checkpoint.variables, graph.variables),
    nodes: changesBetween(checkpoint.nodes, liveNodes(graph))
  })
  const replay = (changes: ToolChanges, side: Side) => {
    if (editor.graph !== graph) throw new Error('The target document has been replaced')
    writeSide(graph, changes, side)
    layOutPages(editor, { graph, currentPageId }, changes)
    editor.requestRender()
  }

  try {
    const result = runTool(figma, tool, args)
    checkpoint.assertPropertiesOnly()
    layOutPages(editor, { graph, currentPageId }, changesNow())
    const changes = changesNow()
    if (changes.variables.length > 0 || changes.nodes.some(changesContent)) {
      editor.pushUndoStep({
        label: `${options.label ?? 'Agent'}: ${tool.name}`,
        inverse: () => replay(changes, 'before'),
        forward: () => replay(changes, 'after')
      })
      editor.requestRender()
    } else if (changes.nodes.length > 0) replay(changes, 'before')
    return result
  } catch (error) {
    checkpoint.restore()
    editor.requestRender()
    throw error
  }
}

/** Whether more changed on a layer than the note of what was edited since its file. */
const changesContent = ({ after }: FieldChanges<SceneNode>) =>
  [...Object.keys(after.values), ...after.missing].some((field) => field !== 'source')
