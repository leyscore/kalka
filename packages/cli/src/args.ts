import { appTargetOptions } from '#cli/app/target'
import { flag, option, optionalInput } from '#cli/options'

/** Options that several commands take. */

export const jsonOption = {
  json: flag('Output as JSON')
} as const

export const documentArg = {
  file: optionalInput('Document file path (omit to connect to running app)')
} as const

/** Which document to work on, and how to print. A command puts its own options in between. */
export const appOptions = { ...appTargetOptions, ...jsonOption } as const

/** `--write` and `--output`, for commands that change a document file. */
export const writeOptions = {
  write: flag('Write changes back to the input file or Kalka folder', { alias: 'w' }),
  output: option('Write to a different file: .fig, .kalka, or a folder for a Kalka folder', {
    alias: 'o'
  })
} as const

/** The number an option was given, or undefined when it was not. */
export function optionalNumber(value: string | undefined): number | undefined {
  return value ? Number(value) : undefined
}
