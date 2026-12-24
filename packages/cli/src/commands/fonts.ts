import { defineCommand } from 'citty'

import { fontManager, prepareGraphFonts, type DocumentFontStatus } from '@kalka/core/text'

import { appOptions, documentArg } from '#cli/args'
import { details, entity, kv, list, plural } from '#cli/format'
import { loadDocument } from '#cli/headless'
import { heading, orStop, print, printJSON } from '#cli/output'
import { readDocument } from '#cli/read-document'

/** The fonts of a file, as this computer has them: none is looked for online. */
async function installedFonts(file: string): Promise<DocumentFontStatus> {
  const graph = await loadDocument(file)
  const pages = graph.getPages().map((page) => page.id)
  const online = fontManager.enabledOnlineFontProviders()
  fontManager.setOnlineFontProviders({})
  fontManager.setWebFontFetch(null)
  try {
    return await prepareGraphFonts(graph, pages.length > 0 ? pages : [graph.rootId])
  } finally {
    fontManager.setOnlineFontProviders(
      Object.fromEntries(online.map((provider) => [provider, true]))
    )
  }
}

export default defineCommand({
  meta: { description: 'Report fonts used by a document' },
  args: { ...documentArg, ...appOptions },
  run: ({ args }) =>
    orStop(async () => {
      const fonts = args.file
        ? await installedFonts(args.file)
        : await readDocument<DocumentFontStatus>(undefined, 'font-status', undefined, args)
      if (args.json) return printJSON(fonts)
      const { faces, faithful } = fonts
      if (faces.length === 0) return print('No fonts found.')
      const rows = faces.map((face) => ({
        header: entity(face.family, face.style),
        details: details({
          status: face.status,
          source: face.source,
          substitute: face.substituteFamily,
          nodes: face.nodeIds.length
        })
      }))
      return print([
        heading(plural(faces.length, 'font face')),
        list(rows, { compact: true }),
        kv('Faithful', faithful ? 'yes' : 'no')
      ])
    })
})
