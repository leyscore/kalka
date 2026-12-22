import type { LintFix, LintFixRequest } from '@kalka/core/lint'

import { formatNumber } from '@/app/i18n/number'

import { GEOMETRY_LETTERS, shortVariableName } from './facts'
import type { DesignIssue } from './issue'
import type { DesignCheckMessages } from './rules'

/** The radius Figma gives a pill, whatever the size of the layer. */
const PILL_RADIUS = 9999

/** The fix a row offers with one click. */
export interface IssueAction {
  request: LintFixRequest
  label: string
  kind: LintFix['kind']
}

type FixOf<Kind extends LintFix['kind']> = Extract<LintFix, { kind: Kind }>

function bindingLabel(fix: FixOf<'bind-variable'>, messages: DesignCheckMessages): string {
  const { variableName, value = PILL_RADIUS } = fix
  if (value >= PILL_RADIUS) return messages.bindVariable({ variable: variableName })
  // The layer takes a value it does not have yet, so the label tells which.
  const variable = `${shortVariableName(variableName)} (${formatNumber(value)} px)`
  return messages.useVariable({ variable })
}

function changeLabel({ changes }: FixOf<'set'>, messages: DesignCheckMessages): string {
  const [change, ...others] = Object.entries(changes)
  // A place or a size only ever changes to land on whole pixels, as do several fields at once.
  if (!change || others.length > 0 || GEOMETRY_LETTERS.has(change[0]))
    return messages.fixRoundPixels
  const [field, value] = change
  return field === 'cornerRadius' && value === PILL_RADIUS
    ? messages.fixFullRadius
    : messages.fixUseValue({ value: `${formatNumber(value)} px` })
}

function fixLabel(fix: LintFix, messages: DesignCheckMessages): string {
  switch (fix.kind) {
    case 'bind-variable':
      return bindingLabel(fix, messages)
    case 'set':
      return changeLabel(fix, messages)
    case 'use-component':
      return messages.useComponent({ component: fix.componentName })
    case 'convert-to-frame':
      return messages.fixConvertToFrame
    case 'delete':
      return messages.fixDeleteLayer
  }
}

/** The fix that is safe to apply, or else the first that the rule suggests. */
export function issueAction(
  { nodeId, fix, suggestions }: DesignIssue,
  messages: DesignCheckMessages
): IssueAction | null {
  const offered = fix ?? suggestions?.[0]
  if (!offered) return null
  const { kind } = offered
  return { kind, label: fixLabel(offered, messages), request: { nodeId, fix: offered } }
}
