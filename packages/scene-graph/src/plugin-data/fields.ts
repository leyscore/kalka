import { isPlainObject, isString } from 'es-toolkit/predicate'
import * as v from 'valibot'

import { annotationCategoriesSchema } from '../annotations/model'
import { behaviourSchema } from '../behaviours/schema'
import { cssClassesSchema } from '../class-styles'
import type { OkHCLPayload } from '../color/okhcl'
import { commentThreadsSchema } from '../comments'
import { isExportFormatId, type ExportFormatId } from '../export-format'
import { clampExportScale } from '../export-scale'
import { frameReviewsSchema } from '../frame-reviews'
import { HTML_TAGS, htmlClassesSchema, keptHTMLSchema } from '../html-element'
import { iconSchema, iconTintSchema } from '../icons/schema'
import { imageDescriptionSchema, pageDetailsSchema, siteDetailsSchema } from '../launch/schema'
import type { Rect } from '../primitives'
import { projectMemorySchema } from '../project-memory'
import { screenArrowsSchema } from '../screen-arrows/schema'
import { shaderLayerSchema } from '../shader'
import { tweaksSchema } from '../tweaks/model'
import {
  isModeAttributeName,
  TOKEN_UNITS,
  type EnabledLibraryBinding,
  type ExportSetting,
  type LayoutDirection,
  type LibraryAssetSource,
  type PluginDataEntry,
  type SourceLibraryPublication,
  type StrokeBrush,
  type TextDirection,
  type TokenUnit
} from '../types'
import {
  jsonPluginDataField,
  textPluginDataField,
  withoutPluginData,
  type PluginDataKey
} from './field'

const DIRECTIONS = ['AUTO', 'LTR', 'RTL'] as const satisfies readonly (
  | TextDirection
  | LayoutDirection
)[]

const finite = v.pipe(v.number(), v.finite())
/** True, or false for anything else, a missing value included. */
const flag = v.fallback(v.boolean(), false)

const strokeBrush: v.GenericSchema<unknown, StrokeBrush> = v.object({
  type: v.picklist(['STRETCH', 'SCATTER']),
  id: v.string(),
  gap: finite,
  wiggle: finite,
  sizeJitter: finite,
  angularJitter: finite,
  rotation: finite,
  reverse: v.boolean(),
  seed: finite
})

const side = v.pipe(finite, v.gtValue(0))
const textPathBox: v.GenericSchema<unknown, Rect> = v.object({
  x: finite,
  y: finite,
  width: side,
  height: side
})

/** Variable ids by field. An entry that isn't one is left out, and the others still count. */
const boundVariables: v.GenericSchema<unknown, Record<string, string>> = v.pipe(
  v.custom<Record<string, unknown>>((value) => isPlainObject(value)),
  v.transform((bindings) => {
    const ids: Record<string, string> = {}
    for (const [field, id] of Object.entries(bindings)) if (isString(id)) ids[field] = id
    return ids
  })
)

/** One setting that can't be read discards them all, and the file's own settings count instead. */
const exportSettings: v.GenericSchema<unknown, ExportSetting[]> = v.array(
  v.object({
    // The app never writes a scale out of range, but a file can hold any.
    scale: v.pipe(finite, v.transform(clampExportScale)),
    format: v.custom<ExportFormatId>(isExportFormatId)
  })
)

const librarySource: v.GenericSchema<unknown, LibraryAssetSource> = v.object({
  identity: v.object({ libraryId: v.string(), assetKey: v.string(), revisionId: v.string() }),
  sourceNodeId: v.fallback(v.nullable(v.string()), null),
  readOnly: flag
})

const enabledLibrary: v.GenericSchema<unknown, EnabledLibraryBinding> = v.object({
  libraryId: v.string(),
  revisionId: v.string(),
  enabled: flag
})

/** A library that can't be read is left out, and the others stay enabled. */
const enabledLibraries: v.GenericSchema<unknown, EnabledLibraryBinding[]> = v.pipe(
  v.array(v.fallback(v.nullable(enabledLibrary), null)),
  v.transform((libraries) => libraries.filter((library) => library !== null))
)

/** Some CSS. Only the code that writes it into a stylesheet can tell whether it is valid. */
const cssText = v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(1000))

/** What a variable has beyond Figma's. Modes go by their ids in the file. */
export interface StoredToken {
  unit?: TokenUnit
  expressions?: Record<string, { css: string; resolved: number }>
}

const token: v.GenericSchema<unknown, StoredToken> = v.object({
  unit: v.optional(v.picklist(TOKEN_UNITS)),
  expressions: v.optional(v.record(v.string(), v.object({ css: cssText, resolved: finite })))
})

const okhcl: v.GenericSchema<unknown, OkHCLPayload> = v.object({
  version: v.literal(1),
  kind: v.picklist(['fill', 'stroke']),
  index: v.number(),
  color: v.object({
    h: v.number(),
    c: v.number(),
    l: v.number(),
    // An alpha that can't be read is a colour without one.
    a: v.fallback(v.optional(v.number()), undefined)
  })
})

const sourceLibraryPublication: v.GenericSchema<unknown, SourceLibraryPublication> = v.object({
  libraryId: v.string(),
  revisionId: v.string(),
  name: v.string(),
  catalogSource: v.optional(v.string())
})

const designStyle = v.object({
  style: v.pipe(v.string(), v.minLength(1)),
  reason: v.optional(v.string()),
  palette: v.optional(v.string())
})

const modeAttribute = v.pipe(v.string(), v.trim(), v.check(isModeAttributeName))

const documentId = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))

/** On layers. */
const LAYER_DATA = {
  textDirection: textPluginDataField('textDirection', 'format', DIRECTIONS),
  /**
   * Marks a text whose record holds its line height as the text sets it. Without the mark, Auto
   * and texts of several sizes read the height of their saved lines, as Figma's own files need.
   */
  lineHeight: textPluginDataField('lineHeight', 'format', ['AS_SET']),
  /** The direction of an auto layout. */
  layoutDirection: textPluginDataField('layoutDirection', 'format', DIRECTIONS),
  /** Says that a frame is a component set, which it can't be told from in the format. */
  nodeType: textPluginDataField('nodeType', 'format', ['COMPONENT_SET']),
  /** All of a layer's bindings, since the format has a place for some of them only. */
  boundVariables: jsonPluginDataField('boundVariables', 'format', boundVariables),
  exportSettings: jsonPluginDataField('exportSettings', 'format', exportSettings),
  shader: jsonPluginDataField('shader', 'format', shaderLayerSchema),
  strokeBrush: jsonPluginDataField('strokeBrush', 'format', strokeBrush),
  /** The part of the canvas that a text on a path was laid out in, from the layer's corner. */
  textPathBox: jsonPluginDataField('textPathBox', 'format', textPathBox),
  htmlTag: textPluginDataField('htmlTag', 'format', HTML_TAGS),
  htmlClasses: jsonPluginDataField('htmlClasses', 'format', htmlClassesSchema),
  /** Markup inside the layer's element that Kalka keeps without editing, such as scripts. */
  keptHTML: jsonPluginDataField('keptHTML', 'format', keptHTMLSchema),
  /** CSS that no other field of the layer stands for, such as `width: 50%`. */
  style: jsonPluginDataField('style', 'format', v.record(v.string(), v.string())),
  /** One entry for each paint chosen in OkHCL, whose exact coordinates its RGB has lost. */
  okhcl: jsonPluginDataField('okhcl', 'content', okhcl),
  /** The control that a component or component set acts as in the preview. */
  behaviour: jsonPluginDataField('behaviour', 'content', behaviourSchema),
  /** On a frame, the name of the icon drawn in it, such as `lucide:home`. */
  icon: jsonPluginDataField('icon', 'content', iconSchema),
  /** On a path of an icon, which of its paints take the icon's colour. */
  iconTint: jsonPluginDataField('iconTint', 'content', iconTintSchema),
  /** What an image shows, in words; empty for one that only decorates. */
  imageDescription: jsonPluginDataField('imageDescription', 'content', imageDescriptionSchema),
  /** On a screen, what search results and shared links say of the page it draws. */
  pageDetails: jsonPluginDataField('pageDetails', 'content', pageDetailsSchema),
  /** The asset that the layer is a copy of, for one inserted from a library. */
  librarySource: jsonPluginDataField('librarySource', 'bookkeeping', librarySource),
  /** On a page, the style it was designed in, as the agent that designed it put it. */
  designStyle: jsonPluginDataField('designStyle', 'bookkeeping', designStyle),
  /** On a page, the arrows between its screens. */
  screenArrows: jsonPluginDataField('screenArrows', 'bookkeeping', screenArrowsSchema)
}

/** On variables and their collections, where it goes by the mode ids of the file. */
const VARIABLE_DATA = {
  token: jsonPluginDataField('token', 'format', token),
  /** When each mode of the collection applies, as CSS conditions. */
  modeConditions: jsonPluginDataField('modeConditions', 'format', v.record(v.string(), cssText)),
  /** The HTML attribute that sets the collection's mode by hand. */
  modeAttribute: jsonPluginDataField('modeAttribute', 'format', modeAttribute),
  /** The sliders that drive the collection's variables, with their defaults and presets. */
  tweaks: jsonPluginDataField('tweaks', 'content', tweaksSchema)
}

/** On the document's root. */
const DOCUMENT_DATA = {
  /** The root's own id, since every root is `0:0` in the format. */
  documentId: jsonPluginDataField('documentId', 'bookkeeping', documentId),
  /** Marks a document made with Inter 4. One without it is Figma's, and drawn with Inter 3.19. */
  interVersion: textPluginDataField('interVersion', 'format', ['4']),
  cssClasses: jsonPluginDataField('cssClasses', 'format', cssClassesSchema),
  comments: jsonPluginDataField('comments', 'bookkeeping', commentThreadsSchema),
  /** Which frames are ready for development. */
  frameReviews: jsonPluginDataField('frameReviews', 'bookkeeping', frameReviewsSchema),
  /** The brief, rules, decisions and references that the project's agents go by. */
  projectMemory: jsonPluginDataField('projectMemory', 'bookkeeping', projectMemorySchema),
  /** The name, the address and the icon of the site that the document draws. */
  siteDetails: jsonPluginDataField('siteDetails', 'bookkeeping', siteDetailsSchema),
  annotationCategories: jsonPluginDataField(
    'annotationCategories',
    'bookkeeping',
    annotationCategoriesSchema
  ),
  enabledLibraries: jsonPluginDataField('enabledLibraries', 'bookkeeping', enabledLibraries),
  /** What the document is published as, for one that is a library. */
  sourceLibraryPublication: jsonPluginDataField(
    'sourceLibraryPublication',
    'bookkeeping',
    sourceLibraryPublication
  )
}

/**
 * What Kalka stores as plugin data under {@link KALKA_PLUGIN_ID}, because `.fig` files have no
 * place for it. Every key goes through here, so that whoever writes one agrees with its readers.
 */
export const KALKA_PLUGIN_DATA = {
  ...LAYER_DATA,
  ...VARIABLE_DATA,
  ...DOCUMENT_DATA
} satisfies Record<string, PluginDataKey>

const LEFT_BEHIND = Object.values(KALKA_PLUGIN_DATA).filter(({ role }) => role !== 'content')

/**
 * What a layer's copy in another document needs of its plugin data: other plugins' entries, and
 * Kalka's that are content. They are sorted, so that two layers that hold the same compare equal.
 */
export function contentPluginData(entries: readonly PluginDataEntry[]): PluginDataEntry[] {
  const content = withoutPluginData(entries, LEFT_BEHIND)
  return content.sort((a, b) => a.pluginId.localeCompare(b.pluginId) || a.key.localeCompare(b.key))
}
