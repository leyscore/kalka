import { afterAll, beforeAll, beforeEach } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import * as v from 'valibot'

const TOKEN = 'cli-app-test-token'

const Request = v.object({ command: v.string(), args: v.record(v.string(), v.unknown()) })

/** The document that every command of the app acts on. */
export const TARGET = {
  documentId: 'doc-2',
  documentName: 'Landing',
  pageId: '0:1',
  pageName: 'Page 1'
}

/** A running app, as the CLI sees it: it keeps what it is asked and gives prepared answers. */
export class FakeApp {
  asked: v.InferOutput<typeof Request>[] = []
  answers: Record<string, unknown> = {}

  readonly answer = async (request: globalThis.Request): Promise<Response> => {
    if (request.headers.get('authorization') !== `Bearer ${TOKEN}`)
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const { command, args } = v.parse(Request, await request.json())
    this.asked.push({ command, args })
    return Response.json({ ok: true, result: this.answers[command] ?? {}, target: TARGET })
  }
}

/**
 * An app for the tests of a file, and the environment in which a command finds it: a discovery
 * file of its own, so an app that runs on this computer is left alone. Its socket is gone, as
 * after a crash, so the CLI has to reach it over TCP with its token.
 */
export function runApp(): { app: FakeApp; env: Record<string, string> } {
  const app = new FakeApp()
  const env: Record<string, string> = {}
  let stop: () => Promise<void>

  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kalka-cli-app-'))
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      routes: { '/rpc': { POST: app.answer } }
    })
    env.KALKA_MCP_DISCOVERY_PATH = join(dir, 'mcp.json')
    const record = {
      pid: process.pid,
      socketPath: join(dir, 'missing.sock'),
      httpPort: server.port,
      authRequired: true,
      authToken: TOKEN,
      version: '0.0.0-test',
      startedAt: new Date().toISOString()
    }
    await writeFile(env.KALKA_MCP_DISCOVERY_PATH, JSON.stringify(record))
    stop = async () => {
      await server.stop(true)
      await rm(dir, { recursive: true, force: true })
    }
  })
  beforeEach(() => {
    app.asked = []
    app.answers = {}
  })
  afterAll(() => stop())
  return { app, env }
}
