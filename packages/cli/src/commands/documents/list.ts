import { defineCommand } from 'citty'

import type { AutomationDocumentSummary } from '@kalka/core/rpc'

import { rpc } from '#cli/app/client'
import { jsonOption } from '#cli/args'
import { details, entity, kv, list, plural } from '#cli/format'
import { heading, orStop, print, printJSON } from '#cli/output'

/** The documents open in the app, one per tab. */
export async function openDocuments(): Promise<AutomationDocumentSummary[]> {
  const { documents } = await rpc<{ documents: AutomationDocumentSummary[] }>('list_documents')
  return documents
}

function documentRow(document: AutomationDocumentSummary) {
  const { id, name, active, path, pages } = document
  return {
    header: `${entity('document', name, id)}${active ? ' [active]' : ''}`,
    details: details({
      path,
      current: `${document.current_page_name} (${document.current_page_id})`,
      pages: pages.map((page) => `${page.name} (${page.id})`).join(', ')
    })
  }
}

export default defineCommand({
  meta: { description: 'List open documents (tabs) in the running app' },
  args: jsonOption,
  run: ({ args }) =>
    orStop(async () => {
      const documents = await openDocuments()
      if (args.json) return printJSON(documents)
      return print([
        heading(plural(documents.length, 'open document')),
        list(documents.map(documentRow), { compact: true }),
        kv('target flags', '--document-id <id> --page-id <id>')
      ])
    })
})
