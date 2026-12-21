import { defineCommand } from 'citty'

import { jsonOption } from '#cli/args'
import { list, ok } from '#cli/format'
import { loadWholeDocument } from '#cli/headless'
import { FileSystemLibraryCatalog } from '#cli/library/catalog'
import { heading, print, printJSON } from '#cli/output'

const catalogOption = {
  root: { type: 'string', description: 'Library catalog directory', required: true }
} as const

const listLibraries = defineCommand({
  meta: { description: 'List component libraries in a filesystem catalog' },
  args: { ...catalogOption, ...jsonOption },
  async run({ args }) {
    const libraries = await new FileSystemLibraryCatalog(args.root).listLibraries()
    if (args.json) return printJSON(libraries)
    const rows = libraries.map(
      ({ name, libraryId, latestRevisionId, assetCount, publishedAt }) => ({
        header: `${name} (${libraryId})`,
        details: { revision: latestRevisionId, assets: assetCount, published: publishedAt }
      })
    )
    return print([heading(`${rows.length} component libraries`), list(rows, { compact: true })])
  }
})

const publish = defineCommand({
  meta: { description: 'Publish a document as a component library revision' },
  args: {
    file: { type: 'positional', description: 'Source .fig file', required: true },
    ...catalogOption,
    id: { type: 'string', description: 'Stable library ID', required: true },
    name: { type: 'string', description: 'Library name', required: true },
    description: { type: 'string', description: 'Revision description' },
    previous: { type: 'string', description: 'Expected previous revision ID' },
    ...jsonOption
  },
  async run({ args }) {
    const catalog = new FileSystemLibraryCatalog(args.root)
    const { manifest } = await catalog.publishRevision({
      libraryId: args.id,
      name: args.name,
      description: args.description,
      previousRevisionId: args.previous || null,
      graph: await loadWholeDocument(args.file)
    })
    if (args.json) printJSON(manifest)
    else print(ok(`Published ${manifest.name} @ ${manifest.revisionId}`))
  }
})

export default defineCommand({
  meta: { description: 'Manage component library catalogs' },
  subCommands: { list: listLibraries, publish }
})
