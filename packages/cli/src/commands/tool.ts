// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import { defineCommand } from 'citty'
import * as v from 'valibot'

import { ALL_TOOLS, isToolExposed, toolChangesDocument, type ToolDef } from '@kalka/core/tools'

import { appOptions, documentArg, jsonOption, writeOptions } from '#cli/args'
import { bold, dim, entity, kv, list } from '#cli/format'
import { heading, orStop, print, printJSON } from '#cli/output'
import { runTool } from '#cli/read-document'
import { readText } from '#cli/read-text'
import { saveChanges } from '#cli/save-document'

/** The running app takes the tools that MCP exposes, so the CLI offers the same ones. */
const TOOLS = ALL_TOOLS.filter((tool) => isToolExposed(tool, 'mcp'))

function toolNamed(name: string): ToolDef {
  const tool = TOOLS.find((candidate) => candidate.name === name)
  if (tool) return tool
  throw new Error(`Unknown tool "${name}". Run \`kalka tool list\` to see tools.`)
}

const effectOf = (tool: ToolDef) => (toolChangesDocument(tool) ? 'write' : 'read')

const firstSentence = (text: string) => text.split(/(?<=\.)\s/, 1).join('')

const listTools = defineCommand({
  meta: { description: 'List the tools available to `tool call`' },
  args: jsonOption,
  run({ args }) {
    const tools = TOOLS.map((tool) => ({
      name: tool.name,
      effect: effectOf(tool),
      description: tool.description
    }))
    if (args.json) return printJSON(tools)
    const rows = tools.map(({ name, effect, description }) => ({
      header: `${name} ${dim(`[${effect}]`)}`,
      details: { about: firstSentence(description) }
    }))
    return print([heading(`${tools.length} tools`), list(rows, { compact: true })])
  }
})

const describe = defineCommand({
  meta: { description: "Show a tool's description and JSON Schema for its arguments" },
  args: {
    name: { type: 'positional', description: 'Tool name', required: true },
    ...jsonOption
  },
  run: ({ args }) =>
    orStop(() => {
      const tool = toolNamed(args.name)
      const { name, description } = tool
      const effect = effectOf(tool)
      const schema = toJSONSchema(tool.input, { errorMode: 'ignore' })
      if (args.json) return printJSON({ name, effect, description, schema })
      return print([
        list([{ header: entity('tool', name), details: { effect, about: description } }]),
        `${bold('  Arguments (JSON Schema)')}\n${JSON.stringify(schema, null, 2)}`
      ])
    })
})

const ToolArguments = v.pipe(
  v.unknown(),
  // A record would take an array, by its indexes.
  v.check((value) => !Array.isArray(value)),
  v.record(v.string(), v.unknown())
)

/** The arguments in `--args-file`, or in `--args`. */
async function toolArguments(inline?: string, file?: string): Promise<Record<string, unknown>> {
  const json = file ? await readText(file) : inline
  if (!json) return {}
  const parsed = v.safeParse(ToolArguments, JSON.parse(json))
  if (!parsed.success) throw new Error('Tool arguments must be a JSON object')
  return parsed.output
}

const FileResult = v.object({ base64: v.string(), mimeType: v.string() })

/** A file is announced, not printed. */
function printResult(result: unknown): void {
  const file = v.safeParse(FileResult, result)
  if (!file.success) return printJSON(result)
  const { base64, mimeType } = file.output
  const bytes = Math.floor((base64.length * 3) / 4)
  return print(kv(mimeType, `${bytes} bytes; use kalka export to write files`))
}

const call = defineCommand({
  meta: {
    description: 'Run one tool against the running app, or headlessly against a document file'
  },
  args: {
    name: { type: 'positional', description: 'Tool name from `tool list`', required: true },
    ...documentArg,
    args: { type: 'string', description: 'Tool arguments as a JSON object' },
    'args-file': {
      type: 'string',
      description: 'Read tool arguments from a JSON file, or - for stdin'
    },
    ...writeOptions,
    ...appOptions
  },
  run: ({ args }) =>
    orStop(async () => {
      if (!args.file && (args.write || args.output)) {
        throw new Error(
          '--write and --output need a document file; in the running app, use `kalka documents save`'
        )
      }
      const tool = toolNamed(args.name)
      const input = await toolArguments(args.args, args['args-file'])
      const { result, graph } = await runTool(args.file, tool.name, input, args)
      if (args.json) printJSON(result)
      else printResult(result)
      if (!graph || !toolChangesDocument(tool)) return
      await saveChanges(graph, args, {
        quiet: args.json,
        notSaved: 'Changes were not saved; pass --write or --output'
      })
    })
})

export default defineCommand({
  meta: { description: 'List, describe, and call editor tools (the same set MCP exposes)' },
  subCommands: { list: listTools, describe, call }
})
