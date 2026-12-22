import { resolve } from 'node:path'

import { appCommand } from '#cli/app/command'
import { appTargetOptions, targetOf } from '#cli/app/target'
import { ok } from '#cli/format'
import { flag, input, option } from '#cli/options'
import { stop } from '#cli/output'

/** The path as the app can use it: its working directory is not ours. */
const absolute = (path: string | undefined) => (path ? { path: resolve(path) } : {})

export const open = appCommand({
  description: 'Open a .fig or .pen file in a new tab of the running app',
  options: {
    file: input('Design file to open')
  },
  rpc: 'open_file',
  request: ({ file }) => absolute(file),
  done: (_, { file }) => ok(`Opened ${file}`)
})

export const create = appCommand({
  description: 'Create an empty document in a new tab of the running app',
  options: {
    path: option('Save the new document to this .fig path')
  },
  rpc: 'new_document',
  request: ({ path }) => absolute(path),
  done: () => ok('Created document')
})

export const save = appCommand({
  description: 'Save a document open in the running app',
  options: {
    path: option('Save to this .fig path instead of the current one'),
    ...appTargetOptions
  },
  rpc: 'save_file',
  request: (args) => ({ ...targetOf(args), ...absolute(args.path) }),
  done: () => ok('Saved document')
})

export const close = appCommand({
  description:
    'Close a document tab; with unsaved changes, pass --save or --discard (it never prompts in the app)',
  options: {
    save: flag('Save unsaved changes first'),
    discard: flag('Close without saving, losing unsaved changes'),
    path: option('With --save: .fig path for a document never saved'),
    ...appTargetOptions
  },
  rpc: 'close_file',
  request(args) {
    if (args.save && args.discard) stop('Pass either --save or --discard, not both')
    const request: Record<string, unknown> = { ...targetOf(args), ...absolute(args.path) }
    if (args.save) request.unsaved = 'save'
    if (args.discard) request.unsaved = 'discard'
    return request
  },
  done: (result) =>
    (result as { closed?: boolean }).closed ? ok('Closed document') : 'Document stayed open'
})

export const activate = appCommand({
  description: 'Bring a document tab to the front, optionally on a given page',
  options: {
    id: input('Document ID from `documents list`'),
    'page-id': appTargetOptions['page-id']
  },
  rpc: 'activate_document',
  request: (args) => targetOf({ 'document-id': args.id, 'page-id': args['page-id'] }),
  done: () => ok('Activated document')
})
