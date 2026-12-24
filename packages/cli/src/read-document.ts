import { keepCodeInStep } from '@kalka/core/editor'
import { executeRPCCommand } from '@kalka/core/rpc'
import { ALL_TOOLS, finishesScreen, showFinishedScreen } from '@kalka/core/tools'
import type { SceneGraph } from '@kalka/scene-graph'

import { rpc } from '#cli/app/client'
import { targetOf, type AppTargetArgs } from '#cli/app/target'
import {
  createHeadlessFigma,
  loadDocument,
  openDocument,
  measureTextHeadlessly,
  prepareDocumentForRPC
} from '#cli/headless'

/** Reads a document with an RPC command: the file, or without one the running app's document. */
export async function readDocument<Data>(
  file: string | undefined,
  command: string,
  request: unknown,
  target: AppTargetArgs
): Promise<Data> {
  if (!file) {
    const args = typeof request === 'object' ? request : {}
    return rpc<Data>(command, { ...args, ...targetOf(target) })
  }
  const graph = await loadDocument(file)
  prepareDocumentForRPC(graph, command, request)
  return executeRPCCommand(graph, command, request) as Data
}

interface ToolRun<Result> {
  result: Result
  /** The document of a file run, which the tool may have changed and the command may save. */
  graph: SceneGraph | null
}

/** Runs a Core tool on a document file, or without one in the running app. */
export async function runTool<Result = unknown>(
  file: string | undefined,
  name: string,
  args: Record<string, unknown>,
  target: AppTargetArgs
): Promise<ToolRun<Result>> {
  if (!file) {
    const result = await rpc<Result>('tool', { ...targetOf(target), name, args })
    return { result, graph: null }
  }
  const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`Unknown tool: ${name}`)
  const graph = await openDocument(file)
  keepCodeInStep(graph)
  await measureTextHeadlessly()
  const figma = await createHeadlessFigma(graph)
  const result = await tool.execute(figma, args)
  const screen = finishesScreen(tool, args, result) ? await showFinishedScreen(figma, result) : null
  return { result: (screen?.result ?? result) as Result, graph }
}
