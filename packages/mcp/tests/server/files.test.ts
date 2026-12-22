import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type MockBrowser } from '../helpers/mock-browser'
import { runServer, type ConnectedClient, type RunningServer } from '../helpers/running-server'

describe('a server that shares a folder', () => {
  let root = ''
  let server: RunningServer
  let app: MockBrowser
  let client: ConnectedClient

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'kalka-mcp-root-'))
    server = await runServer({ mcpRoot: root })
    app = await server.app()
    client = await server.client()
  })
  afterAll(async () => {
    await server[Symbol.asyncDispose]()
    await rm(root, { recursive: true })
  })

  /** Runs a tool, and returns what it answered and what the app was asked to do for it. */
  async function run(name: string, args: Record<string, unknown> = {}) {
    app.requests.length = 0
    const { failed, text } = await client.call(name, args)
    return { failed, answer: text, asked: [...app.requests] }
  }

  test('offers the tools that open and create files', async () => {
    const tools = await client.tools()
    expect(tools.has('open_file')).toBe(true)
    expect(tools.has('new_document')).toBe(true)
    expect(tools.get('close_file')?.annotations?.destructiveHint).toBe(true)
  })

  test.each([
    ['close_file', { document_id: 'doc-1', unsaved: 'discard' }, 'closed'],
    ['activate_document', { document_id: 'doc-2', page_id: '0:5' }, 'activated'],
    ['undo', { document_id: 'doc-2' }, 'Agent: mock'],
    ['update_settings', { settings: { appearance: { theme: 'light' } } }, 'light']
  ])('passes the arguments of %s on, and answers as the app did', async (name, args, answer) => {
    const result = await run(name, args)
    expect(result.failed).toBe(false)
    expect(result.asked).toEqual([{ command: name, args }])
    expect(result.answer).toContain(answer)
  })

  test('lists the settings the app has', async () => {
    const { failed, asked, answer } = await run('list_settings')
    expect(failed).toBe(false)
    expect(asked.map(({ command }) => command)).toEqual(['list_settings'])
    expect(answer).toContain('appearance.theme')
  })

  test('saves inside the folder, under the real path of the file', async () => {
    const folder = join(root, 'unicode')
    await mkdir(folder)
    const { failed, asked } = await run('save_file', { path: join(folder, 'пример.fig') })
    expect(failed).toBe(false)
    // With links resolved (macOS keeps temporary files behind one), nothing can swap the target.
    const path = join(await realpath(folder), 'пример.fig')
    expect(asked).toEqual([{ command: 'save_file', args: { path } }])
  })

  test('asks the app nothing for a path outside the folder', async () => {
    for (const [name, args] of [
      ['save_file', { path: join(root, '..', 'outside.fig') }],
      ['close_file', { unsaved: 'save', path: '/etc/escape.fig' }]
    ] as const) {
      expect(await run(name, args)).toMatchObject({ failed: true, asked: [] })
    }
  })
})

test('a server without a folder offers no tool that opens or creates files', async () => {
  await using server = await runServer()
  const names = await (await server.client()).toolNames()
  expect(names).not.toContain('open_file')
  expect(names).not.toContain('new_document')
})
