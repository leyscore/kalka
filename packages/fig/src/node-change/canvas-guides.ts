import type { CanvasGuide } from '@kalka/scene-graph/guides'
import type { GUID } from '@kalka/scene-graph/primitives'

/** A ruler guide as a page's or a frame's record holds it. */
interface GuideRecord {
  axis: 'X' | 'Y'
  offset: number
  guid?: GUID
}

function isObject(value: unknown): value is Partial<Record<string, unknown>> {
  return typeof value === 'object' && value !== null
}

function isGuid(value: unknown): value is GUID {
  return isObject(value) && Number.isFinite(value.sessionID) && Number.isFinite(value.localID)
}

/** The guide of a record's entry, or none for one without a known axis and a place on it. */
function readGuide(entry: unknown, index: number): CanvasGuide[] {
  if (!isObject(entry)) return []
  const { axis, offset, guid } = entry
  if ((axis !== 'X' && axis !== 'Y') || typeof offset !== 'number' || !Number.isFinite(offset))
    return []
  const guide = { axis: axis === 'X' ? 'x' : 'y', position: offset } as const
  if (!isGuid(guid)) return [{ id: `guide:${index}`, ...guide }]
  return [{ id: `fig-guide:${guid.sessionID}:${guid.localID}`, ...guide, figGuid: guid }]
}

export function importCanvasGuides(entries: unknown): CanvasGuide[] {
  return Array.isArray(entries) ? entries.flatMap(readGuide) : []
}

export function exportCanvasGuides(guides: readonly CanvasGuide[]): GuideRecord[] {
  return guides.map(({ axis, position, figGuid }) => {
    const guide = { axis: axis === 'x' ? 'X' : 'Y', offset: position } as const
    return figGuid ? { ...guide, guid: figGuid } : guide
  })
}
