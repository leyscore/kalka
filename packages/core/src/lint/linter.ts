import type { NodeType, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { ComponentCatalog } from './components'
import { PageLint } from './page'
import { layersIn, Place } from './place'
import { presets } from './presets'
import { lintResult } from './result'
import { allRules } from './rules'
import { DesignSystem } from './system'
import type {
  LintConfig,
  LintMessage,
  LintResult,
  Rule,
  RuleOptions,
  RuleSettings,
  Severity
} from './types'

export interface LinterOptions {
  config?: LintConfig
  preset?: string
  /** Runs only these, in this order, with the settings the preset and the config give them. */
  rules?: string[]
}

interface ActiveRule {
  rule: Rule
  severity: Exclude<Severity, 'off'>
  options: RuleOptions
}

const NO_FINDINGS: readonly LintMessage[] = []

function presetSettings(name: string): RuleSettings {
  if (!Object.hasOwn(presets, name)) throw new Error(`Unknown lint preset "${name}"`)
  return presets[name].rules
}

function activeRules({ config, preset, rules }: LinterOptions): ActiveRule[] {
  const bases = [preset ?? [], config?.extends ?? []].flat()
  const settings: RuleSettings = Object.assign({}, ...bases.map(presetSettings), config?.rules)
  const active: ActiveRule[] = []
  for (const id of new Set(rules ?? Object.keys(settings))) {
    const setting = Object.hasOwn(settings, id) ? settings[id] : 'off'
    const { severity, options = {} } = typeof setting === 'string' ? { severity: setting } : setting
    // Settings may still turn off a rule that no longer exists; asking to run one is a mistake.
    if (!Object.hasOwn(allRules, id) && (rules || severity !== 'off'))
      throw new Error(`Unknown lint rule "${id}"`)
    if (severity === 'off') continue
    active.push({ rule: allRules[id], severity, options })
  }
  return active
}

/** Runs a set of rules over a document's layers, in one walk that asks them all at each layer. */
export class Linter {
  private readonly active: readonly ActiveRule[]
  private readonly activeByType = new Map<NodeType, readonly ActiveRule[]>()

  constructor(options: LinterOptions = {}) {
    this.active = activeRules(options)
  }

  /** Checks the given layers with what is inside them, or every page. */
  lintGraph(graph: SceneGraph, rootIds: readonly string[] = []): LintResult {
    const roots = rootIds.length > 0 ? rootIds : graph.getPages().map((page) => page.id)
    const system = new DesignSystem(graph, this.listComponents(graph))
    const messages: LintMessage[] = []
    for (const id of roots) {
      const root = graph.getNode(id)
      if (root)
        this.walk(graph, system, root, null, (_layer, found) => {
          for (const message of found) messages.push(message)
        })
    }
    return lintResult(messages)
  }

  /** Checks one page and keeps its findings, so the next check looks only at what edits touch. */
  lintPage(graph: SceneGraph, pageId: string): PageLint {
    return new PageLint(this, graph, pageId)
  }

  /** The document's components, if a rule reads them. */
  listComponents(graph: SceneGraph): ComponentCatalog | null {
    return this.active.some(({ rule }) => rule.readsComponents) ? new ComponentCatalog(graph) : null
  }

  /**
   * Reports what the rules find on `layer` and on each layer inside it, parents first, including
   * layers with nothing to report. The inside of an instance is left out: it repeats its
   * component, where an issue is reported and fixed once.
   */
  walk(
    graph: SceneGraph,
    system: DesignSystem,
    layer: SceneNode,
    place: Place | null,
    report: (layer: SceneNode, found: readonly LintMessage[]) => void
  ): void {
    report(layer, this.lintLayer(system, layer, place))
    if (layer.type === 'INSTANCE' || layer.childIds.length === 0) return
    const inside = new Place(graph, layer, place)
    for (const inner of layersIn(graph, layer)) this.walk(graph, system, inner, inside, report)
  }

  /** What the rules find on one layer. */
  lintLayer(system: DesignSystem, layer: SceneNode, place: Place | null): readonly LintMessage[] {
    let messages: LintMessage[] | undefined
    for (const { rule, severity, options } of this.rulesFor(layer.type)) {
      const result = rule.check(layer, place, system, options)
      if (!result) continue
      const findings = Array.isArray(result) ? result : [result]
      for (const { message, suggest, data, fix, suggestions } of findings) {
        messages ??= []
        messages.push({
          ruleId: rule.meta.id,
          severity,
          message,
          nodeId: layer.id,
          nodeName: layer.name,
          nodePath: place ? place.pathTo(layer) : [layer.name],
          suggest,
          data,
          fix,
          suggestions
        })
      }
    }
    return messages ?? NO_FINDINGS
  }

  private rulesFor(type: NodeType): readonly ActiveRule[] {
    let rules = this.activeByType.get(type)
    if (!rules) {
      rules = this.active.filter(({ rule }) => !rule.types || rule.types.includes(type))
      this.activeByType.set(type, rules)
    }
    return rules
  }
}

export function createLinter(options?: LinterOptions): Linter {
  return new Linter(options)
}
