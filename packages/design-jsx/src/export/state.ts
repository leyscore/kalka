import type { SceneNode } from '@kalka/scene-graph'

import type { ExportSource } from './source'
import { flag, unless, type JSXProp, type JSXValue } from './value'

/** How a layer follows its parent's edges, where no layout decides it. */
export function constraintProps(layer: SceneNode): JSXProp[] {
  const horizontal = unless('min', layer.horizontalConstraint.toLowerCase())
  const vertical = unless('min', layer.verticalConstraint.toLowerCase())
  return horizontal || vertical ? [['constraints', { horizontal, vertical }]] : []
}

/** The variables a layer's fields follow, by field in alphabetical order. */
function bindings(source: ExportSource, layer: SceneNode): JSXValue | undefined {
  const fields = Object.keys(layer.boundVariables).toSorted((a, b) => a.localeCompare(b))
  if (fields.length === 0) return undefined
  return Object.fromEntries(
    fields.map((field) => [field, source.variable(layer.boundVariables[field])])
  )
}

export function stateProps(source: ExportSource, layer: SceneNode): JSXProp[] {
  return [
    ['minW', layer.minWidth ?? undefined],
    ['maxW', layer.maxWidth ?? undefined],
    ['minH', layer.minHeight ?? undefined],
    ['maxH', layer.maxHeight ?? undefined],
    ['mask', layer.isMask ? layer.maskType.toLowerCase() : undefined],
    ['visible', layer.visible ? undefined : false],
    ['locked', flag(layer.locked)],
    ['bind', bindings(source, layer)]
  ]
}
