import { describe, expect, test } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

import * as v from 'valibot'

import { readKalkaArchive, readKalkaFolder, writeKalkaArchive } from '@kalka/core/io/formats/kalka'

import {
  createHostedMCP,
  hostedTools,
  kalkaArchiveDocument,
  needsBrowserMessage,
  REFLOW_NOTE,
  type HostedBrowser
} from '#mcp/hosted/index'

import { repoPath } from '#tests/helpers/paths'

const DEMO = repoPath('assets', 'demo', 'learn-the-basics')

async function demoArchive(): Promise<Uint8Array> {
  const files = new Map<string, Uint8Array>()
  for (const entry of await readdir(DEMO, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files.set(relative(DEMO, path).split(sep).join('/'), new Uint8Array(await readFile(path)))
  }
  return writeKalkaArchive(readKalkaFolder(files))
}

const Meta = v.optional(v.record(v.string(), v.unknown()))

const RPCReply = v.object({
  result: v.optional(
    v.object({
      tools: v.optional(v.array(v.object({ name: v.string(), _meta: Meta }))),
      content: v.optional(
        v.array(v.looseObject({ type: v.string(), text: v.optional(v.string()) }))
      ),
      isError: v.optional(v.boolean()),
      _meta: Meta
    })
  )
})
type RPCReply = v.InferOutput<typeof RPCReply>

const PageTree = v.object({ children: v.array(v.object({ id: v.string() })) })

function firstLayerId(result: RPCReply['result']): string {
  const tree = v.parse(v.pipe(v.string(), v.parseJson(), PageTree), result?.content?.[0]?.text)
  return tree.children[0]?.id ?? ''
}

async function setup(browser?: HostedBrowser) {
  let stored = await demoArchive()
  const saves: Uint8Array[] = []
  const host = createHostedMCP({
    document: kalkaArchiveDocument(
      async () => stored,
      async (archive) => {
        stored = archive
        saves.push(archive)
      }
    ),
    browser
  })
  let id = 0
  const rpc = async (method: string, params: Record<string, unknown> = {}): Promise<RPCReply> => {
    const response = await host.handle(
      new Request('https://cloud.example/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
      })
    )
    expect(response.status).toBe(200)
    return v.parse(v.pipe(v.string(), v.parseJson(), RPCReply), await response.text())
  }
  const call = async (name: string, args: Record<string, unknown>) =>
    (await rpc('tools/call', { name, arguments: args })).result
  return { rpc, call, saves, stored: () => stored }
}

describe('hosted MCP server', () => {
  test('lists the Core tools with the route each takes', async () => {
    const { rpc } = await setup()
    const tools = (await rpc('tools/list')).result?.tools ?? []
    expect(tools.map((tool) => tool.name).sort()).toEqual(
      hostedTools()
        .map((def) => def.name)
        .sort()
    )
    const route = (name: string) => tools.find((tool) => tool.name === name)?._meta?.['kalka/route']
    expect(route('get_node')).toBe('graph')
    expect(route('set_layout')).toBe('reflow')
    expect(route('export_image')).toBe('browser')
  })

  test('reads and edits the document without a browser, saving each edit', async () => {
    const { call, saves, stored } = await setup()
    const frameId = firstLayerId(await call('get_page_tree', {}))

    const renamed = await call('rename_node', { id: frameId, name: 'Hosted' })
    expect(renamed?.isError).toBeUndefined()
    expect(saves).toHaveLength(1)
    expect(readKalkaArchive(stored()).getNode(frameId)?.name).toBe('Hosted')
  })

  test('says when an edit leaves boxes for the browser to lay out', async () => {
    const { call } = await setup()
    const id = firstLayerId(await call('get_page_tree', {}))
    const result = await call('set_layout', { id, spacing: 24 })
    expect(result?._meta?.['kalka/layout']).toBe('pending')
    expect(result?.content?.at(-1)?.text).toBe(REFLOW_NOTE)
  })

  test('answers browser tools with what they need, or runs them in the editor page', async () => {
    const without = await setup()
    const refused = await without.call('get_screenshot', {})
    expect(refused?.isError).toBe(true)
    expect(refused?.content?.[0]?.text).toBe(needsBrowserMessage('get_screenshot'))

    const ran: string[] = []
    const withPage = await setup({
      run: async (tool) => {
        ran.push(tool)
        return { mimeType: 'image/png', base64: 'iVBORw0KGgo=' }
      }
    })
    const shot = await withPage.call('get_screenshot', {})
    expect(ran).toEqual(['get_screenshot'])
    expect(shot?.content?.[0]).toEqual({
      type: 'image',
      data: 'iVBORw0KGgo=',
      mimeType: 'image/png'
    })
  })
})
