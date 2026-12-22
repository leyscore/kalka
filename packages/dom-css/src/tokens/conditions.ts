// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { parse, type CssNodePlain as CSSNodePlain, type FeaturePlain } from 'css-tree'

/** The right-hand side of a feature test: a word (`dark`) or a number with its unit (`640px`). */
export type FeatureValue =
  | { type: 'keyword'; name: string }
  | { type: 'dimension'; value: number; unit: string }

const CONDITION_RULES = ['media', 'container'] as const

/** One tested feature and the at-rule testing it, such as `@media (max-width: 640px)`. */
export interface FeatureCondition {
  rule: (typeof CONDITION_RULES)[number]
  /** In lowercase, as in `max-width`. */
  feature: string
  value: FeatureValue
}

/** Parses strictly: css-tree recovers from mistakes by default, which would hide a bad condition. */
function strictSheet(css: string): CSSNodePlain | undefined {
  const mistakes: Error[] = []
  const onParseError = (mistake: Error) => mistakes.push(mistake)
  const sheet = parse(css, { list: false, positions: false, onParseError })
  return mistakes.length > 0 ? undefined : sheet
}

/** Unwraps the lists and queries a prelude nests a feature in while each holds nothing else. */
function loneFeature(prelude: CSSNodePlain | undefined): FeaturePlain | undefined {
  let node = prelude
  while (node && node.type !== 'Feature') {
    if (node.type === 'MediaQuery') {
      const bare = !node.modifier && !node.mediaType
      node = bare ? (node.condition ?? undefined) : undefined
    } else if (
      node.type === 'AtrulePrelude' ||
      node.type === 'MediaQueryList' ||
      node.type === 'Condition'
    ) {
      node = node.children.length === 1 ? node.children[0] : undefined
    } else {
      node = undefined
    }
  }
  return node
}

function readValue(written: FeaturePlain['value']): FeatureValue | undefined {
  switch (written?.type) {
    case 'Identifier':
      return { type: 'keyword', name: written.name.toLowerCase() }
    case 'Dimension': {
      const amount = Number.parseFloat(written.value)
      const unit = written.unit.toLowerCase()
      return Number.isFinite(amount) ? { type: 'dimension', value: amount, unit } : undefined
    }
    default:
      return undefined
  }
}

/**
 * The single feature a mode's condition tests. css-tree reads it, so case, comments and spacing
 * make no difference. Everything richer than one `@media` or unnamed `@container` test gives
 * undefined: selectors, media types, `and` lists.
 */
export function parseFeatureCondition(css: string): FeatureCondition | undefined {
  const sheet = strictSheet(`${css}{}`)
  if (sheet?.type !== 'StyleSheet' || sheet.children.length !== 1) return undefined
  const [atRule] = sheet.children
  if (atRule.type !== 'Atrule') return undefined
  const rule = CONDITION_RULES.find((name) => name === atRule.name.toLowerCase())
  const feature = rule && loneFeature(atRule.prelude ?? undefined)
  const value = readValue(feature?.value ?? null)
  if (!rule || !feature || !value) return undefined
  return { rule, feature: feature.name.toLowerCase(), value }
}

/** Prints a condition the way token stylesheets do. */
export function featureConditionCSS(condition: FeatureCondition): string {
  const { value } = condition
  const tested = value.type === 'dimension' ? `${value.value}${value.unit}` : value.name
  return `@${condition.rule} (${condition.feature}: ${tested})`
}
