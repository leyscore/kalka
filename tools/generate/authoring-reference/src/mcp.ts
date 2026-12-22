import path from 'node:path'

import { code, table } from '#authoring-reference/table'
import { partition } from 'es-toolkit'
import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

/** The part of the catalog that the page shows. */
const Tool = v.object({
  name: v.string(),
  description: v.string(),
  inputSchema: v.object({
    properties: v.record(v.string(), v.unknown()),
    required: v.optional(v.array(v.string()))
  }),
  annotations: v.object({ readOnlyHint: v.boolean() })
})
type Tool = v.InferOutput<typeof Tool>

const Catalog = v.pipe(v.string(), v.parseJson(), v.object({ tools: v.array(Tool) }))

async function listedTools(): Promise<Tool[]> {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  const file = Bun.file(path.join(root, 'server/src/agents/offline-catalog.json'))
  return v.parse(Catalog, await file.text()).tools
}

/** Arguments that nearly every tool takes, told once above the tables. */
const SHARED = new Set(['document_id', 'page_id'])

function toolRow({ name, description, inputSchema }: Tool): string[] {
  const needed = new Set<string>(inputSchema.required)
  const taken = Object.keys(inputSchema.properties).filter((argument) => !SHARED.has(argument))
  const args = taken.map((argument) => code(needed.has(argument) ? argument : `${argument}?`))
  return [code(name), args.join(' '), description]
}

const toolTable = (tools: readonly Tool[]) =>
  table(['Tool', 'Arguments', 'What its description tells agents'], tools.map(toolRow))

/** The page that lists the tools of the MCP server, from the catalog the app's server answers with. */
export async function mcpToolReference(): Promise<string> {
  const tools = await listedTools()
  const [reading, changing] = partition(tools, ({ annotations }) => annotations.readOnlyHint)
  return `---
title: MCP Tools
description: Every tool of the Kalka MCP server, with its arguments and what it does.
---

# MCP Tools

The [MCP server](../programmable/mcp-server) offers these ${tools.length} tools to coding agents. An argument that ends in \`?\` may be left out. Nearly every tool also takes \`document_id\` and \`page_id\`, for a document or a page other than the one in front. A server may offer fewer: people can turn tools off, and share only what they select.

The same tools run from a terminal: \`kalka tool describe <name>\` prints the full schema of one, and \`kalka tool call <name>\` runs it.

## Tools that read

They leave the design as it is.

${toolTable(reading)}

## Tools that change

Each call is one step that undo takes back, unless its description says otherwise.

${toolTable(changing)}
`
}
