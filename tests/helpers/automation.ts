import 'fake-indexeddb/auto'
import { afterEach, beforeEach } from 'bun:test'

import { BUILTIN_IO_FORMATS, IORegistry, parseFigFile } from '@kalka/core/io'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import { createTab, getActiveStore, getTabById } from '@/app/tabs'

import { expectDefined } from './assert'

type Args = Record<string, unknown>
type Look = Partial<SceneNode> & { inside?: string }

/** What the app answers: a result, and the document and page that it is about. */
interface Answer<Result> {
  ok: boolean
  result: Result
  target?: { documentId: string; documentName: string; pageId: string; tokensHash: string }
}

const { handleRequest } = createAutomationCommandHandlers(makeFigmaFromStore)

/** Sends a command to the app, as MCP and the CLI do. */
export async function ask<Result = Args>(command: string, args: Args = {}) {
  return (await handleRequest(getActiveStore(), command, args)) as Answer<Result>
}

/** A document open in a tab, for the commands that are about it. */
export class OpenDocument {
  private readonly tab: ReturnType<typeof createTab>

  constructor(graph?: SceneGraph) {
    this.tab = createTab(undefined, graph)
  }

  get id() {
    return this.tab.id
  }
  get store() {
    return this.tab.store
  }
  get graph() {
    return this.store.graph
  }
  /** The page on screen. */
  get page() {
    return this.store.state.currentPageId
  }
  get isOpen() {
    return getTabById(this.id) !== undefined
  }

  ask<Result = Args>(command: string, args: Args = {}) {
    return ask<Result>(command, { document_id: this.id, ...args })
  }

  /** Calls a tool, on the page on screen unless another is given, and returns its result. */
  async tool<Result = Args>(name: string, args: Args = {}, page = this.page): Promise<Result> {
    return (await this.ask<Result>('tool', { page_id: page, name, args })).result
  }

  /** Puts a layer in the document past its history, on the page on screen or `inside` another. */
  draw(type: SceneNode['type'], { inside = this.page, ...look }: Look = {}): string {
    return this.graph.createNode(type, inside, look).id
  }

  layer(id: string): SceneNode {
    return expectDefined(this.graph.getNode(id), `layer ${id}`)
  }

  names(parent = this.page): string[] {
    return this.graph.getChildren(parent).map(({ name }) => name)
  }
}

/** A `.fig` as the app opens it: its second page, which holds this frame, is not loaded yet. */
export async function openHalfLoaded(frame: Partial<SceneNode>) {
  const drawn = new SceneGraph()
  drawn.createNode('FRAME', drawn.getPages()[0].id, { name: 'First frame' })
  drawn.createNode('FRAME', drawn.addPage('Second').id, frame)
  const { data } = await new IORegistry(BUILTIN_IO_FORMATS).writeDocument('fig', drawn)
  const file = (data as Uint8Array).slice().buffer
  const doc = new OpenDocument(await parseFigFile(file, { populate: 'first-page' }))
  const [, second] = doc.graph.getPages()
  if (doc.names(second.id).length > 0) throw new Error('The second page is already loaded')
  return { doc, second: second.id }
}

/** What the app reads of a browser, for the tests of a file. Its frames never come. */
export function standInBrowser(): void {
  const nothing = () => undefined
  const frames = { requestAnimationFrame: () => 0, cancelAnimationFrame: nothing }
  const browser = {
    ...frames,
    window: {
      ...frames,
      innerWidth: 1024,
      innerHeight: 768,
      kalka: {},
      location: { href: 'http://localhost/' },
      addEventListener: nothing,
      removeEventListener: nothing
    },
    document: { fonts: { add: nothing, ready: Promise.resolve() } }
  }
  beforeEach(() => {
    Object.assign(globalThis, browser)
  })
  afterEach(() => {
    for (const name of Object.keys(browser)) Reflect.deleteProperty(globalThis, name)
  })
}
