import { appTargetOptions } from '#cli/app/target'

/** Options that several commands take. */

export const jsonOption = {
  json: { type: 'boolean', description: 'Output as JSON' }
} as const

export const documentArg = {
  file: {
    type: 'positional',
    description: 'Document file path (omit to connect to running app)',
    required: false
  }
} as const

/** Which document to work on, and how to print. A command puts its own options in between. */
export const appOptions = { ...appTargetOptions, ...jsonOption } as const

/** `--write` and `--output`, for commands that change a document file. */
export const writeOptions = {
  write: {
    type: 'boolean',
    alias: 'w',
    description: 'Write changes back to the input file or Kalka folder'
  },
  output: {
    type: 'string',
    alias: 'o',
    description: 'Write to a different file: .fig, .kalka, or a folder for a Kalka folder',
    required: false
  }
} as const

/** The number an option was given, or undefined when it was not. */
export function optionalNumber(value: string | undefined): number | undefined {
  return value ? Number(value) : undefined
}
