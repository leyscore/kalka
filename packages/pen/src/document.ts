/** A `.pen` file as Pencil writes it: JSON, with a tree of nodes that name their own types. */
export interface PenDocument {
  variables?: Record<string, PenVariable>
  /** The choices each theme has, such as `Mode: ['Light', 'Dark']`. */
  themes?: Record<string, string[]>
  children: PenNode[]
  version: string
}

export interface PenVariable {
  type: 'color' | 'string' | 'number'
  /** One value, or one for each choice of a theme. */
  value: PenValue | PenThemedValue | PenThemedValue[]
}

export type PenValue = string | number

export interface PenThemedValue {
  value: PenValue
  theme?: PenTheme
}

/** The choice a node or a value makes in each theme it names. */
export type PenTheme = Record<string, string>

export type PenSide = 'top' | 'right' | 'bottom' | 'left'

export interface PenStroke extends Optional<string, 'fill' | 'join' | 'cap'> {
  /** The same on all sides, or each side's own. */
  thickness: number | Partial<Record<PenSide, number>>
  align: 'inside' | 'center' | 'outside'
}

export interface PenEffect extends Partial<Record<'blur' | 'spread', number>> {
  type: string
  shadowType?: string
  color?: string
  offset?: Record<'x' | 'y', number>
}

export type PenFill = string | { type: string; color: string; enabled?: boolean }

type Optional<Value, Names extends string> = Partial<Record<Names, Value>>

/**
 * A node of any type. Where a value can be text, it can be `$name`, a variable. Sizes can also
 * be `fill_container` or `fit_content`, with a number in parentheses to fall back on.
 */
export interface PenNode
  extends
    Optional<
      number,
      'x' | 'y' | 'opacity' | 'rotation' | 'fontSize' | 'lineHeight' | 'letterSpacing' | 'weight'
    >,
    Optional<PenValue, 'width' | 'height' | 'gap' | 'fontWeight'>,
    Optional<boolean, 'enabled' | 'clip' | 'flipX' | 'flipY' | 'reusable'>,
    Optional<
      string,
      | 'name'
      | 'layout'
      | 'justifyContent'
      | 'alignItems'
      | 'content'
      | 'fontFamily'
      | 'textAlign'
      | 'textAlignVertical'
      | 'textGrowth'
      | 'geometry'
      | 'iconFontName'
      | 'iconFontFamily'
      | 'model'
    > {
  type: string
  id: string
  children?: PenNode[]
  fill?: PenFill | PenFill[]
  stroke?: PenStroke
  effect?: PenEffect | PenEffect[]
  /** One radius, or one for each corner from the top left, clockwise. */
  cornerRadius?: PenValue | PenValue[]
  /** One value, two for the vertical and horizontal sides, or four from the top, clockwise. */
  padding?: PenValue | PenValue[]
  theme?: PenTheme
  slot?: string[]
  /** On a `ref`, the reusable node it shows. */
  ref?: string
  /** On a `ref`, what it changes in the nodes inside, by their IDs in the reusable node. */
  descendants?: Record<string, Partial<PenNode>>
}

function isDocument(value: unknown): value is PenDocument {
  return (
    typeof value === 'object' &&
    value !== null &&
    'children' in value &&
    Array.isArray(value.children)
  )
}

export function parsePenDocument(json: string): PenDocument {
  const document: unknown = JSON.parse(json)
  if (!isDocument(document)) throw new Error('Not a .pen document: it has no list of children')
  return document
}

/** Every node of a document that is written in its tree, parents first. */
export function* walkPenNodes(nodes: readonly PenNode[]): Generator<PenNode> {
  for (const node of nodes) {
    yield node
    if (node.children) yield* walkPenNodes(node.children)
  }
}
