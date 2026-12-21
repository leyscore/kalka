import { defineCommand, type ArgsDef, type CommandDef, type ParsedArgs } from 'citty'

import { rpcResponse } from '#cli/app/client'
import type { AppTarget } from '#cli/app/target'
import { jsonOption } from '#cli/args'
import { details, entity, list } from '#cli/format'
import { orStop, print, printJSON } from '#cli/output'

interface AppCommand<Options extends ArgsDef> {
  description: string
  options: Options
  /** The RPC command to run. */
  rpc: string
  /** Its arguments. */
  request: (args: ParsedArgs<Options>) => Record<string, unknown>
  /** What to say once it ran. */
  done: (result: unknown, args: ParsedArgs<Options>) => string
}

function describeTarget({ documentName, documentId, pageName, pageId, path }: AppTarget) {
  return details({
    document: entity('document', documentName, documentId),
    page: `${pageName} (${pageId})`,
    path
  })
}

/**
 * A command that acts on the running app and says what it did, and on which document. `--json`
 * prints the whole response.
 */
export function appCommand<const Options extends ArgsDef>(
  command: AppCommand<Options>
): CommandDef<Options & typeof jsonOption> {
  return defineCommand({
    meta: { description: command.description },
    args: { ...command.options, ...jsonOption },
    run: (context) =>
      orStop(async () => {
        const args = context.args as ParsedArgs<Options> & { json?: boolean }
        const response = await rpcResponse(command.rpc, command.request(args))
        if (args.json) return printJSON(response)
        const header = command.done(response.result, args)
        const target = response.target && describeTarget(response.target)
        return print([list([{ header, details: target }], { compact: true })])
      })
  })
}
