import { defineCommand, type ArgsDef, type CommandDef, type ParsedArgs } from 'citty'

import { appOptions, documentArg } from '#cli/args'
import { print, printJSON, stop, type Report } from '#cli/output'
import { readDocument } from '#cli/read-document'

type DocumentOptions = typeof documentArg & typeof appOptions

interface DocumentCommand<Options extends ArgsDef, Data> {
  description: string
  /** Options beside the document, the target in the app, and `--json`. */
  options?: Options
  /** The RPC command that reads the data, in the app or from a file. */
  rpc: string
  /** Its arguments. */
  request?: (args: ParsedArgs<Options>) => unknown
  /** What `--json` prints: everything that was read, unless told otherwise. */
  json?: (data: Data) => unknown
  report: (data: Data, args: ParsedArgs<Options>) => Report
}

function errorOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('error' in data)) return undefined
  return String(data.error)
}

/**
 * A command that reads a document, from a file or in the running app, and reports what it found.
 */
export function documentCommand<Data, const Options extends ArgsDef = Record<never, never>>(
  command: DocumentCommand<Options, Data>
): CommandDef<DocumentOptions & Options> {
  return defineCommand({
    meta: { description: command.description },
    // A command's own option wins over a shared one of the same name, and keeps its place.
    args: { ...documentArg, ...command.options, ...appOptions, ...command.options },
    async run(context) {
      const args = context.args as ParsedArgs<DocumentOptions> & ParsedArgs<Options>
      const data = await readDocument<Data>(args.file, command.rpc, command.request?.(args), args)
      const error = errorOf(data)
      if (error !== undefined) stop(error)
      if (args.json) printJSON(command.json ? command.json(data) : data)
      else print(command.report(data, args))
    }
  }) as CommandDef<DocumentOptions & Options>
}
