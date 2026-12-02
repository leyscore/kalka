import { DurableObject } from 'cloudflare:workers'

import type { Env } from '../env'
import type { DocumentRoom } from '../room'
import { captureWithBrowser } from './browser'
import loadEngine from './hosted/module'
import type { DocumentSession, GraphPeer, HostedEngine, ToolResult } from './hosted/types'

/** A document nobody's agent has used for this long is dropped from memory. */
const IDLE_MS = 5 * 60_000

/** What a tool call needs besides the tool: where the document is, and who calls. */
export interface EditorCall {
  /** The Durable Object name of the document's room, tenant included. */
  room: string
  /** The document's id and the name of the directory that lists it, for the room. */
  where: { document: string; directory: string }
  /** The room peer the agent's edits come from, so open tabs can tell them apart. */
  peerId: string
  /** False for a member who may only view the document: tools that change it are refused. */
  canEdit: boolean
  tool: string
  args: Record<string, unknown>
  pageId?: string
}

interface Open {
  room: string
  peer: GraphPeer
  session: DocumentSession
  /** The room's sequence this peer has applied up to. */
  seq: number
  /**
   * What the peer wrote itself while catching up, such as settling the layer tree: sent before
   * its next edit, since later updates build on it.
   */
  unsent: Uint8Array[]
}

function failure(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true }
}

/**
 * One document as remote agents edit it while its members' Kalka apps are closed: a member of
 * its room without an editor. It keeps the document in memory between calls, catches up with the
 * room before each one, runs the tool with Kalka's own code, and sends the edit to the room, where
 * every open tab receives it as a collaborator's.
 */
export class AgentEditor extends DurableObject<Env> {
  private open: Open | null = null
  private engine: HostedEngine | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private roomOf(name: string): DurableObjectStub<DocumentRoom> {
    return this.env.ROOMS.get(this.env.ROOMS.idFromName(name))
  }

  /** Runs one tool; calls on a document run one after another. */
  async run(call: EditorCall): Promise<ToolResult> {
    const run = this.queue.then(() => this.runNow(call))
    this.queue = run.catch(() => undefined)
    return run
  }

  private async runNow(call: EditorCall): Promise<ToolResult> {
    if (!loadEngine) return failure('This server cannot edit documents without the Kalka app.')
    this.engine ??= await loadEngine()
    const open = await this.catchUp(call.room, call.where)
    const { result, changed } = await open.session.run(call.tool, call.args, call.pageId)
    if (changed && !call.canEdit) {
      // The edit stays out of the room; the copy here is dropped so it does not linger.
      this.close()
      return failure('You can only view this document, so its layers stay as they are.')
    }
    if (changed) {
      const update = await open.peer.flush()
      if (update) open.unsent.push(update)
    }
    // Whatever the peer wrote, the agent's edit or a new document's first state, goes out now.
    if (call.canEdit) await this.send(open, call.peerId)
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS)
    return result
  }

  /** The document, opened from the room or brought up to date with what peers did since. */
  private async catchUp(room: string, where?: EditorCall['where']): Promise<Open> {
    const engine = this.engine
    if (!engine) throw new Error('No hosted engine')
    if (this.open && this.open.room !== room) this.close()
    const stub = this.roomOf(room)
    const state = await stub.peerState(this.open?.seq, where)
    let open = this.open
    if (!open || state.snapshot) {
      this.close()
      const peer = engine.createGraphPeer()
      const draw = this.env.BROWSER ? engine.drawWithBrowser(peer.graph, captureWithBrowser(this.env.BROWSER)) : undefined
      open = { room, peer, session: engine.createDocumentSession({ graph: peer.graph, draw }), seq: 0, unsent: [] }
      this.open = open
    }
    if (state.snapshot) open.peer.receive(engine.restore(state.snapshot))
    for (const update of state.updates) open.peer.receive(update)
    // A room nobody has written yet, such as one an agent has just created, gets its document.
    if (!state.snapshot && state.updates.length === 0 && state.seq === 0) open.peer.share()
    const settled = await open.peer.flush()
    if (settled) open.unsent.push(settled)
    open.seq = state.seq
    return open
  }

  /**
   * Sends the peer's edits. Its place in the room's log stays where it last read: a member's
   * edit may land between its reads and its sends, and it reads its own edits back harmlessly.
   */
  private async send(open: Open, peerId: string): Promise<void> {
    const engine = this.engine
    if (!engine || open.unsent.length === 0) return
    const room = this.roomOf(open.room)
    for (const update of open.unsent.splice(0)) await room.peerUpdate(update, peerId)
    // A document only agents edit has no editor to compact its log: this peer does, with
    // everything up to the sequence it has just read, so nothing a member wrote is folded away.
    if (await room.peerShouldCompact()) {
      const current = await this.catchUp(open.room)
      if (current.unsent.length === 0) await room.peerSnapshot(current.seq, engine.snapshot(current.peer.ydoc))
    }
  }

  private close(): void {
    this.open?.peer.dispose()
    this.open = null
  }

  async alarm(): Promise<void> {
    this.close()
  }
}
