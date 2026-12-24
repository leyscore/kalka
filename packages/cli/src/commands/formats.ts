import { defineCommand } from 'citty'

import { jsonOption } from '#cli/args'
import { kv, list, plural } from '#cli/format'
import { io } from '#cli/headless'
import { heading, print, printJSON } from '#cli/output'

/** What a format can do, in the order it is listed. */
const ABILITIES = [
  ['readDocument', 'read'],
  ['writeDocument', 'write'],
  ['exportDocument', 'export-document'],
  ['exportPage', 'export-page'],
  ['exportSelection', 'export-selection'],
  ['exportNode', 'export-node']
] as const

const formatIds = (formats: ReadonlyArray<{ id: string }>) =>
  formats.map(({ id }) => id).join(', ') || 'none'

export default defineCommand({
  meta: { description: 'List supported document and export formats' },
  args: jsonOption,
  run({ args }) {
    const formats = io
      .listFormats()
      .map(({ id, label, role, category, extensions, mimeTypes, support }) => {
        const abilities = ABILITIES.filter(([ability]) => support[ability]).map(([, name]) => name)
        return { id, label, role, category, extensions, mimeTypes, support: abilities }
      })
    if (args.json) return printJSON(formats)

    const rows = formats.map(({ id, label, role, category, extensions, support, mimeTypes }) => {
      const ext = extensions.map((extension) => `.${extension}`).join(', ')
      const [does, mime] = [support, mimeTypes].map((names) => names.join(', '))
      return { header: `${label} (${id})`, details: { role, category, ext, support: does, mime } }
    })
    return print([
      heading(plural(formats.length, 'format')),
      list(rows, { compact: true }),
      [
        kv('Readable', formatIds(io.listReadableFormats())),
        kv('Writable', formatIds(io.listWritableFormats()))
      ].join('\n')
    ])
  }
})
