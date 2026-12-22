import { ALL_TOOLS, FigmaAPI, SceneGraph } from '@kalka/core'

import { expectDefined } from './assert'

export { ALL_TOOLS }

type FoundLayer = { id?: string; name: string; type: string; text?: string }

/** What tools answer with: each fills in the parts it has something for. */
export interface ToolResult extends Partial<Omit<FoundLayer, 'text'>> {
  error?: string
  count?: number
  nodes?: FoundLayer[]
  [answer: string]: unknown
}

export function setupToolTest() {
  const graph = new SceneGraph()
  return { graph, figma: new FigmaAPI(graph) }
}

export const getTool = (name: string) =>
  expectDefined(
    ALL_TOOLS.find((tool) => tool.name === name),
    `tool named ${name}`
  )
