import { defineCommand } from 'citty'

import { appOptions, documentArg, writeOptions } from '#cli/args'
import { entity, fail, list, ok } from '#cli/format'
import { print, printError, printJSON } from '#cli/output'
import { runTool } from '#cli/read-document'
import { readText } from '#cli/read-text'
import { saveChanges } from '#cli/save-document'

/** What the patch did to one layer. */
interface PatchedLayer {
  path: string
  id: string | null
  status: string
  changes?: string[]
  error?: string
}

interface PatchReport {
  error?: string
  applied?: number
  failed?: number
  results?: PatchedLayer[]
}

function layerRow({ path, id, status, changes, error }: PatchedLayer) {
  const header = entity(status, path, id ?? undefined)
  if (error) return { header, details: [fail(error)] }
  return changes ? { header, details: { changes: changes.join(', ') } } : { header }
}

function printReport(report: PatchReport, dryRun: boolean): void {
  const { error, applied = 0, failed = 0, results = [] } = report
  if (error) printError(error)
  if (results.length > 0) print(list(results.map(layerRow)))
  if (error) return
  const outcome = `${applied} ${dryRun ? 'would apply' : 'applied'}, ${failed} failed`
  print(failed > 0 ? fail(outcome) : ok(outcome))
}

export default defineCommand({
  meta: { description: 'Apply a patch from diff create or diff show' },
  args: {
    patch: { type: 'positional', description: 'Patch file path, or - for stdin', required: true },
    ...documentArg,
    'dry-run': { type: 'boolean', description: 'Validate and list changes without applying' },
    force: { type: 'boolean', description: 'Apply even when current values differ from the patch' },
    ...writeOptions,
    ...appOptions
  },
  async run({ args }) {
    const dryRun = Boolean(args['dry-run'])
    const input = { patch: await readText(args.patch), dryRun, force: Boolean(args.force) }
    const { result, graph } = await runTool<PatchReport>(args.file, 'diff_apply', input, args)
    if (args.json) printJSON(result)
    else printReport(result, dryRun)

    if (result.error || result.failed) process.exit(1)
    if (!graph || dryRun) return
    await saveChanges(graph, args, {
      quiet: args.json,
      notSaved: 'Not saved; pass --write or --output to save the document'
    })
  }
})
