import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test'

import {
  connect,
  createPeer,
  ROOM_ID,
  share,
  shareLinkPath,
  startRelay,
  type Peer,
  type TestRelay
} from '#tests/helpers/collab/room'
import { EditorSession } from '#tests/helpers/editor/session'

export { ROOM_ID, SECOND_ROOM_ID } from '#tests/helpers/collab/room'

/** The local MCP server, which is not there for every browser of a test. */
const MCP_SERVER = '127.0.0.1:7600'

/** Someone with the app open in a browser of their own, who can be in a room with others. */
export class Visitor {
  readonly editor: EditorSession

  constructor(private readonly peer: Peer) {
    this.editor = new EditorSession(peer.page)
  }

  get page(): Page {
    return this.peer.page
  }

  /** Shares the open document, which makes the room. */
  async shareDocument(roomId = ROOM_ID): Promise<void> {
    await share(this.peer, roomId)
  }

  /** Comes into a room, in a tab of its own. */
  async enter(roomId = ROOM_ID): Promise<void> {
    await connect(this.peer, roomId)
  }

  /** Pastes a link, or a room's name, in the Share panel and joins it. */
  async pasteLink(link: string): Promise<void> {
    await this.page.getByTestId('collab-share-button').click()
    await this.page.getByTestId('collab-join-input').fill(link)
    await this.page.getByRole('button', { name: 'Join', exact: true }).click()
  }

  /** Loads the app again, and waits until it shows a document. */
  async reload(): Promise<void> {
    await this.page.reload()
    await this.editor.canvas.waitForInit()
  }

  /** The tabs of open documents. */
  get tabs(): Locator {
    return this.page.getByTestId('tabbar-tab')
  }

  /** How the room of the open tab goes, or nothing when the tab is in no room. */
  status(): Promise<string | null> {
    return this.page.evaluate(() => window.kalka?.test?.collab?.status() ?? null)
  }

  /** Expects this many others in the room of the open tab. */
  async expectOthers(count: number): Promise<void> {
    await expect
      .poll(() => this.page.evaluate(() => window.kalka?.test?.collab?.peerCount()))
      .toBe(count)
  }

  /** Puts a rectangle on the open document and returns its id. */
  async add(name: string): Promise<string> {
    const ids = await this.editor.arrange([
      { type: 'RECTANGLE', name, x: 160, y: 140, width: 120, height: 80 }
    ])
    return ids[name]
  }

  /** The name of a layer, or nothing when the open document has no such layer. */
  nameOf(id: string): Promise<string | undefined> {
    return this.page.evaluate((layer) => window.kalka?.getStore?.()?.graph.getNode(layer)?.name, id)
  }

  /** Expects the open document to hold a layer, once what others did has arrived. */
  async expectLayer(id: string, name: string): Promise<void> {
    await expect.poll(() => this.nameOf(id)).toBe(name)
  }

  /** What went wrong in the app so far. */
  errors(): string[] {
    return this.editor.crashes.filter((error) => !error.includes(MCP_SERVER))
  }

  /** Closes the browser. */
  async goAway(): Promise<void> {
    await this.peer.context.close()
  }
}

/** The people of one story, and the network between them. */
export class Company {
  private readonly present = new Set<Visitor>()

  constructor(
    private readonly browser: Browser,
    readonly network: TestRelay
  ) {}

  /** Someone opens the app, on an empty document or straight on the link of the shared room. */
  async arrives(name: string, { byLink = false } = {}): Promise<Visitor> {
    const options = byLink ? { path: shareLinkPath() } : {}
    const visitor = new Visitor(await createPeer(this.browser, name, this.network.url, options))
    this.present.add(visitor)
    return visitor
  }

  /** A host who shared their document and a guest who came in, once each sees the other. */
  async pair(): Promise<{ host: Visitor; guest: Visitor }> {
    const host = await this.arrives('Host')
    const guest = await this.arrives('Guest')
    await host.shareDocument()
    await guest.enter()
    for (const visitor of [host, guest]) await visitor.expectOthers(1)
    return { host, guest }
  }

  /** Someone closes their browser. Nothing must have gone wrong for them until then. */
  async leaves(visitor: Visitor): Promise<void> {
    this.present.delete(visitor)
    const errors = visitor.errors()
    await visitor.goAway()
    expect(errors).toEqual([])
  }

  /** Sends everyone home. */
  async disperse(): Promise<void> {
    for (const visitor of this.present) await visitor.goAway()
    await this.network.close()
  }

  /** Expects that nothing went wrong for anyone still here. */
  expectNoErrors(): void {
    expect([...this.present].flatMap((visitor) => visitor.errors())).toEqual([])
  }
}

/** A test with several people. Nothing may go wrong in anyone's app while it runs. */
export const test = base.extend<{ company: Company }>({
  company: async ({ browser }, use) => {
    const company = new Company(browser, await startRelay())
    try {
      await use(company)
      company.expectNoErrors()
    } finally {
      await company.disperse()
    }
  }
})

export { expect }
