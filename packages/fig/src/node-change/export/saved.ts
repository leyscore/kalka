import { effectiveFigmaSourcePayload } from '#fig/source-metadata'
import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import type { Paint } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

import { safeColor } from '../paint'
import type { LayerDraft } from './draft'
import { bindPaint } from './paints'
import type { ExportSession } from './session'

/** Fields binding a layer's others to variables and component properties. */
const BINDING_MAPS = new Set(['variableConsumptionMap', 'parameterConsumptionMap'])

/** The kinds of binding Figma reads back; it refuses a file with another. */
const BINDING_KINDS = new Set([
  'BOOLEAN',
  'FLOAT',
  'STRING',
  'ALIAS',
  'COLOR',
  'SYMBOL_ID',
  'TEXT_DATA',
  'PROP_REF'
])

const ALIGNMENTS = new Set([
  'stackJustify',
  'stackPrimaryAlignItems',
  'stackCounterAlign',
  'stackCounterAlignItems'
])

/** An alignment Figma takes for an auto-layout field; it stretches children one by one. */
export function writtenAlignment<T>(field: string, value: T): T | string {
  if (value === 'STRETCH' && field === 'stackCounterAlignItems') return 'MIN'
  return value === 'SPACE_EVENLY' ? 'SPACE_BETWEEN' : value
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBytes(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array
}

interface SavedBinding {
  variableData?: { dataType?: string; value?: { propRefValue?: unknown } }
}

function isReadBack(entry: unknown): boolean {
  if (!isObject(entry)) return false
  const { dataType, value } = (entry as SavedBinding).variableData ?? {}
  return Boolean(value?.propRefValue) || (dataType !== undefined && BINDING_KINDS.has(dataType))
}

function restoreBindings(session: ExportSession, map: unknown) {
  const entries = isObject(map) && Array.isArray(map.entries) ? map.entries.filter(isReadBack) : []
  return entries.length > 0 ? { entries: restore(session, entries) } : undefined
}

/**
 * What a file held, ready to be written again: its blobs are back among the file's, and what
 * Figma would refuse is out.
 */
export function restore(session: ExportSession, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => restore(session, item))
  if (!isObject(value) || isBytes(value)) return value
  if ('__kalkaFigmaBlob' in value) {
    const blob = value.__kalkaFigmaBlob
    // A document that went through JSON holds its bytes as an object, by index.
    const bytes = isBytes(blob) ? blob : Uint8Array.from(Object.values((blob ?? {}) as number[]))
    return session.savedBlob(bytes)
  }
  const restored: Record<string, unknown> = {}
  for (const [field, content] of Object.entries(value)) {
    if (BINDING_MAPS.has(field)) {
      const bindings = restoreBindings(session, content)
      if (bindings) restored[field] = bindings
      continue
    }
    const written = restore(session, content)
    restored[field] = ALIGNMENTS.has(field) ? writtenAlignment(field, written) : written
  }
  return restored
}

/** Fields a saved record never fills in: what the layer says of them is all there is. */
const NEVER_FROM_SAVED = new Set([
  ...BINDING_MAPS,
  'pageType',
  'derivedSymbolData',
  'derivedSymbolDataLayoutVersion',
  'sourceLibraryKey',
  'minSize',
  'maxSize'
])

/**
 * Whether text along a path was laid out again since it was read, so what its file holds of its
 * glyphs and their outlines shows it where it was. Moving or turning it does, as import widened
 * the box around it. So does resizing, which leaves stroked text without its stroke's outlines.
 */
function isPathTextLaidOutAgain(node: SceneNode): boolean {
  if (node.type !== 'TEXT' || !node.textPathData || !node.derivedTextGlyphs?.length) return false
  if (effectiveFigmaSourcePayload(node).rawTransform === null) return true
  return Boolean(node.textPathBox) && node.strokes.length > 0 && node.strokeGeometry.length === 0
}

/**
 * A layer's paints as its file held them: which of a paint's opacity and its color's was lowered
 * is lost on the layer. A bound color is written as its variable resolves now, since that is the
 * one Figma draws until something changes.
 */
function savedPaints(draft: LayerDraft, side: 'fills' | 'strokes', paints: Paint[]): Paint[] {
  const { node } = draft
  return paints.map((saved, index) => {
    const field = `${side}/${index}/color`
    const paint = bindPaint(draft.session, node, saved, field)
    const current = node.boundVariables[field] ? node[side].at(index) : undefined
    if (!current) return paint
    return { ...paint, color: safeColor(current.color), opacity: current.opacity }
  })
}

const LibraryColor = v.object({
  colorVar: v.object({
    value: v.object({
      alias: v.object({
        guid: v.optional(v.undefined()),
        assetRef: v.object({
          key: v.pipe(v.string(), v.minLength(1)),
          version: v.nullish(v.string())
        })
      })
    })
  })
})

/** Effects as their file held them; unlike paints, they name library variables by GUID only. */
function savedEffects({ libraryVariables }: ExportSession, effects: unknown[]): unknown[] {
  return effects.map((effect) => {
    if (!v.is(LibraryColor, effect)) return effect
    const { colorVar } = effect
    const { key, version } = colorVar.value.alias.assetRef
    const guid = libraryVariables.get(`${key}@${version}`) ?? libraryVariables.get(key)
    if (!guid) return effect
    return { ...effect, colorVar: { ...colorVar, value: { ...colorVar.value, alias: { guid } } } }
  })
}

/** Completes a record with what the layer's file said of it that the layer itself does not hold. */
export function writeSavedFields(draft: LayerDraft): void {
  const { session, node, record } = draft
  const saved = isPathTextLaidOutAgain(node)
    ? omit(draft.saved, ['strokeGeometry', 'derivedTextData'])
    : draft.saved
  for (const [field, value] of Object.entries(restore(session, saved) as typeof record)) {
    if (NEVER_FROM_SAVED.has(field)) continue
    if (node.source.id) {
      if (field === 'fillPaints' && Array.isArray(value))
        record.fillPaints = savedPaints(draft, 'fills', value)
      else if (field === 'strokePaints' && Array.isArray(value))
        record.strokePaints = savedPaints(draft, 'strokes', value)
      else if (field === 'effects' && Array.isArray(value) && session.libraryVariables.size > 0)
        Object.assign(record, { effects: savedEffects(session, value) })
      else if (field === 'derivedTextData' || field === 'textDecorationFillPaints')
        Object.assign(record, { [field]: value })
    }
    if (!(field in record)) record[field] = value
  }
}
