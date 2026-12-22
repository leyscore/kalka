import { resolve } from 'node:path'

import { defineCommand } from 'citty'

import { computeAllLayouts } from '@kalka/core/layout'
import {
  allRules,
  applyLintFixes,
  createLinter,
  graphFixTarget,
  presets,
  safeFixes,
  type LintMessage
} from '@kalka/core/lint'

import { jsonOption } from '#cli/args'
import { bold, dim, fail, list, ok } from '#cli/format'
import { openDocument } from '#cli/headless'
import { print, printJSON, stop } from '#cli/output'
import { saveAs } from '#cli/save-document'

const SEVERITY_LABELS = {
  error: fail('error'),
  warning: fail('warn'),
  info: ok('info')
} satisfies Record<LintMessage['severity'], string>

function printRules(): void {
  const rules = Object.entries(allRules).map(([id, { meta }]) => ({
    header: bold(id),
    details: { category: meta.category, description: meta.description }
  }))
  print([bold('Available rules'), list(rules), bold(`Presets: ${Object.keys(presets).join(', ')}`)])
}

function issueRow(issue: LintMessage) {
  const place = dim(issue.nodePath.join(' / '))
  return {
    header: `${SEVERITY_LABELS[issue.severity]} ${bold(issue.ruleId)} ${place}`,
    details: {
      message: issue.message,
      node: `${issue.nodeName} (${issue.nodeId})`,
      suggest: issue.suggest
    }
  }
}

export default defineCommand({
  meta: {
    name: 'lint',
    description: 'Lint design documents for consistency, structure, and accessibility issues'
  },
  args: {
    file: {
      type: 'positional',
      required: true,
      description: 'Design document to lint (.fig, .pen)'
    },
    preset: {
      type: 'string',
      default: 'recommended',
      description: 'Preset: recommended, strict, accessibility'
    },
    rule: { type: 'string', description: 'Run specific rule(s) only (repeatable)' },
    fix: {
      type: 'boolean',
      default: false,
      description: 'Apply safe fixes (bind matching color variables, round to whole pixels)'
    },
    output: {
      type: 'string',
      alias: 'o',
      description: 'Where --fix writes the fixed document (.fig)'
    },
    ...jsonOption,
    'list-rules': { type: 'boolean', default: false, description: 'List rules and exit' }
  },
  async run({ args }) {
    if (args['list-rules']) return printRules()
    if (args.fix && !args.output) {
      stop('--fix needs --output: the fixed document is written as a new .fig file.')
    }

    const graph = await openDocument(args.file)
    // A repeated option comes as a list.
    const linter = createLinter({
      preset: args.preset,
      rules: args.rule ? [args.rule].flat() : undefined
    })
    let report = linter.lintGraph(graph)
    if (args.fix) {
      const fixed = applyLintFixes(graphFixTarget(graph), safeFixes(report.messages))
      computeAllLayouts(graph)
      const output = resolve(args.output)
      await saveAs(graph, 'fig', output)
      if (!args.json) print(ok(`Applied ${fixed} fixes → ${output}`))
      report = linter.lintGraph(graph)
    }

    const { messages, errorCount, warningCount, infoCount } = report
    if (args.json) printJSON(report)
    else if (messages.length === 0) print(ok('No lint issues found.'))
    else {
      const counts = `${errorCount} errors, ${warningCount} warnings, ${infoCount} info`
      print([bold(`Lint issues: ${counts}`), list(messages.map(issueRow))])
    }
    if (errorCount > 0) process.exit(1)
  }
})
