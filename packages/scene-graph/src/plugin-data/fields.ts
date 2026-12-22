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
import type { Rect } from '../primitives'
import { projectMemorySchema } from '../project-memory'
import { shaderLayerSchema } from '../shader'
import { tweaksSchema } from '../tweaks/model'
import {
  MODE_ATTRIBUTE_PATTERN,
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

const strokeBrushSchema: v.GenericSchema<unknown, StrokeBrush> = v.object({
  type: v.picklist(['STRETCH', 'SCATTER']),
  id: v.string(),
  gap: v.pipe(v.number(), v.finite()),
  wiggle: v.pipe(v.number(), v.finite()),
  sizeJitter: v.pipe(v.number(), v.finite()),
  angularJitter: v.pipe(v.number(), v.finite()),
  rotation: v.pipe(v.number(), v.finite()),
  reverse: v.boolean(),
  seed: v.pipe(v.number(), v.finite())
})

const textPathBox: v.GenericSchema<unknown, Rect> = v.pipe(
  v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() }),
  v.check(
    ({ x, y, width, height }) => Number.isFinite(x + y + width + height) && width > 0 && height > 0
  )
)

/** String-valued entries of a JSON object; other entries are dropped, not rejected. */
const boundVariables = v.pipe(
  v.custom<Record<string, unknown>>(
    (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
  ),
  v.transform((value) =>
    Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
  )
)

/** Every entry must be valid, or the whole value is ignored in favour of native settings. */
const exportSettings: v.GenericSchema<unknown, ExportSetting[]> = v.array(
  v.pipe(
    v.object({
      scale: v.pipe(v.number(), v.finite()),
      format: v.custom<ExportFormatId>(isExportFormatId)
    }),
    // Clamp at the file boundary: imported plugin data may carry a scale the UI never produces.
    v.transform(({ scale, format }) => ({ scale: clampExportScale(scale), format }))
  )
)

const librarySource: v.GenericSchema<unknown, LibraryAssetSource> = v.pipe(
  v.object({
    identity: v.object({ libraryId: v.string(), assetKey: v.string(), revisionId: v.string() }),
    sourceNodeId: v.optional(v.unknown()),
    readOnly: v.optional(v.unknown())
  }),
  v.transform(({ identity, sourceNodeId, readOnly }) => ({
    identity,
    sourceNodeId: typeof sourceNodeId === 'string' ? sourceNodeId : null,
    readOnly: readOnly === true
  }))
)

const enabledLibrary = v.object({
  libraryId: v.string(),
  revisionId: v.string(),
  enabled: v.optional(v.unknown())
})

/** Invalid entries are skipped one by one, so one bad binding keeps the others. */
const enabledLibraries: v.GenericSchema<unknown, EnabledLibraryBinding[]> = v.pipe(
  v.array(v.unknown()),
  v.transform((items) =>
    items.flatMap((item) => {
      const parsed = v.safeParse(enabledLibrary, item)
      if (!parsed.success) return []
      const { libraryId, revisionId, enabled } = parsed.output
      return [{ libraryId, revisionId, enabled: enabled === true }]
    })
  )
)

// Shape only. Whether a string is valid CSS is checked where it is written into a stylesheet.
const cssText = v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(1000))

/** Token fields Figma has no slot for, with mode ids as the file spells them. */
export interface StoredToken {
  unit?: TokenUnit
  expressions?: Record<string, { css: string; resolved: number }>
}

const token: v.GenericSchema<unknown, StoredToken> = v.object({
  unit: v.optional(v.picklist(TOKEN_UNITS)),
  expressions: v.optional(
    v.record(v.string(), v.object({ css: cssText, resolved: v.pipe(v.number(), v.finite()) }))
  )
})

const okhcl: v.GenericSchema<unknown, OkHCLPayload> = v.object({
  version: v.literal(1),
  kind: v.picklist(['fill', 'stroke']),
  index: v.number(),
  color: v.object({
    h: v.number(),
    c: v.number(),
    l: v.number(),
    a: v.fallback(v.optional(v.number()), undefined)
  })
})

const sourceLibraryPublication: v.GenericSchema<unknown, SourceLibraryPublication> = v.object({
  libraryId: v.string(),
  revisionId: v.string(),
  name: v.string(),
  catalogSource: v.optional(v.string())
})

/**
 * Every plugin-data entry Kalka writes under {@link KALKA_PLUGIN_ID}: state Figma's
 * format has no field for. Add a key here, never as a string elsewhere, so reading and writing
 * it share one schema.
 */
export const KALKA_PLUGIN_DATA = {
  /** A text node's direction, on TEXT nodes. */
  textDirection: textPluginDataField('textDirection', 'format', DIRECTIONS),
  /**
   * Marks a text whose record holds its line height as the text sets it. Without the mark, Auto
   * and texts of several sizes read the height of their saved lines, as Figma's own files need.
   */
  lineHeight: textPluginDataField('lineHeight', 'format', ['AS_SET']),
  /** An auto-layout frame's direction. */
  layoutDirection: textPluginDataField('layoutDirection', 'format', DIRECTIONS),
  /** Marks a component set Figma would read as a plain frame. */
  nodeType: textPluginDataField('nodeType', 'format', ['COMPONENT_SET']),
  /** Variable bindings by field path, including those Figma cannot store natively. */
  boundVariables: jsonPluginDataField('boundVariables', 'format', boundVariables),
  exportSettings: jsonPluginDataField('exportSettings', 'format', exportSettings),
  /** A shader drawn behind the layer's content, which Figma has no paint for. */
  shader: jsonPluginDataField('shader', 'format', shaderLayerSchema),
  /** A brush the stroke is drawn with: Kalka's own brushes, which Figma has no asset for. */
  strokeBrush: jsonPluginDataField('strokeBrush', 'format', strokeBrushSchema),
  /** The HTML tag a layer is written as, which Figma has no field for. */
  htmlTag: textPluginDataField('htmlTag', 'format', HTML_TAGS),
  /** The class names a layer's element carries. */
  htmlClasses: jsonPluginDataField('htmlClasses', 'format', htmlClassesSchema),
  /** Markup a layer's element holds that Kalka does not edit, such as scripts and comments. */
  keptHTML: jsonPluginDataField('keptHTML', 'format', keptHTMLSchema),
  /** The CSS a layer keeps beside its fields, such as `width: 50%`, which Figma has no notion of. */
  style: jsonPluginDataField('style', 'format', v.record(v.string(), v.string())),
  /** The document's CSS classes, on its root, which Figma has no notion of. */
  cssClasses: jsonPluginDataField('cssClasses', 'format', cssClassesSchema),
  /** The document's comment threads, on its root; Figma's own comments live outside the file. */
  comments: jsonPluginDataField('comments', 'bookkeeping', commentThreadsSchema),
  /**
   * The style a page was designed in, on the page: what an agent wrote in the HTML comment
   * opening the page, read back so a later session keeps to it.
   */
  designStyle: jsonPluginDataField(
    'designStyle',
    'bookkeeping',
    v.object({
      style: v.pipe(v.string(), v.minLength(1)),
      reason: v.optional(v.string()),
      palette: v.optional(v.string())
    })
  ),
  /** Which of the document's frames are ready for development, on its root. */
  frameReviews: jsonPluginDataField('frameReviews', 'bookkeeping', frameReviewsSchema),
  /** What the project's agents know (brief, rules, decisions, references), on its root. */
  projectMemory: jsonPluginDataField('projectMemory', 'bookkeeping', projectMemorySchema),
  /** The document's own annotation categories, on its root. */
  annotationCategories: jsonPluginDataField(
    'annotationCategories',
    'bookkeeping',
    annotationCategoriesSchema
  ),
  /** The node-local rect a TEXT_PATH layout maps onto, which Kiwi has no field for. */
  textPathBox: jsonPluginDataField('textPathBox', 'format', textPathBox),
  /** The library asset a node was inserted from. */
  librarySource: jsonPluginDataField('librarySource', 'bookkeeping', librarySource),
  /**
   * The Inter a document made in Kalka uses, on the DOCUMENT node; a `.fig` without it is from
   * Figma and keeps Figma's Inter 3.19.
   */
  interVersion: textPluginDataField('interVersion', 'format', ['4'] as const),
  /**
   * The document root's id, on the DOCUMENT node, whose own GUID is always Figma's `0:0`; the
   * root keeps it across a save as every layer keeps its GUID.
   */
  documentId: jsonPluginDataField(
    'documentId',
    'bookkeeping',
    v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
  ),
  /** Libraries enabled for the document, on the DOCUMENT node. */
  enabledLibraries: jsonPluginDataField('enabledLibraries', 'bookkeeping', enabledLibraries),
  /** The library this document publishes as, on the DOCUMENT node. */
  sourceLibraryPublication: jsonPluginDataField(
    'sourceLibraryPublication',
    'bookkeeping',
    sourceLibraryPublication
  ),
  /** Unit and CSS expressions, on each VARIABLE. */
  token: jsonPluginDataField('token', 'format', token),
  /**
   * An artboard's live tweaks, on the VARIABLE_SET whose variables they drive: the sliders, the
   * values they started from, and saved presets.
   */
  tweaks: jsonPluginDataField('tweaks', 'content', tweaksSchema),
  /** Mode conditions by mode id, on each VARIABLE_SET. */
  modeConditions: jsonPluginDataField('modeConditions', 'format', v.record(v.string(), cssText)),
  /** The attribute that switches manual modes, on each VARIABLE_SET. */
  modeAttribute: jsonPluginDataField(
    'modeAttribute',
    'format',
    v.pipe(v.string(), v.trim(), v.maxLength(100), v.regex(MODE_ATTRIBUTE_PATTERN))
  ),
  /** One entry per paint picked in OkHCL, so the picker reopens on the same coordinates. */
  okhcl: jsonPluginDataField('okhcl', 'content', okhcl),
  /** How a main component or component set behaves as a control in preview. */
  behaviour: jsonPluginDataField('behaviour', 'content', behaviourSchema),
  /** The icon a frame draws, such as `lucide:home`, on the frame its paths are in. */
  icon: jsonPluginDataField('icon', 'content', iconSchema),
  /** Which of an icon path's paints its icon's color sets, on each path the source drew in it. */
  iconTint: jsonPluginDataField('iconTint', 'content', iconTintSchema)
} satisfies Record<string, PluginDataKey>

const NOT_CONTENT = Object.values(KALKA_PLUGIN_DATA).filter((field) => field.role !== 'content')

/**
 * A node's plugin data that is part of its content, in a stable order: Kalka's content
 * fields and every other plugin's entries, which the node carries wherever it goes. Format
 * copies of node fields and bookkeeping are left out.
 */
export function contentPluginData(entries: readonly PluginDataEntry[]): PluginDataEntry[] {
  return withoutPluginData(entries, NOT_CONTENT).sort(
    (a, b) => a.pluginId.localeCompare(b.pluginId) || a.key.localeCompare(b.key)
  )
}
