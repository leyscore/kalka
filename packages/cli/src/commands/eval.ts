import { defineCommand } from 'citty'

import { keepCodeInStep } from '@kalka/core/editor'
import { FigmaAPI, flushPendingLayout } from '@kalka/core/figma-api'
import { compileScript } from '@kalka/core/tools'

import { rpc } from '#cli/app/client'
import { targetOf } from '#cli/app/target'
import { appOptions, documentArg, writeOptions } from '#cli/args'
import { measureTextHeadlessly, openDocument } from '#cli/headless'
import { flag, option } from '#cli/options'
import { orStop, printJSON, stop } from '#cli/output'
import { readText } from '#cli/read-text'
import { saveChanges, savePath } from '#cli/save-document'

/** A script's result as data: the layers in it say themselves what they are. */
function toData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toData)
  if (typeof value !== 'object' || value === null) return value
  return 'toJSON' in value && typeof value.toJSON === 'function' ? value.toJSON() : value
}

export default defineCommand({
  meta: { description: 'Execute JavaScript with Figma plugin API' },
  args: {
    ...documentArg,
    code: option('JavaScript code to execute', { alias: 'c' }),
    stdin: flag('Read code from stdin'),
    ...writeOptions,
    ...appOptions,
    quiet: flag('Suppress output', { alias: 'q' })
  },
  async run({ args }) {
    const { file, quiet } = args
    const code = args.stdin ? await readText('-') : args.code
    if (!code) stop('Provide code via --code or --stdin')
    // Only someone at a terminal wants a value formatted for reading.
    const printResult = (value: unknown) => {
      if (quiet) return
      if (args.json || !process.stdout.isTTY) printJSON(value)
      else console.log(value)
    }

    if (!file) {
      const result = await rpc('eval', { code, ...targetOf(args) })
      if (result !== undefined && result !== null) printResult(result)
      return
    }

    const graph = await openDocument(file)
    keepCodeInStep(graph)
    await measureTextHeadlessly()
    const result = await orStop(() => compileScript(code)(new FigmaAPI(graph)))
    if (result !== undefined) printResult(toData(result))
    if (savePath(args)) {
      // Figma saves a script's edits laid out, those that nothing has read yet included.
      flushPendingLayout(graph)
      await saveChanges(graph, args, { quiet })
    }
  }
})
