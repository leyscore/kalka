import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'
import { textList } from '#core/tools/input'
import { nodeSummary } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

type Operation = Parameters<FigmaAPI['booleanOperation']>[0]

/** The four operations differ only in the shape they compute, so one function defines them all. */
const booleanTool = (operation: Operation, name: string, description: string, ids: string) =>
  defineTool({
    name,
    description,
    execution: RUN.edit,
    input: v.strictObject({ ids: textList(ids, 2) }),
    execute: (figma, args) => nodeSummary(figma.booleanOperation(operation, args.ids))
  })

export const booleanUnion = booleanTool(
  'UNION',
  'boolean_union',
  'Union (combine) multiple nodes.',
  'Node IDs to union'
)

export const booleanSubtract = booleanTool(
  'SUBTRACT',
  'boolean_subtract',
  'Subtract the second node from the first.',
  'Node IDs (first minus rest)'
)

export const booleanIntersect = booleanTool(
  'INTERSECT',
  'boolean_intersect',
  'Intersect multiple nodes.',
  'Node IDs to intersect'
)

export const booleanExclude = booleanTool(
  'EXCLUDE',
  'boolean_exclude',
  'Exclude (XOR) multiple nodes.',
  'Node IDs to exclude'
)
