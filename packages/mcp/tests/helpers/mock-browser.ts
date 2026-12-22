import * as v from 'valibot'
import type { WebSocket } from 'ws'

import { ALL_TOOLS, computeAllLayouts, executeRPCCommand, FigmaAPI } from '@kalka/core'
import { tokensFingerprint, type SceneGraph } from '@kalka/scene-graph'

import { openSocket } from './socket'

/** The document the mock app runs every call on. */
export const MOCK_DOCUMENT = { documentId: 'doc-1', documentName: 'Mock document' } as const

const Request = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    type: v.literal('request'),
    id: v.string(),
    command: v.string(),
    args: v.optional(v.unknown())
  })
)

const ToolCall = v.object({
  name: v.string(),
  args: v.optional(v.record(v.string(), v.unknown()), {})
})

const SettingsCall = v.object({ settings: v.optional(v.unknown()) })

const DARK_THEME = { appearance: { theme: 'dark' } }
const echoSettings = (args: unknown) => ({
  settings: (v.is(SettingsCall, args) && args.settings) || DARK_THEME
})

/** What the app answers to the commands that are its own rather than the document's. */
const APP_COMMANDS: Record<string, (args: unknown, graph: SceneGraph) => object> = {
  save_file: () => ({}),
  new_document: () => ({}),
  open_file: () => ({}),
  close_file: () => ({ closed: true }),
  activate_document: () => ({ activated: true }),
  undo: () => ({ applied: true, label: 'Agent: mock' }),
  redo: () => ({ applied: true, label: 'Agent: mock' }),
  list_settings: () => ({
    settings: [{ key: 'appearance.theme', value: 'dark', type: 'choice' }]
  }),
  get_settings: echoSettings,
  update_settings: echoSettings,
  list_documents: (_, graph) => {
    const pages = graph.getPages().map(({ id, name }) => ({ id, name }))
    const [current = { id: '', name: '' }] = pages
    const { documentId: id, documentName: name } = MOCK_DOCUMENT
    const shown = { current_page_id: current.id, current_page_name: current.name }
    return { documents: [{ id, name, active: true, unsaved: false, ...shown, pages }] }
  }
}

/** The app as the server sees it: a socket that runs what it is asked to on one document. */
export class MockBrowser {
  /** All that the server has asked, in order. */
  readonly requests: Array<{ command: string; args?: unknown }> = []
  /** Answers to give for a tool instead of running it, such as an image there is no way to draw. */
  readonly toolResults = new Map<string, unknown>()
  /** Answers to give for other commands, such as a document with unsaved changes. */
  readonly commandResults = new Map<string, unknown>()

  private constructor(
    readonly ws: WebSocket,
    readonly graph: SceneGraph
  ) {
    ws.on('message', (data) => {
      const request = v.safeParse(Request, String(data))
      if (request.success) void this.#answer(request.output)
    })
  }

  /** Connects to the server at `url` and announces the token. The server takes note in its time. */
  static async connect(url: string, graph: SceneGraph, token: string): Promise<MockBrowser> {
    const browser = new MockBrowser(await openSocket(url), graph)
    browser.ws.send(JSON.stringify({ type: 'register', token }))
    return browser
  }

  close = () => this.ws.close()

  async #answer({ id, command, args }: v.InferOutput<typeof Request>) {
    this.requests.push({ command, args })
    let outcome: object
    try {
      const result = await this.#run(command, args)
      // As the app does, a tool call reports the document and page it ran on.
      outcome = { ok: true, result, target: command === 'tool' ? this.#target() : undefined }
    } catch (error) {
      outcome = { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    this.ws.send(JSON.stringify({ type: 'response', id, ...outcome }))
  }

  #run(command: string, args: unknown): unknown {
    if (command === 'tool' && v.is(ToolCall, args)) return this.#runTool(v.parse(ToolCall, args))
    if (this.commandResults.has(command)) return this.commandResults.get(command)
    const own = Object.hasOwn(APP_COMMANDS, command) ? APP_COMMANDS[command] : undefined
    return own ? own(args, this.graph) : executeRPCCommand(this.graph, command, args ?? {})
  }

  async #runTool({ name, args }: v.InferOutput<typeof ToolCall>): Promise<unknown> {
    if (this.toolResults.has(name)) return this.toolResults.get(name)
    const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
    if (!tool) throw new Error(`Unknown tool: ${name}`)
    const result = await tool.execute(new FigmaAPI(this.graph), args)
    if (tool.mutates) computeAllLayouts(this.graph)
    return result
  }

  #target() {
    const [page] = this.graph.getPages()
    return {
      ...MOCK_DOCUMENT,
      path: '/designs/mock.fig',
      pageId: page.id,
      pageName: page.name,
      tokensHash: tokensFingerprint(this.graph)
    }
  }
}
