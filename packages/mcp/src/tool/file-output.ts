import { compact } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'

// The app loads this module in the browser: writing the file itself is in `write-output`.

/** Tools whose `path` names a file for the server to write, and where their result holds it. */
export const FILE_FIELDS: Readonly<Partial<Record<string, 'svg' | 'jsx' | 'base64'>>> = {
  export_svg: 'svg',
  export_image: 'base64',
  export_pdf: 'base64',
  get_jsx: 'jsx'
}

const FILE_OUTPUT_HINTS: Readonly<Partial<Record<string, string>>> = {
  get_jsx: 'Pass path to write the complete JSX to a file.'
}

/** Whether a tool can write its result to a file, on a server that has a root for files. */
export function writesFiles(toolName: string): boolean {
  return FILE_FIELDS[toolName] !== undefined
}

/** A server without a root writes no file, so it does not pass a tool its output path. */
export function withoutOutputPath(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  return writesFiles(toolName) ? omit(args, ['path']) : args
}

/** A cut result names the argument that gets all of it, when the server can write files. */
export function withFileOutputHint<T extends Record<string, unknown>>(
  toolName: string,
  result: T | undefined,
  canWriteFiles: boolean
): T | undefined {
  const hint = FILE_OUTPUT_HINTS[toolName]
  if (!canWriteFiles || !hint || result?.truncated !== true) return result
  const note = typeof result.note === 'string' ? result.note : undefined
  return { ...result, note: compact([note, hint]).join(' ') }
}
