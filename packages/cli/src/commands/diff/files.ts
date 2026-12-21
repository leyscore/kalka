import { defineCommand } from 'citty'

import { diffDocuments } from '@kalka/core/tools'

import { jsonOption, optionalNumber } from '#cli/args'
import { dim, ok } from '#cli/format'
import { loadWholeDocument } from '#cli/headless'
import { heading, print, printJSON, stop } from '#cli/output'

import { printPatch } from './patch'

/** The exit codes of diff(1), so scripts can tell apart documents that differ and a failure. */
const DIFFERENT = 1
const TROUBLE = 2

type DocumentDiff = ReturnType<typeof diffDocuments>

function printPages(pages: DocumentDiff['pages']): void {
  for (const { name, status, diff } of pages) {
    if (diff) {
      if (process.stdout.isTTY) print([heading(`${name} (${status})`)])
      printPatch(diff)
    } else if (status !== 'unchanged') {
      // A patch cannot add or remove a page, so this stays out of the piped output.
      console.error(dim(`Page "${name}" ${status}`))
    }
  }
}

export default defineCommand({
  meta: { description: 'Structural diff of two documents, page by page' },
  args: {
    before: { type: 'positional', description: 'Original document path', required: true },
    after: { type: 'positional', description: 'Changed document path', required: true },
    page: { type: 'string', description: 'Compare only the page with this name' },
    depth: { type: 'string', description: 'Max tree depth below each page (default: unlimited)' },
    ...jsonOption
  },
  async run({ args }) {
    const { page } = args
    const depth = optionalNumber(args.depth)
    if (depth !== undefined && !(Number.isInteger(depth) && depth >= 0)) {
      stop(`--depth must be a non-negative integer, got "${args.depth}"`, TROUBLE)
    }

    // A layer gets the same id each time its document is loaded, so `diff apply` finds the layers
    // that a patch names.
    const before = await loadWholeDocument(args.before)
    const after = await loadWholeDocument(args.after)
    const result = diffDocuments(before, after, { page, depth })
    if (page && result.pages.length === 0) {
      stop(`Neither document has a page named "${page}"`, TROUBLE)
    }

    if (args.json) printJSON(result)
    else if (result.changed) printPages(result.pages)
    else print(ok('Documents match'))
    if (result.changed) process.exitCode = DIFFERENT
  }
})
