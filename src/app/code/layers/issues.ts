import {
  isSystemIssue,
  issueDetail,
  ruleTitle,
  type DesignCheckMessages
} from '@/app/editor/design-check/format'
import type { DesignIssue } from '@/app/editor/design-check/issues'

import type { CodeSource } from '../source'

/** A design issue on a layer, shown on the code that produces the layer. */
export interface LayerIssue {
  nodeId: string
  severity: DesignIssue['severity']
  message: string
  /** Attribute names that carry the offending value, most specific first. */
  props: readonly string[]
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

/**
 * Errors and warnings as code issues, matching the canvas markers: suggestions stay in the
 * Check panel so the editor does not underline most of a generated document.
 */
export function codeLayerIssues(
  issues: readonly DesignIssue[],
  source: CodeSource,
  messages: DesignCheckMessages
): LayerIssue[] {
  if (source === 'html-css') return []
  const propsOf = source === 'tailwind-jsx' ? tailwindProps : designJSXProps
  return issues.flatMap((issue) => {
    const { nodeId, severity, ruleId } = issue
    if (severity === 'info') return []
    const title = ruleTitle(ruleId, messages, isSystemIssue(issue))
    const detail = issueDetail(issue, messages)
    const message = detail ? `${title} · ${detail}` : title
    return { nodeId, severity, message, props: propsOf(issue) }
  })
}
