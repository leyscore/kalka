import { scaledTrackSizes } from '#fig/node-change/grid'
import { mapValues, pickBy } from 'es-toolkit/object'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { isBoundLength } from '../bindings/variables'
import { LAYOUT_DISTANCE_FIELDS } from '../fields'
import { occurrences } from '../occurrence/path'
import type { InstanceOccurrence } from '../occurrence/types'
import { uniformScaleOf } from '../types'
import { scaledNumbers, scaleVector } from './lengths'
import { scaleText } from './text'

/** The lengths of a record that are plain numbers. */
const LENGTHS = [
  ...LAYOUT_DISTANCE_FIELDS,
  'stackPadding',
  'cornerRadius',
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius',
  'strokeWeight',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'gridColumnGap',
  'gridRowGap'
] as const
const SIZE_LIMITS = ['minSize', 'maxSize'] as const
const TRACK_SIZES = ['gridColumnsSizing', 'gridRowsSizing'] as const

/** All that scaling changes. An instance saves its own already scaled, unlike what it shows. */
const SCALED: ReadonlySet<string> = new Set([
  ...LENGTHS,
  ...SIZE_LIMITS,
  ...TRACK_SIZES,
  'size',
  'transform',
  'dashPattern',
  'effects',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'textDecorationThickness',
  'textUnderlineOffset',
  'textData',
  'derivedTextData'
])

function scaleRecord(record: NodeChange, factor: number): void {
  const { size, transform, dashPattern, effects } = record
  scaleText(record, factor)
  Object.assign(record, scaledNumbers(record, LENGTHS, factor))
  if (size) record.size = scaleVector(size, factor)
  for (const field of SIZE_LIMITS) {
    const limit = record[field]?.value
    if (limit) record[field] = { value: scaleVector(limit, factor) }
  }
  for (const field of TRACK_SIZES)
    if (record[field]) record[field] = scaledTrackSizes(record[field], factor)
  if (transform)
    record.transform = { ...transform, ...scaledNumbers(transform, ['m02', 'm12'], factor) }
  if (dashPattern) record.dashPattern = dashPattern.map((length) => length * factor)
  if (effects)
    record.effects = effects.map((effect) => ({
      ...effect,
      ...scaledNumbers(effect, ['radius', 'spread'], factor),
      ...(effect.offset && { offset: scaleVector(effect.offset, factor) })
    }))
}

/**
 * Makes the layers of an instance as much larger as the instance is. What it claims for them is
 * in its component's units and already on them; the bounds Figma saved are not, and come after.
 */
export function applyInstanceLayoutScale(instance: InstanceOccurrence, record: NodeChange): void {
  const factor = uniformScaleOf(record)
  if (!(factor > 0 && Number.isFinite(factor))) throw new Error('Invalid instance uniform scale')
  if (factor === 1) return
  for (const layer of occurrences(instance)) {
    layer.layoutScale = (layer.layoutScale ?? 1) * factor
    if (layer.variableBindingScales)
      layer.variableBindingScales = mapValues(layer.variableBindingScales, (scale, field) =>
        isBoundLength(field) ? scale * factor : scale
      )
    if (layer.derivedSize) layer.derivedSize = scaleVector(layer.derivedSize, factor)
    scaleRecord(layer.properties, factor)
  }
  const own = pickBy(record, (value, field) => value !== undefined && SCALED.has(String(field)))
  Object.assign(instance.properties, structuredClone(own))
}
