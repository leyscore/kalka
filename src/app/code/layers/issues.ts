import type { DesignIssue } from '@/app/editor/design-check/issue'
import {
  isSystemIssue,
  issueDetail,
  ruleText,
  type DesignCheckMessages
} from '@/app/editor/design-check/rules'

import type { CodeSource } from '../source'

/** What the design check found wrong with a layer, as the code editor underlines it. */
export interface LayerIssue extends Pick<DesignIssue, 'nodeId' | 'severity'> {
  /** The attributes to look for the cause in; the first one written is underlined. */
  props: readonly string[]
  message: string
}

/** The Design JSX properties that hold what each rule is about. */
const RULE_PROPS = new Map([
  ['color-contrast', ['color']],
  ['min-text-size', ['size']],
  ['touch-target-size', ['w', 'h']],
  ['consistent-radius', ['rounded']],
  ['effect-style-required', ['shadow', 'blur']]
])
/** The spacing rule names the layer's field instead. */
const SPACING_PROPS = new Map([
  ['itemSpacing', ['gap']],
  ['paddingTop', ['pt', 'py', 'p']],
  ['paddingRight', ['pr', 'px', 'p']],
  ['paddingBottom', ['pb', 'py', 'p']],
  ['paddingLeft', ['pl', 'px', 'p']]
])

function designJSXProps({ ruleId, data }: DesignIssue): readonly string[] {
  if (ruleId === 'no-hardcoded-colors')
    return data?.paint === 'stroke' ? ['stroke'] : ['bg', 'color']
  if (ruleId === 'consistent-spacing') return SPACING_PROPS.get(String(data?.property)) ?? []
  return RULE_PROPS.get(ruleId) ?? []
}

/** Tailwind carries every visual value in `className`; names come from `data-name`. */
function tailwindProps({ ruleId }: DesignIssue): readonly string[] {
  return ruleId === 'no-default-names' ? ['data-name'] : ['className']
}

/** The attributes of each JSX source to look for an issue in. HTML has no layer links to use. */
const PROPS_BY_SOURCE = {
  'design-jsx': designJSXProps,
  'tailwind-jsx': tailwindProps,
  'html-css': null
} satisfies Record<CodeSource, unknown>

function describeIssue(issue: DesignIssue, messages: DesignCheckMessages): string {
  const { title } = ruleText(issue.ruleId, messages, isSystemIssue(issue))
  const detail = issueDetail(issue, messages)
  return detail ? `${title} · ${detail}` : title
}

/**
 * The issues to underline in code: those the canvas marks too. Suggestions show in the Check panel
 * only, as nearly every generated document has some.
 */
export function codeLayerIssues(
  found: readonly DesignIssue[],
  source: CodeSource,
  messages: DesignCheckMessages
): LayerIssue[] {
  const props = PROPS_BY_SOURCE[source]
  if (!props) return []
  return found
    .filter(({ severity }) => severity !== 'info')
    .map((issue) => ({
      nodeId: issue.nodeId,
      severity: issue.severity,
      props: props(issue),
      message: describeIssue(issue, messages)
    }))
}
