import { omit } from 'es-toolkit/object'

import type { Paint } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

import { fillToKiwiPaint } from '../paint'
import type { ExportSession } from './session'

/**
 * A paint with the variable the layer binds its color to. One read from a file may still carry a
 * variable the layer has since been freed from.
 */
export function bindPaint(
  session: ExportSession,
  node: SceneNode,
  paint: Paint,
  field: string
): Paint {
  const variableId = node.boundVariables[field]
  if (!variableId) return paint.colorVar ? omit(paint, ['colorVar']) : paint
  const alias = session.variableAlias(variableId)
  return { ...paint, colorVar: { dataType: 'ALIAS', resolvedDataType: 'COLOR', value: { alias } } }
}

/** A layer's fills or strokes as records hold them; a stroke is a paint like a fill. */
export function writtenPaints(
  session: ExportSession,
  node: SceneNode,
  side: 'fills' | 'strokes'
): Paint[] {
  return node[side].map((paint, index) =>
    bindPaint(session, node, fillToKiwiPaint(paint), `${side}/${index}/color`)
  )
}
