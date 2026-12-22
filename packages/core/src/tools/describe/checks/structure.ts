import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { isContainer, isFlex, showsPaint, type Check } from '#core/tools/describe/subject'

export const offPixel: Check = function* ({ layer: { x, y } }) {
  if (Number.isInteger(x) && Number.isInteger(y)) return
  yield {
    severity: 'warning',
    message: `Subpixel position (${x}, ${y})`,
    suggestion: `(${Math.round(x)}, ${Math.round(y)})`
  }
}

/** The one container a layer does nothing but hold, if that is all it does. */
function wrapped(layer: SceneNode, graph: SceneGraph): SceneNode | null {
  if (layer.childIds.length !== 1 || layer.cornerRadius > 0 || showsPaint(layer.fills)) return null
  const only = graph.getNode(layer.childIds[0])
  return only && isContainer(only) ? only : null
}

export const needlessWrappers: Check = function* ({ layer, graph }) {
  if (!isContainer(layer)) return
  let levels = 0
  for (let inner = wrapped(layer, graph); inner; inner = wrapped(inner, graph)) levels += 1
  if (levels < 3) return
  yield {
    severity: 'warning',
    message: `${levels} levels of single-child wrapper frames starting at "${layer.name}"`,
    suggestion: 'Flatten — apply styles directly to the inner content'
  }
}

export const sharedNames: Check = function* ({ layer, children }) {
  const uses = new Map<string, number>()
  for (const { name } of children) uses.set(name, (uses.get(name) ?? 0) + 1)
  for (const [name, count] of uses) {
    // An imported icon is a stack of layers called `path`, which nobody needs to tell apart.
    if (count < 2 || name === 'path') continue
    yield {
      severity: 'info',
      message: `${count} children named "${name}" in "${layer.name}" — ambiguous for node operations`,
      suggestion: 'Give unique names to distinguish siblings'
    }
  }
}

export const fillsWithoutFlex: Check = function* ({ layer, children }) {
  if (isFlex(layer)) return
  for (const child of children) {
    if (!isContainer(child)) continue
    if (child.layoutGrow <= 0 && child.layoutAlignSelf !== 'STRETCH') continue
    yield {
      severity: 'warning',
      message: `"${child.name}" uses fill sizing but parent "${layer.name}" has no auto-layout`,
      suggestion: 'Add flex="col" or flex="row" to the parent'
    }
  }
}

/** A tall sliver in a wide frame is usually a column that was meant to fill it. */
export const sliver: Check = function* ({ layer, children }) {
  if (isFlex(layer) || layer.width <= 0) return
  for (const { name, width, height } of children) {
    if (width <= 0 || width >= layer.width * 0.3 || height < layer.height * 0.5) continue
    yield {
      severity: 'warning',
      message: `"${name}" is ${Math.round(width)}px wide inside ${Math.round(layer.width)}px "${layer.name}" (no auto-layout)`,
      suggestion: `Add flex="col" to "${layer.name}" and w="fill" to "${name}"`
    }
  }
}
