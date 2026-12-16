import type { Color } from '@kalka/scene-graph'

export type Severity = 'error' | 'warning' | 'info' | 'off'

export type Category =
  | 'layout'
  | 'accessibility'
  | 'naming'
  | 'structure'
  | 'components'
  | 'design-tokens'
  | 'typography'

export interface RuleMeta {
  id: string
  severity: Severity
  category: Category
  description: string
}

/** Structured values behind a message, so interfaces can present it without parsing text. */
export type LintMessageData = Readonly<Record<string, string | number>>

/** Numeric layer properties a lint fix may set. */
export type LintFixProperty =
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'cornerRadius'
  | 'itemSpacing'
  | 'paddingTop'
  | 'paddingRight'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'fontSize'
  | 'letterSpacing'
  | 'lineHeight'

/**
 * A change that resolves a finding on the reported layer, kept as data so any interface can
 * preview, apply or serialize it.
 */
export type LintFix =
  /**
   * Binds a field to a variable. A numeric field bound to a variable of another value takes the
   * variable's `value`, which changes the design, so such a fix is only offered as a suggestion.
   */
  | {
      kind: 'bind-variable'
      path: string
      variableId: string
      variableName: string
      value?: number
    }
  /** Replaces a copy of a component's element with an instance that looks the same. */
  | { kind: 'use-component'; componentId: string; componentName: string }
  | { kind: 'set'; changes: Readonly<Partial<Record<LintFixProperty, number>>> }
  /** Turns a group into a frame in place, keeping its children, bounds and look. */
  | { kind: 'convert-to-frame' }
  /** Deletes the layer with its children. */
  | { kind: 'delete' }

export interface LintMessage {
  ruleId: string
  severity: Exclude<Severity, 'off'>
  message: string
  nodeId: string
  nodeName: string
  nodePath: string[]
  suggest?: string
  data?: LintMessageData
  /** Keeps the design's intent, so it can be applied in bulk without review. */
  fix?: LintFix
  /** Changes the design's values; offered one finding at a time. */
  suggestions?: LintFix[]
}

export interface LintResult {
  messages: LintMessage[]
  errorCount: number
  warningCount: number
  infoCount: number
}

export interface LintConfig {
  extends?: string | string[]
  rules: Record<string, Severity | { severity: Severity; options?: Record<string, unknown> }>
}

export interface LintNode {
  id: string
  name: string
  type: string
  width: number
  height: number
  x: number
  y: number
  rotation: number
  visible: boolean
  locked: boolean
  layoutMode: string
  layoutPositioning: 'AUTO' | 'ABSOLUTE'
  layoutGrow: number
  layoutAlignSelf: string
  primaryAxisSizing: string
  counterAxisSizing: string
  textAutoResize: string
  itemSpacing: number
  paddingTop: number
  paddingRight: number
  paddingBottom: number
  paddingLeft: number
  cornerRadius: number
  childIds: string[]
  componentId?: string
  text: string
  fontSize: number
  fontWeight: number
  /** In px. */
  letterSpacing: number
  /** In px; `null` is the font's own line height. */
  lineHeight: number | null
  textCase: 'ORIGINAL' | 'UPPER' | 'LOWER' | 'TITLE'
  /** The HTML element the layer exports as, such as `img` or `h1`. */
  tag: string
  /** Where an image layer that carries no image fill was loaded from. */
  imageSource?: string
  styleRunCount: number
  boundVariables: Record<string, string>
  /**
   * What makes the layer a copy of a component's element, for frames when the document has
   * components; see `componentSignature`.
   */
  signature?: string
  /** The shared effect style the layer's effects come from. */
  effectStyleId?: string
  fills: Array<{
    type: string
    visible: boolean
    opacity: number
    color?: { r: number; g: number; b: number }
  }>
  strokes: Array<{
    visible: boolean
    opacity: number
    color?: { r: number; g: number; b: number }
  }>
  effects: Array<{
    type: string
    visible: boolean
    radius: number
    color?: Color
  }>
  parent?: LintNode
}

/** A number variable of the document's design system, with its value in the default mode. */
export interface SystemNumber {
  id: string
  name: string
  value: number
}

/** A local component, by what its copies look like. */
export interface SystemComponent {
  id: string
  name: string
  signature: string
}

/** The document's variables, which decide whether a rule suggesting a binding is actionable. */
export interface LintVariables {
  /** Number of local variables by type; a rule suggesting a binding needs a candidate to bind. */
  counts: Readonly<Record<'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN', number>>
  /** Color variables by their resolved `#RRGGBB` value, for suggesting an exact match. */
  colorsByHex: ReadonlyMap<string, { id: string; name: string }>
  /**
   * The system's number variables by what they are for, from their scopes or, without scopes,
   * their names. Empty or missing lists mean the document has no system for that kind of value;
   * contexts built by hand, as rule tests do, may leave them out.
   */
  numbers?: Readonly<Record<'spacing' | 'radius' | 'fontSize', readonly SystemNumber[]>>
  /** Local components, when a rule that finds detached copies is on. */
  components?: readonly SystemComponent[]
}

export interface RuleContext {
  variables: LintVariables
  report(issue: {
    node: LintNode
    message: string
    suggest?: string
    data?: LintMessageData
    fix?: LintFix
    suggestions?: LintFix[]
  }): void
  getConfig(): unknown
  getParent(node: LintNode): LintNode | null
  getChildren(node: LintNode): LintNode[]
}

export interface Rule {
  meta: RuleMeta
  match?: string[]
  check(node: LintNode, context: RuleContext): void
}
