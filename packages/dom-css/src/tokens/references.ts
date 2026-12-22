import type { Color, SceneGraph, SceneNode, Variable, VariableValue } from '@kalka/scene-graph'

import type { DesignElement } from '../types'
import { aliasTarget } from './literals'
import { modeSwitch } from './modes'
import { collectionVariables, variableCSSNames, variableNamespace } from './names'
import { variableUnit } from './values'

/** Which mode CSS puts an element in, by collection id. */
export type CSSModes = ReadonlyMap<string, string>

/** The fields the export writes as a CSS length, so that only a token with a length fits them. */
const LENGTH_FIELDS: ReadonlySet<string> = new Set(
  [
    ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'],
    ['cornerRadius', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'],
    ['strokeWeight', 'borderTopWeight', 'borderRightWeight', 'borderBottomWeight'],
    ['borderLeftWeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
    ['itemSpacing', 'counterAxisSpacing', 'gridRowGap', 'gridColumnGap'],
    ['fontSize', 'letterSpacing', 'lineHeight']
  ].flat()
)

/** Half a step of an 8-bit channel: what rounding can move a color a paint copied from a token. */
const COLOR_ROUNDING = 1 / 512

const looksLike = (drawn: Color, token: Color) =>
  Math.max(
    Math.abs(drawn.r - token.r),
    Math.abs(drawn.g - token.g),
    Math.abs(drawn.b - token.b),
    Math.abs(drawn.a - token.a)
  ) <= COLOR_ROUNDING

/** The solid color drawn by the paint a `fills/0/color` or `strokes/1/color` binding is about. */
function paintedColor(node: SceneNode, binding: string): Color | undefined {
  const [list, index] = binding.split('/')
  if (list !== 'fills' && list !== 'strokes') return undefined
  const paint = node[list].at(Number(index))
  if (!paint?.visible || paint.type !== 'SOLID') return undefined
  return { ...paint.color, a: paint.opacity }
}

/** What a token comes down to once its aliases are followed. */
interface ResolvedToken {
  /** The token and the aliases gone through, the last one holding the value. */
  chain: Variable[]
  value: VariableValue | undefined
  /** Whether the last one is written as an expression of the document's author. */
  authored: boolean
}

/**
 * Whether the value a bound field draws is the one its token has in CSS. A length needs a token in
 * a length unit and opacity a plain number. An authored expression is trusted to have the right
 * unit, whichever the document stores its value in.
 */
function matchesDrawn(node: SceneNode, field: string, token: ResolvedToken): boolean {
  const { value, authored } = token
  if (field.endsWith('/color')) {
    const drawn = paintedColor(node, field)
    return !!drawn && typeof value === 'object' && 'r' in value && looksLike(drawn, value)
  }
  const drawn: unknown = Reflect.get(node, field)
  if (typeof drawn !== 'number' || typeof value !== 'number') return false
  // Files store single-precision numbers, so 0.1 comes back a little off.
  if (Math.fround(drawn) !== Math.fround(value)) return false
  const isLength = LENGTH_FIELDS.has(field)
  if (!isLength && field !== 'opacity') return false
  if (authored) return true
  const holder = token.chain.at(-1)
  const unit = holder ? variableUnit(holder) : 'none'
  return isLength ? unit === 'px' || unit === 'rem' : unit === 'none'
}

/**
 * The design tokens of a document as an export refers to them. A field bound to a variable is
 * written `var(--name)` where that gives what the canvas shows, and as a plain value elsewhere:
 * a reference that resolves in another mode, or in another unit, would change the design.
 */
export class DesignTokens {
  /** Every variable's custom property, dashes removed. */
  readonly names: ReadonlyMap<string, string>
  /** Where CSS starts from, before any element switches modes. */
  readonly defaultModes: CSSModes
  readonly #graph: SceneGraph
  /** The variables referred to so far, along with those their aliases go through. */
  readonly #used = new Set<string>()

  constructor(graph: SceneGraph) {
    const collections = [...graph.variableCollections.values()]
    this.defaultModes = new Map(collections.map((it) => [it.id, it.defaultModeId]))
    this.names = variableCSSNames(collectionVariables(graph))
    this.#graph = graph
  }

  /**
   * What to write on an element so its tokens resolve as on the canvas, and the modes in force
   * inside it. The top element, around which there are none, takes the modes active in the editor;
   * one below only switches where its layer does. A mode under a condition of its own, or a return to the
   * default one, has no attribute to write, so those leave the modes as they were.
   */
  enter(
    node: SceneNode,
    around: CSSModes | null
  ): { attrs: DesignElement['attrs']; modes: CSSModes } {
    const modes = new Map(around ?? this.defaultModes)
    const attrs: DesignElement['attrs'] = {}
    for (const collection of this.#graph.variableCollections.values()) {
      if (around && !node.variableModes[collection.id]) continue
      const drawnIn = this.#graph.getNodeVariableModeId(node.id, collection.id)
      if (drawnIn === collection.defaultModeId || drawnIn === modes.get(collection.id)) continue
      const mode = collection.modes.find(({ modeId }) => modeId === drawnIn)
      if (!mode || mode.condition) continue
      const { attribute, value } = modeSwitch(collection, mode)
      attrs[attribute] = value
      modes.set(collection.id, drawnIn)
    }
    return { attrs, modes }
  }

  /** The `var()` for a bound field, or undefined for one to write as the value it draws. */
  reference(node: SceneNode, field: string, modes: CSSModes): string | undefined {
    const bound = node.boundVariables[field]
    const variable = bound ? this.#graph.variables.get(bound) : undefined
    const name = variable && this.names.get(variable.id)
    if (!name) return undefined
    const token = this.#resolve(variable, node, modes)
    if (!token || !matchesDrawn(node, field, token)) return undefined
    for (const { id } of token.chain) this.#used.add(id)
    return `var(--${name})`
  }

  /**
   * Follows aliases down to a value, or to an expression, where the stylesheet stops too. Gives
   * nothing for a loop, a missing variable, or a step the canvas and CSS take in different modes.
   */
  #resolve(start: Variable, node: SceneNode, modes: CSSModes): ResolvedToken | undefined {
    const chain: Variable[] = []
    for (let next: Variable | undefined = start; next && !chain.includes(next);) {
      const variable: Variable = next
      chain.push(variable)
      const collection = this.#graph.variableCollections.get(variable.collectionId)
      const drawnIn = this.#graph.getNodeVariableModeId(node.id, variable.collectionId)
      if (drawnIn !== (modes.get(variable.collectionId) ?? collection?.defaultModeId))
        return undefined
      const value =
        variable.valuesByMode[drawnIn] ??
        (collection && variable.valuesByMode[collection.defaultModeId])
      const authored = variable.expressions?.[drawnIn] !== undefined
      const target = authored ? undefined : aliasTarget(value)
      if (target === undefined) return { chain, value, authored }
      next = this.#graph.variables.get(target)
    }
    return undefined
  }

  /**
   * The variables the output needs declared. A mode may alias something else than the mode drawn
   * here, and its block declares that too, so this takes the aliases of every mode.
   */
  stylesheetVariables(): Set<string> {
    // A Set visits what is added to it on the way, so this walks the aliases of aliases as well.
    const needed = new Set(this.#used)
    for (const id of needed) {
      const values = Object.values(this.#graph.variables.get(id)?.valuesByMode ?? {})
      for (const target of values.map(aliasTarget)) if (target !== undefined) needed.add(target)
    }
    return needed
  }

  /** The custom properties Tailwind finds in `@theme` and can name utilities after. */
  themeVariables(): string[] {
    const themed: string[] = []
    for (const [id, name] of this.names) {
      const variable = this.#graph.variables.get(id)
      if (variable && variableNamespace(variable) !== undefined) themed.push(`--${name}`)
    }
    return themed
  }
}
