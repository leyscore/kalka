import { option } from '#cli/options'
/** The document and page that the running app chose for a command. */
export interface AppTarget extends Record<
  'documentId' | 'documentName' | 'pageId' | 'pageName',
  string
> {
  /** The document's file, once it has one. */
  path?: string
}

const targetOption = (what: string) => option(`Target ${what} ID when connected to the running app`)

export const appTargetOptions = {
  'document-id': targetOption('Kalka document/tab'),
  'page-id': targetOption('page')
} as const

export type AppTargetArgs = Partial<Record<keyof typeof appTargetOptions, string>>

/** The target as RPC commands take it. Without one, the app uses the document on screen. */
export function targetOf(args: AppTargetArgs): { document_id?: string; page_id?: string } {
  const target: ReturnType<typeof targetOf> = {}
  if (args['document-id']) target.document_id = args['document-id']
  if (args['page-id']) target.page_id = args['page-id']
  return target
}
