import { expectDefined } from '#core-tests/helpers/assert'
import { paintOf } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

/** What the diff tools answer, together: each test reads the part its tool gives. */
export interface DiffAnswer {
  diff?: string | null
  message?: string
  error?: string
  applied?: number
  failed?: number
  results?: { status: string; id: string | null; error?: string; changes?: string[] }[]
}

export function diffTool(name: string) {
  return expectDefined(
    ALL_TOOLS.find((tool) => tool.name === name),
    name
  )
}

export async function callDiff(
  figma: FigmaAPI,
  name: string,
  args: Record<string, unknown> = {}
): Promise<DiffAnswer> {
  return (await diffTool(name).execute(figma, args)) as DiffAnswer
}

/** The patch a tool answers with; fails the test when it answers anything else. */
export async function patchFrom(
  figma: FigmaAPI,
  name: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  const answer = await callDiff(figma, name, args)
  return expectDefined(answer.diff, answer.error ?? answer.message)
}

export function solid(r: number, g: number, b: number): Fill[] {
  return [paintOf({ r, g, b, a: 1 })]
}

/** A page with a white menu, 200 by 100, holding a `Logo` rectangle and a `Dot` ellipse. */
export function menuDocument() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const add = (type: SceneNode['type'], parentId: string, fields: Partial<SceneNode>) =>
    graph.createNode(type, parentId, fields)
  const menu = add('FRAME', page.id, {
    name: 'Menu',
    width: 200,
    height: 100,
    fills: solid(1, 1, 1)
  })
  const logo = add('RECTANGLE', menu.id, { name: 'Logo', width: 80, height: 20 })
  const dot = add('ELLIPSE', menu.id, { name: 'Dot', width: 10, height: 10 })
  return { graph, figma: new FigmaAPI(graph), page, menu, logo, dot }
}
