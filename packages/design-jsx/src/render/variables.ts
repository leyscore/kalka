import type { SceneGraph } from '@kalka/scene-graph'

import type { Props } from '../fields'
import { isRecord } from '../validation'
import { isVariable, VariableIndex, type DesignVariable } from '../values/vars'

/** Variable IDs by the scene field they drive, such as `fills/0/color`. */
export type Bindings = Record<string, string>

interface ResolvedProps {
  props: Record<string, unknown>
  bindings: Bindings
}

const FILL = 'fills/0/color'
const STROKE = 'strokes/0/color'

/** Properties holding one color, in the order their variables claim a field: the last one keeps it. */
const COLOR_PROPS: ReadonlyArray<readonly [prop: string, field: string]> = [
  ['bg', FILL],
  ['fill', FILL],
  ['background', FILL],
  ['backgroundColor', FILL],
  ['color', FILL],
  ['stroke', STROKE],
  ['border', STROKE],
  ['borderColor', STROKE]
]
/** Those among them that are also CSS properties, read from `style`. */
const STYLED_COLORS = COLOR_PROPS.filter(([prop]) =>
  ['background', 'backgroundColor', 'color', 'borderColor'].includes(prop)
)

type ScalarProp = readonly [prop: string, ...fields: string[]]

const SCALAR_PROPS: readonly ScalarProp[] = [
  ['w', 'width'],
  ['h', 'height'],
  // Shorthands first, as the longhands after them take over their side.
  ['p', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'],
  ['px', 'paddingLeft', 'paddingRight'],
  ['py', 'paddingTop', 'paddingBottom'],
  ['pt', 'paddingTop'],
  ['pr', 'paddingRight'],
  ['pb', 'paddingBottom'],
  ['pl', 'paddingLeft'],
  ['rounded', 'cornerRadius'],
  ['roundedTL', 'topLeftRadius'],
  ['roundedTR', 'topRightRadius'],
  ['roundedBL', 'bottomLeftRadius'],
  ['roundedBR', 'bottomRightRadius'],
  ['strokeWidth', 'strokeWeight'],
  ['opacity', 'opacity']
]
const GRID_GAPS: readonly ScalarProp[] = [
  ['columnGap', 'gridColumnGap'],
  ['rowGap', 'gridRowGap'],
  ['gap', 'gridColumnGap', 'gridRowGap']
]
const STACK_GAP: ScalarProp = ['gap', 'itemSpacing']
const WRAPPED_GAPS: readonly ScalarProp[] = [STACK_GAP, ['rowGap', 'counterAxisSpacing']]

/** The properties a FLOAT variable can drive on an element with these props. */
function scalarProps(props: Props, isText: boolean): ScalarProp[] {
  const stackGaps = props.wrap ? WRAPPED_GAPS : [STACK_GAP]
  const scalars = [...SCALAR_PROPS, ...(props.grid ? GRID_GAPS : stackGaps)]
  if (isText) {
    scalars.push(
      [props.size === undefined ? 'fontSize' : 'size', 'fontSize'],
      ['lineHeight', 'lineHeight'],
      ['letterSpacing', 'letterSpacing']
    )
  }
  return scalars
}

/** Replaces the variables in props by their values, and says which fields they drive. */
export class VariableReader {
  private readonly index: VariableIndex

  constructor(private readonly graph: SceneGraph) {
    this.index = new VariableIndex(graph)
  }

  /** `parentId` decides the mode a number is read in: that of the frame the element goes in. */
  resolve(source: Props, isText: boolean, parentId: string): ResolvedProps {
    const props = { ...source }
    const bindings: Bindings = {}
    if (Array.isArray(props.fills)) {
      props.fills = props.fills.map((paint: unknown, index) =>
        isVariable(paint)
          ? (this.bindColor(paint, `fills/${index}/color`, bindings) ?? paint)
          : paint
      )
    }
    this.resolveColors(props, COLOR_PROPS, isText, bindings)
    if (isRecord(props.style)) {
      const style = { ...props.style }
      this.resolveColors(style, STYLED_COLORS, isText, bindings)
      props.style = style
    }
    this.resolveScalars(props, isText, parentId, bindings)
    if (isRecord(props.bind)) this.readBind(props.bind, bindings)
    return { props, bindings }
  }

  private resolveColors(
    props: Record<string, unknown>,
    names: typeof COLOR_PROPS,
    isText: boolean,
    bindings: Bindings
  ): void {
    for (const [name, field] of names) {
      const value = props[name]
      // Only text has a `color`; on other layers it is left as it is.
      if (!isVariable(value) || (name === 'color' && !isText)) continue
      props[name] = this.bindColor(value, field, bindings) ?? value
    }
  }

  /** Binds a field to a variable and returns the color to draw with, when one is known. */
  private bindColor(variable: DesignVariable, field: string, bindings: Bindings): unknown {
    const id = this.index.idOf(variable)
    if (id) bindings[field] = id
    const fallback = variable.value
    if (fallback !== undefined && typeof fallback !== 'number') return fallback
    return id ? this.graph.resolveColorVariable(id) : undefined
  }

  private resolveScalars(
    props: Record<string, unknown>,
    isText: boolean,
    parentId: string,
    bindings: Bindings
  ): void {
    const claimed = new Map<string, string>()
    for (const [name, ...fields] of scalarProps(props, isText)) {
      const value = props[name]
      if (value === undefined) continue
      // A plain number takes over a side from the shorthand's variable too.
      for (const field of fields) claimed.delete(field)
      if (!isVariable(value)) continue
      const { id, amount } = this.readNumber(value, name, parentId)
      props[name] = amount
      for (const field of fields) claimed.set(field, id)
    }
    for (const [field, id] of claimed) bindings[field] = id
  }

  private readNumber(
    reference: DesignVariable,
    prop: string,
    parentId: string
  ): { id: string; amount: number } {
    const id = this.index.idOf(reference)
    if (!id || this.graph.variables.get(id)?.type !== 'FLOAT')
      throw new Error(`Expected a FLOAT variable for ${prop}: ${reference.name}`)
    const amount = this.graph.resolveNumberVariableForNode(parentId, id) ?? reference.value
    if (typeof amount !== 'number' || !Number.isFinite(amount))
      throw new Error(`Cannot resolve numeric variable for ${prop}: ${reference.name}`)
    return { id, amount }
  }

  private readBind(bind: Props, bindings: Bindings): void {
    for (const [field, target] of Object.entries(bind)) {
      const id = isVariable(target) ? this.index.idOf(target) : target
      if (typeof id === 'string') bindings[field] = id
    }
  }
}
