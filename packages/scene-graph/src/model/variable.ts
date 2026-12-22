import type { Color } from '../primitives'
import type { PluginDataEntry } from './library'

export type VariableType = 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN'

/**
 * An imported expression Kalka cannot evaluate, such as Figma's `VAR_MODE_LOOKUP`, kept as the
 * file wrote it so saving writes it back. `references` holds one entry per alias in `value`, in
 * the order the format walks them, and `null` where the alias names a variable this document does
 * not have. `modes` holds the mode id of each mode key in `value`, in the same walk order.
 */
export interface VariableUnsupportedExpression {
  expression: 'UNSUPPORTED'
  /** The function name the file gives, such as `VAR_MODE_LOOKUP`. */
  function: string
  value: Record<string, unknown>
  references: (string | null)[]
  modes: string[]
}

/** The value of another variable, followed when the value is read. */
interface VariableAlias {
  aliasId: string
}

type PlainValue = string | number | boolean | Color
export type VariableValue = PlainValue | VariableAlias | VariableUnsupportedExpression

/** The mode a layer asks each collection for, by collection id. */
export type VariableModeMap = Record<string, string>

const FILL_SCOPES = ['ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL'] as const
const TYPE_SCOPES = [
  'FONT_FAMILY',
  'FONT_STYLE',
  'FONT_SIZE',
  'FONT_VARIATIONS',
  'LINE_HEIGHT',
  'LETTER_SPACING',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT'
] as const

/** Where Figma can be told to offer a variable, and nowhere else. */
export const VARIABLE_SCOPES = [
  'ALL_SCOPES',
  ...FILL_SCOPES,
  'STROKE',
  'EFFECT_COLOR',
  'WIDTH_HEIGHT',
  'GAP',
  'CORNER_RADIUS',
  'STROKE_FLOAT',
  'EFFECT_FLOAT',
  'OPACITY',
  'TRANSFORM',
  'TEXT_CONTENT',
  ...TYPE_SCOPES
] as const
export type VariableScope = (typeof VARIABLE_SCOPES)[number]

/** The languages Figma's Dev Mode shows a variable's code in. */
export const CODE_SYNTAX_PLATFORMS = ['WEB', 'ANDROID', 'iOS'] as const
export type CodeSyntaxPlatform = (typeof CODE_SYNTAX_PLATFORMS)[number]

/** Both are stored as pixels; `rem` only matters in the CSS that is written. */
const LENGTH_UNITS = ['px', 'rem'] as const
/** What follows a number variable in CSS. Other than for a length, the number is not converted. */
export const TOKEN_UNITS = ['none', ...LENGTH_UNITS, '%', 'ms', 's', 'deg'] as const
export type TokenUnit = (typeof TOKEN_UNITS)[number]

/** A mode's value that only CSS can say, such as a `clamp()`. */
export interface TokenExpression {
  css: string
  /** What the CSS came to in the canvas, for the layers that need a number. */
  resolved: number
}

/** What a library's copies keep of the asset that was published, to be matched with it later. */
interface Published {
  /** The asset's key. Files refer to it by this one from outside the library. */
  key?: string
  /** The version of the library, which references by key carry with it. */
  version?: string
}

export interface Variable extends Published {
  id: string
  type: VariableType
  name: string
  description: string
  collectionId: string
  /** By mode id. */
  valuesByMode: Record<string, VariableValue>
  /** By mode id too, for the values that are written in CSS. */
  expressions?: Record<string, TokenExpression>
  /** For a number; without one, the unit is inferred when it is written as CSS. */
  unit?: TokenUnit
  /** Without any, the variable is offered everywhere. */
  scopes?: VariableScope[]
  /**
   * What developers call the variable. For the web, `--x` or `var(--x)` names the CSS custom
   * property it is exported as, which is otherwise derived from its name.
   */
  codeSyntax?: Partial<Record<CodeSyntaxPlatform, string>>
  hiddenFromPublishing: boolean
  pluginData?: PluginDataEntry[]
}

export interface VariableCollectionMode {
  modeId: string
  name: string
  /**
   * When CSS uses the mode: under a selector such as `.compact`, or an at-rule such as `@media
   * (max-width: 640px)`. Without one, the collection's attribute decides.
   */
  condition?: string
  /** Where Figma lists the mode, as the file saved it; Figma orders a collection's modes by it. */
  sortPosition?: string
}

/** A collection with a published key is a copy of the library's: Figma lists it there. */
export interface VariableCollection extends Published {
  id: string
  name: string
  variableIds: string[]
  defaultModeId: string
  /** In Figma's order, where the first one is the default. */
  modes: VariableCollectionMode[]
  /**
   * The HTML attribute that chooses between modes without a condition, such as `data-theme`.
   * Without one, it is made from the collection's name.
   */
  modeAttribute?: string
  pluginData?: PluginDataEntry[]
}

/** Whether a collection is a library's copy, which takes no variables or modes of the file's. */
export function isLibraryCollection({ key }: Pick<VariableCollection, 'key'>): boolean {
  return Boolean(key)
}

/** Whether a stylesheet can select on an attribute of this name without escaping it. */
export function isModeAttributeName(name: string): boolean {
  return /^[a-z_][\w-]{0,99}$/i.test(name)
}
