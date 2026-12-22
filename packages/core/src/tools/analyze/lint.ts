import { sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'
import {
  allRules,
  applyLintFixes,
  createLinter,
  graphFixTarget,
  presets,
  safeFixes,
  type LintFixRequest,
  type LintMessage,
  type LintResult
} from '#core/lint'
import { flag, oneOf } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

import { analysisLimitInput } from './input'

const lintScopeInput = {
  ids: v.optional(
    v.pipe(
      v.array(v.string()),
      v.description('Layers to check, with their descendants (default: the current page)')
    )
  ),
  preset: v.optional(
    oneOf(
      Object.keys(presets),
      'Rule preset: recommended (default), strict, or accessibility (contrast, touch targets, text size)'
    ),
    'recommended'
  ),
  rules: v.optional(
    v.pipe(
      v.array(v.picklist(Object.keys(allRules))),
      v.description('Check only these rules of the preset')
    )
  )
}

type LintScope = v.InferOutput<v.ObjectSchema<typeof lintScopeInput, undefined>>

function check(figma: FigmaAPI, { ids, preset, rules }: LintScope): LintResult {
  const roots = ids?.length ? ids : [figma.currentPage.id]
  return createLinter({ preset, rules }).lintGraph(figma.graph, roots)
}

const counts = ({ errorCount, warningCount, infoCount }: LintResult) => ({
  errors: errorCount,
  warnings: warningCount,
  info: infoCount
})

/** A finding under the names tools use, its layer spelled out so the agent need not look it up. */
const finding = ({ ruleId, nodeId, nodeName, nodePath, ...message }: LintMessage) => ({
  rule: ruleId,
  severity: message.severity,
  message: message.message,
  node_id: nodeId,
  node_name: nodeName,
  path: nodePath.join(' / '),
  suggest: message.suggest,
  fix: message.fix,
  suggestions: message.suggestions
})

const SEVERITIES: LintMessage['severity'][] = ['error', 'warning', 'info']

export const lint = defineTool({
  name: 'lint',
  description:
    'Check the design for accessibility and consistency issues: low text contrast, small touch targets and text, ' +
    'off-scale spacing and radius, colors that match a variable but are not bound, and structure hygiene. ' +
    'Findings are sorted by severity. A `fix` is safe to apply with lint_fix; `suggestions` change values and need judgment.',
  execution: RUN.read,
  input: v.strictObject({ ...lintScopeInput, limit: analysisLimitInput }),
  execute(figma, { limit, ...scope }) {
    const result = check(figma, scope)
    const found = sortBy(result.messages, [({ severity }) => SEVERITIES.indexOf(severity)])
    return {
      ...counts(result),
      fixable: safeFixes(result.messages).length,
      issues: found.slice(0, limit).map(finding),
      ...(found.length > limit && { truncated: found.length - limit })
    }
  }
})

export const lintFix = defineTool({
  name: 'lint_fix',
  description:
    'Apply lint fixes: bind colors to the variable they match and round geometry to whole pixels. ' +
    'With suggestions: true, also apply each finding’s first suggestion (snap radius and spacing to the scale, ' +
    'raise text to the minimum size, convert groups to frames, delete hidden layers). ' +
    'Returns what was applied and what remains.',
  execution: RUN.edit,
  input: v.strictObject({
    ...lintScopeInput,
    suggestions: v.optional(flag('Also apply the first suggestion of each finding'), false)
  }),
  execute(figma, { suggestions, ...scope }) {
    const fixes = check(figma, scope).messages.flatMap((message): LintFixRequest[] => {
      const fix = message.fix ?? (suggestions ? message.suggestions?.[0] : undefined)
      return fix ? [{ nodeId: message.nodeId, fix }] : []
    })
    const applied = applyLintFixes(graphFixTarget(figma.graph), fixes)
    return { applied, remaining: counts(check(figma, scope)) }
  }
})
