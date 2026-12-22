import { sortBy } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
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

const ruleNames = v.array(v.picklist(Object.keys(allRules)))

/** Which layers to check, and against what. */
const lintScopeInput = {
  preset: v.optional(
    oneOf(
      Object.keys(presets),
      'Set of rules: recommended, strict, or accessibility for contrast, touch targets and text size only (default: recommended)'
    ),
    'recommended'
  ),
  rules: v.optional(v.pipe(ruleNames, v.description('Keep only these rules of the set'))),
  ids: v.optional(
    v.pipe(
      v.array(v.string()),
      v.description('Check these layers and all inside them (default: the current page)')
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
  node_id: nodeId,
  node_name: nodeName,
  path: nodePath.join(' / '),
  rule: ruleId,
  ...pick(message, ['severity', 'message', 'suggest', 'fix', 'suggestions'])
})

const SEVERITIES: LintMessage['severity'][] = ['error', 'warning', 'info']

export const lint = defineTool({
  name: 'lint',
  description:
    'Review a design against its rules, most severe findings first: text that is hard to read or too small, ' +
    'touch targets too small to hit, spacing and radii off the scale, colors written out where a variable has them, ' +
    'and untidy structure. lint_fix can apply a `fix` safely; `suggestions` alter the look, so judge them first.',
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
    'Repair what lint finds, and return how much was applied and what is left. Safe repairs bind a color to ' +
    'the variable that has it and put geometry on whole pixels. suggestions: true goes further, with the first ' +
    'suggestion of every finding: radius and spacing moved onto the scale, small text enlarged, groups turned ' +
    'into frames, hidden layers deleted.',
  execution: RUN.edit,
  input: v.strictObject({
    ...lintScopeInput,
    suggestions: v.optional(flag('Apply suggestions as well, not only safe fixes'), false)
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
