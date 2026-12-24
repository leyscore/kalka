import { basename, extname, resolve } from 'node:path'

import { defineCommand } from 'citty'

import { ok } from '#cli/format'
import { io, openDocument } from '#cli/headless'
import { saveKalkaFolder } from '#cli/kalka-folder'
import { input, option } from '#cli/options'
import { print, printWarnings, stop } from '#cli/output'
import { saveAs } from '#cli/save-document'

/** A Kalka folder is a directory, so the registry of file formats does not know it. */
const FOLDER = 'folder'

export default defineCommand({
  meta: { description: 'Convert a document to another writable format' },
  args: {
    file: input('Input document file path, or a Kalka folder'),
    output: option('Output file path (default: <name>.<format>)', { alias: 'o' }),
    format: option('Output format: fig, kalka, or folder for a Kalka folder (default: fig)', {
      alias: 'f',
      default: 'fig'
    })
  },
  async run({ args: { file, output, format: asked } }) {
    const format = asked.toLowerCase()
    const formats = [...io.listWritableFormats().map(({ id }) => id), FOLDER]
    if (!formats.includes(format)) stop(`Invalid format "${asked}". Use ${formats.join(', ')}.`)

    const graph = await openDocument(file)
    const name = basename(file, extname(file))
    const path = resolve(output || (format === FOLDER ? name : `${name}.${format}`))
    if (format === FOLDER) await saveKalkaFolder(path, graph)
    else printWarnings(await saveAs(graph, format, path))
    print(ok(`Converted ${file} → ${path}`))
  }
})
