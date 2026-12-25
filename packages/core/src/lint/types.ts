import type { NodeType, SceneNode } from '@kalka/scene-graph'

import type { Place } from './place'
import type { DesignSystem } from './system'

export type Severity = 'error' | 'warning' | 'info' | 'off'

export type Category =
  | 'accessibility'
  | 'components'
  | 'design-tokens'
  | 'layout'
  | 'naming'
  | 'structure'
  | 'typography'

/** The numbers and names in a message, for interfaces that word it their own way. */
export type LintMessageData = Readonly<Record<string, string | number>>

/** The numbers a fix can change on a layer. */
export type LintFixProperty = Extract<
  keyof SceneNode,
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'cornerRadius'
  | 'itemSpacing'
  | `padding${'Top' | 'Right' | 'Bottom' | 'Left'}`
  | 'fontSize'
  | 'letterSpacing'
  | 'lineHeight'
>

/** Binds a field to a variable, setting it to `value` first where the variable's differs. */
export interface BindVariableFix {
  kind: 'bind-variable'
  path: string
  variableId: string
  variableName: string
  /** Present when binding changes the design, which only a suggestion may do. */
  value?: number
}

/** Puts an instance that looks the same where a copy of a component's element is. */
export interface UseComponentFix {
  kind: 'use-component'
  componentId: string
  componentName: string
}

export interface SetFix {
  kind: 'set'
  changes: Readonly<Partial<Record<LintFixProperty, number>>>
}

/** Puts what a layer holds in another order, which is also the order they are drawn in. */
export interface ReorderFix {
  kind: 'reorder'
  childIds: readonly string[]
}

/**
 * A change to the reported layer that resolves a finding, as data any interface can preview,
 * apply or serialize. `convert-to-frame` turns a group into a frame in place, and `delete`
 * removes the layer with what is inside it.
 */
export type LintFix =
  | BindVariableFix
  | UseComponentFix
  | SetFix
  | ReorderFix
  | { kind: 'convert-to-frame' }
  | { kind: 'delete' }

/** What a rule has to say about a layer. */
export interface Finding {
  message: string
  suggest?: string
  data?: LintMessageData
  /** A change that looks right without a second opinion. */
  fix?: LintFix
  /** Changes to choose from, as each one alters the design. */
  suggestions?: LintFix[]
}

/** A finding with the layer it is about and the rule that made it. */
export interface LintMessage extends Finding {
  ruleId: string
  severity: Exclude<Severity, 'off'>
  nodeId: string
  nodeName: string
  /** Names from the checked root down to the layer. */
  nodePath: string[]
}

export interface LintResult {
  messages: LintMessage[]
  errorCount: number
  warningCount: number
  infoCount: number
}

export type RuleOptions = Readonly<Record<string, unknown>>
export type RuleSetting = Severity | { severity: Severity; options?: RuleOptions }
export type RuleSettings = Record<string, RuleSetting>

export interface LintConfig {
  extends?: string | string[]
  rules: RuleSettings
}

/**
 * One design check. Rules read the document's own layers, never copies, and must not write to
 * them. `place` is where the layer sits, or null for the root of the check.
 */
export interface Rule {
  meta: { id: string; category: Category; description: string }
  /** How serious a finding is in the Recommended preset. */
  severity: Exclude<Severity, 'off'>
  /** Options that a preset gives the rule in place of its own. */
  presetOptions?: { recommended?: RuleOptions; strict?: RuleOptions }
  /** The layer types the rule is about; without it, every layer. */
  types?: readonly NodeType[]
  /** Set when the rule reads the document's components, which are listed only for such rules. */
  readsComponents?: true
  check(
    layer: SceneNode,
    place: Place | null,
    system: DesignSystem,
    options: RuleOptions
  ): Finding | Finding[] | null
}
