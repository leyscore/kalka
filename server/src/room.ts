import { DurableObject } from 'cloudflare:workers'

import { COMMENT_SCHEMA, CommentQueue, decodeAcks, encodeQueuedComment, type QueuedComment } from './comments'
import {
  CLIENT_ROOM_SCHEMA,
  clientCommentOps,
  clientUserId,
  MAX_CLIENT_COMMENTS,
  type ClientComment,
  type ClientCommentRequest
} from './client-link'
import { randomId } from './crypto'
import { GitHubError, pullFolder, pushFolder, type GitSyncResult } from './git'
import { MAX_FILE_BYTES } from './http'
import type { Env, Role } from './env'
import { DEFAULT_VERSION_POLICY, staleAutoVersions, type VersionPolicy } from './versions'
import {
  decodeFrame,
  decodeU32,
  encodeAction,
  encodePeerEvent,
  encodeU32,
  encodeWelcome,
  FRAME_JOIN,
  FRAME_LEAVE,
  SERVER_COMMENT,
  SERVER_COMMENT_ACK,
  SERVER_COMPACT,
  SERVER_LOAD,
  SERVER_PEER,
  SERVER_PENDING,
  SERVER_SNAPSHOT,
  SYNC_REPLY,
  YJS_UPDATE
} from './protocol'

/** Rows hold at most 8 MB; documents are stored in parts well under that. */
const PART_BYTES = 1024 * 1024
/** Past either, the room asks an editor for a fresh snapshot to replace the log. */
const COMPACT_AFTER_UPDATES = 300
const COMPACT_AFTER_BYTES = 8 * 1024 * 1024
const COMPACT_RETRY_MS = 60_000
const TOUCH_EVERY_MS = 60_000
/**
 * A push to Git waits for saves to quiet down: Kalka saves every half minute while someone edits,
 * and one commit per pause reads better than one per save. It never waits past the second delay.
 */
const GIT_PUSH_QUIET_MS = 2 * 60_000
const GIT_PUSH_MAX_WAIT_MS = 10 * 60_000

export type GitSyncKind = 'push' | 'pull'

/** Close codes: the person may no longer open the room, or must reopen it with a new role. */
export const CLOSE_REVOKED = 4401
export const CLOSE_ROLE_CHANGED = 4403

/** `srv-load` items: the parts of the deflated snapshot, then log updates, then done. */
export const LOAD_SNAPSHOT_PART = 1
export const LOAD_UPDATE = 2
export const LOAD_DONE = 3

type Attachment = { peerId: string; userId: string; name: string; role: Role }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS log (seq INTEGER NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (seq, part));
CREATE TABLE IF NOT EXISTS snapshot (part INTEGER PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS file (part INTEGER PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS pending (part INTEGER PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS base (part INTEGER PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS version (id TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, part));
CREATE TABLE IF NOT EXISTS version_info (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT, by TEXT, size INTEGER NOT NULL);
`

/**
 * Version history, as Figma keeps one for every file: a version of the saved file every half
 * hour it is edited, versions named by hand, and the version kept before a restore. Which of
 * the automatic ones stay is the server's policy (versions.ts): the latest 50 unless it says
 * otherwise. Named ones, and those kept before a restore, stay until the document is erased.
 */
const AUTO_VERSION_EVERY_MS = 30 * 60 * 1000

/** Callers that still pass days of retention alone keep the default cap. */
function policyOf(policy: VersionPolicy | number | null | undefined): VersionPolicy {
  if (policy === undefined || policy === null) return DEFAULT_VERSION_POLICY
  return typeof policy === 'number' ? { ...DEFAULT_VERSION_POLICY, retentionDays: policy } : policy
}

export type VersionKind = 'auto' | 'named' | 'restore'

export interface VersionInfo {
  id: string
  createdAt: number
  kind: VersionKind
  /** A named version's name, or what a restore was about to replace. */
  label: string | null
  /** Who named it or restored. */
  by: string | null
  size: number
}

function withKind(kind: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 1)
  out[0] = kind
  out.set(data, 1)
  return out
}

function joinParts(parts: ArrayBuffer[]): Uint8Array {
  const size = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    out.set(new Uint8Array(part), at)
    at += part.byteLength
  }
  return out
}

/**
 * One document: it relays what editors send each other, and keeps the document so it opens
 * when nobody else is online. It never decodes the document: Kalka merges and compacts it, so
 * every message stays within the few milliseconds of CPU the free Workers plan allows.
 */
export class DocumentRoom extends DurableObject<Env> {
  private sql: SqlStorage
  private comments: CommentQueue
  private compactRequestedAt = 0
  private lastTouch = 0

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(SCHEMA)
    this.sql.exec(CLIENT_ROOM_SCHEMA)
    this.comments = new CommentQueue(this.sql)
  }

  private meta(key: string): string | undefined {
    const row = this.sql.exec('SELECT value FROM meta WHERE key = ?', key).toArray()[0]
    return row ? String(row.value) : undefined
  }

  private setMeta(key: string, value: string | number): void {
    this.sql.exec('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', key, String(value))
  }

  private numberMeta(key: string): number {
    return Number(this.meta(key) ?? 0)
  }

  private sockets(): { ws: WebSocket; info: Attachment }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const info = ws.deserializeAttachment() as Attachment | null
      return info ? [{ ws, info }] : []
    })
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 })
    }
    const documentId = request.headers.get('X-Kalka-Document') ?? ''
    if (documentId) this.setMeta('document', documentId)
    const directory = request.headers.get('X-Kalka-Directory')
    if (directory) this.setMeta('directory', directory)
    const info: Attachment = {
      peerId: randomId(12),
      userId: request.headers.get('X-Kalka-User') ?? '',
      name: decodeURIComponent(request.headers.get('X-Kalka-Name') ?? ''),
      role: (request.headers.get('X-Kalka-Role') as Role | null) ?? 'viewer'
    }
    const { 0: client, 1: server } = new WebSocketPair()
    const others = this.sockets()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(info)
    server.send(encodeWelcome(info.peerId, [SERVER_PEER, ...others.map((other) => other.info.peerId)]))
    for (const other of others) other.ws.send(encodePeerEvent(FRAME_JOIN, info.peerId))
    this.sendLoad(server)
    this.reportLive()
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Sends the stored document: the snapshot's parts, every update since, then done. */
  private sendLoad(ws: WebSocket): void {
    const send = (kind: number, data: Uint8Array) =>
      ws.send(encodeAction(SERVER_LOAD, SERVER_PEER, withKind(kind, data)))
    for (const row of this.sql.exec('SELECT data FROM snapshot ORDER BY part')) {
      send(LOAD_SNAPSHOT_PART, new Uint8Array(row.data as ArrayBuffer))
    }
    let seq: number | null = null
    let parts: ArrayBuffer[] = []
    for (const row of this.sql.exec('SELECT seq, part, data FROM log ORDER BY seq, part')) {
      if (seq !== null && row.seq !== seq) {
        send(LOAD_UPDATE, joinParts(parts))
        parts = []
      }
      seq = Number(row.seq)
      parts.push(row.data as ArrayBuffer)
    }
    if (seq !== null) send(LOAD_UPDATE, joinParts(parts))
    const pending = this.pendingVersion()
    if (pending) ws.send(this.pendingFrame(pending))
    send(LOAD_DONE, new Uint8Array())
    // Comments no editor has written into the document yet: editors merge them, viewers show them.
    for (const comment of this.comments.list()) ws.send(this.commentFrame(comment))
  }

  private commentFrame(comment: QueuedComment): Uint8Array {
    return encodeAction(SERVER_COMMENT, SERVER_PEER, encodeQueuedComment(comment))
  }

  /** A comment from anyone in the room, kept with who sent it and passed to everyone else. */
  private receiveComment(ws: WebSocket, info: Attachment, payload: Uint8Array): void {
    const comment = this.comments.add(info.userId, info.name, payload)
    if (!comment) return
    const frame = this.commentFrame(comment)
    for (const other of this.sockets()) if (other.ws !== ws) other.ws.send(frame)
  }

  /** The id of the version waiting to be applied, or null. */
  private pendingVersion(): string | null {
    const row = this.sql.exec('SELECT COUNT(*) AS parts FROM pending').toArray()[0]
    if (!row || Number(row.parts) === 0) return null
    return this.meta('pendingVersion') ?? 'pending'
  }

  private pendingFrame(version: string): Uint8Array {
    return encodeAction(SERVER_PENDING, SERVER_PEER, new TextEncoder().encode(version))
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message === 'string') return
    const info = ws.deserializeAttachment() as Attachment | null
    const frame = decodeFrame(new Uint8Array(message))
    if (!info || frame?.type !== 'action') return
    const { namespace, peer: target, payload } = frame
    const canEdit = info.role !== 'viewer'

    if (target === SERVER_PEER) {
      if (namespace === SERVER_SNAPSHOT && canEdit) this.takeSnapshot(payload)
      // Viewers comment too; only editors, who write comments into the document, acknowledge.
      else if (namespace === SERVER_COMMENT) this.receiveComment(ws, info, payload)
      else if (namespace === SERVER_COMMENT_ACK && canEdit) this.comments.acknowledge(decodeAcks(payload))
      return
    }
    // What the server sends in its own name is never relayed from someone else.
    if (namespace.startsWith('srv-')) return
    // Viewers follow along; what they would change never reaches anyone.
    if (!canEdit && (namespace === YJS_UPDATE || namespace === SYNC_REPLY)) return

    const out = encodeAction(namespace, info.peerId, payload)
    for (const other of this.sockets()) {
      if (other.ws === ws) continue
      if (target && other.info.peerId !== target) continue
      other.ws.send(out)
    }
    if (namespace === YJS_UPDATE && !target) this.store(payload)
  }

  private writeParts(table: 'log' | 'snapshot' | 'file' | 'pending' | 'base' | 'client_prototype', data: Uint8Array, seq?: number) {
    const count = Math.max(1, Math.ceil(data.length / PART_BYTES))
    for (let part = 0; part < count; part++) {
      const chunk = data.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)
      if (table === 'log') {
        this.sql.exec('INSERT INTO log (seq, part, data) VALUES (?, ?, ?)', seq, part, chunk)
      } else {
        this.sql.exec(`INSERT INTO ${table} (part, data) VALUES (?, ?)`, part, chunk)
      }
    }
  }

  private store(update: Uint8Array): void {
    const seq = this.numberMeta('nextSeq') + 1
    this.writeParts('log', update, seq)
    this.setMeta('nextSeq', seq)
    this.setMeta('logBytes', this.numberMeta('logBytes') + update.length)
    this.setMeta('logCount', this.numberMeta('logCount') + 1)
    this.touch()
    this.maybeCompact(seq)
  }

  /** The directory that lists this document: the server's own, or its tenant's. */
  private directory() {
    return this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName(this.meta('directory') ?? 'directory'))
  }

  private touch(hasFile?: boolean, fileSize?: number): void {
    const documentId = this.meta('document')
    const now = Date.now()
    if (!documentId || (hasFile === undefined && now - this.lastTouch < TOUCH_EVERY_MS)) return
    this.lastTouch = now
    const directory = this.directory()
    this.ctx.waitUntil(directory.touchDocument(documentId, hasFile, fileSize))
  }

  private maybeCompact(seq: number): void {
    const due =
      this.numberMeta('logCount') > COMPACT_AFTER_UPDATES ||
      this.numberMeta('logBytes') > COMPACT_AFTER_BYTES
    if (!due || Date.now() - this.compactRequestedAt < COMPACT_RETRY_MS) return
    const editor = this.sockets().find((socket) => socket.info.role !== 'viewer')
    if (!editor) return
    this.compactRequestedAt = Date.now()
    editor.ws.send(encodeAction(SERVER_COMPACT, SERVER_PEER, encodeU32(seq)))
  }

  /**
   * An editor's whole document, as it stood once it had applied every update up to `seq`:
   * it replaces the snapshot and those updates.
   */
  private takeSnapshot(payload: Uint8Array): void {
    const decoded = decodeU32(payload)
    if (!decoded || decoded.rest.length === 0) return
    const { value: seq, rest: snapshot } = decoded
    if (seq <= this.numberMeta('snapshotSeq') || seq > this.numberMeta('nextSeq')) return
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM snapshot')
      this.writeParts('snapshot', snapshot)
      this.sql.exec('DELETE FROM log WHERE seq <= ?', seq)
      const left = this.sql
        .exec('SELECT COUNT(DISTINCT seq) AS count, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM log')
        .toArray()[0]
      this.setMeta('logCount', Number(left?.count ?? 0))
      this.setMeta('logBytes', Number(left?.bytes ?? 0))
      this.setMeta('snapshotSeq', seq)
    })
    this.compactRequestedAt = 0
  }

  private leave(ws: WebSocket): void {
    const info = ws.deserializeAttachment() as Attachment | null
    if (!info) return
    ws.serializeAttachment(null)
    for (const other of this.sockets()) {
      if (other.ws !== ws) other.ws.send(encodePeerEvent(FRAME_LEAVE, info.peerId))
    }
    this.reportLive()
  }

  /** Tells the server's file list how many Kalka windows have this document open. */
  private reportLive(): void {
    const documentId = this.meta('document')
    if (!documentId) return
    const directory = this.directory()
    this.ctx.waitUntil(directory.setLive(documentId, this.sockets().length))
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.leave(ws)
    try {
      ws.close(code === 1005 ? 1000 : code, 'Closing')
    } catch {
      // Already closed.
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.leave(ws)
  }

  /**
   * The document saved as a Kalka file, which Kalka uploads now and then. With `pending`, the
   * file came from outside Kalka (WebDAV, a restore): it is also kept as a version Kalka
   * clients may apply, since the live document is the log, which this server never decodes.
   */
  putFile(
    data: ArrayBuffer,
    documentId: string,
    directory?: string,
    pending?: boolean,
    policy?: VersionPolicy | number | null
  ): void {
    this.setMeta('document', documentId)
    if (directory) this.setMeta('directory', directory)
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM file')
      this.writeParts('file', new Uint8Array(data))
      if (pending) {
        this.sql.exec('DELETE FROM pending')
        this.writeParts('pending', new Uint8Array(data))
        this.setMeta('pendingVersion', randomId(16))
      }
    })
    this.setMeta('fileSavedAt', Date.now())
    if (!pending && Date.now() - this.numberMeta('autoVersionAt') >= AUTO_VERSION_EVERY_MS) {
      this.keepVersion('auto')
      this.setMeta('autoVersionAt', Date.now())
      this.pruneVersions(policyOf(policy))
    }
    this.touch(true, data.byteLength)
    // Kalka windows that have the document open apply the new version without reopening it.
    const version = pending ? this.pendingVersion() : null
    if (version) for (const { ws } of this.sockets()) ws.send(this.pendingFrame(version))
  }

  private readParts(table: 'file' | 'pending' | 'base' | 'client_prototype'): ArrayBuffer | null {
    const parts = this.sql
      .exec(`SELECT data FROM ${table} ORDER BY part`)
      .toArray()
      .map((row) => row.data as ArrayBuffer)
    return parts.length ? joinParts(parts).buffer as ArrayBuffer : null
  }

  /**
   * Asks for a sync with the document's Git folder from an alarm: a push after saves quiet down,
   * a pull at once (GitHub said the branch changed).
   */
  async scheduleGitSync(kind: GitSyncKind, documentId: string, directory: string): Promise<void> {
    this.setMeta('document', documentId)
    this.setMeta('directory', directory)
    const now = Date.now()
    let at = now
    if (kind === 'pull') this.setMeta('gitPullDue', now)
    else {
      if (!this.meta('gitPushSince')) this.setMeta('gitPushSince', now)
      at = Math.min(now + GIT_PUSH_QUIET_MS, this.numberMeta('gitPushSince') + GIT_PUSH_MAX_WAIT_MS)
    }
    // A pull waiting to run goes first; a push never pushes it back.
    if (kind === 'push' && this.meta('gitPullDue') !== undefined && (await this.ctx.storage.getAlarm()) !== null) return
    await this.ctx.storage.setAlarm(at)
  }

  async alarm(): Promise<void> {
    const documentId = this.meta('document')
    if (!documentId) return
    const pull = this.meta('gitPullDue') !== undefined
    const push = this.meta('gitPushSince') !== undefined
    this.sql.exec("DELETE FROM meta WHERE key IN ('gitPullDue', 'gitPushSince')")
    if (pull) await this.gitSync('pull', documentId)
    if (push) await this.gitSync('push', documentId)
  }

  /**
   * Syncs the document with its Git folder now and records how it went. A pull keeps the file as
   * it was as a version, then hands the folder to Kalka as a version to apply, as a restore does.
   */
  async gitSync(kind: GitSyncKind, documentId: string, directory?: string): Promise<GitSyncResult> {
    this.setMeta('document', documentId)
    if (directory) this.setMeta('directory', directory)
    const stub = this.directory()
    const context = await stub.gitContext(documentId)
    if (!context) return { status: 'failed', commit: null, message: 'This file is not linked to GitHub.' }
    if (!context.access) {
      const message = 'Set a GitHub token in the server settings first.'
      await stub.recordGitSync(documentId, { error: message })
      return { status: 'failed', commit: null, message }
    }
    const file = this.readParts('file')
    try {
      if (kind === 'push') {
        if (!file) return { status: 'unchanged', commit: context.link.commit }
        const result = await pushFolder(context.access, context.link, new Uint8Array(file), `Update ${context.name} from Kalka`)
        if (result.status === 'conflict') {
          await stub.recordGitSync(documentId, { error: result.message ?? 'GitHub has changes to pull first.' })
          return { status: result.status, commit: result.commit, message: result.message }
        }
        await stub.recordGitSync(documentId, { commit: result.commit, fingerprint: result.fingerprint, error: null })
        return { status: result.status, commit: result.commit }
      }
      const result = await pullFolder(context.access, context.link, file ? new Uint8Array(file) : null, MAX_FILE_BYTES)
      if (result.status === 'failed') {
        await stub.recordGitSync(documentId, { error: result.message ?? 'Nothing to pull.' })
        return { status: result.status, commit: result.commit, message: result.message }
      }
      if (result.status === 'pulled' && result.archive) {
        const short = (result.commit ?? '').slice(0, 7)
        this.keepVersion('restore', `Before pulling ${short} from GitHub`, 'GitHub')
        this.putFile(result.archive.buffer as ArrayBuffer, documentId, undefined, true)
        await stub.setPending(documentId, 'GitHub')
      }
      await stub.recordGitSync(documentId, { commit: result.commit, fingerprint: result.fingerprint, error: null })
      return { status: result.status, commit: result.commit }
    } catch (error) {
      const message = error instanceof GitHubError || error instanceof Error ? error.message : 'The sync with GitHub failed.'
      await stub.recordGitSync(documentId, { error: message })
      return { status: 'failed', commit: null, message }
    }
  }

  getFile(): ArrayBuffer | null {
    return this.readParts('file')
  }

  /**
   * For a branch, the file it comes from as it was when the branch began or was last updated
   * from it: what Kalka compares both sides with, so a change made on one side is not read as
   * undoing the other's.
   */
  putBase(data: ArrayBuffer): void {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM base')
      this.writeParts('base', new Uint8Array(data))
    })
  }

  getBase(): ArrayBuffer | null {
    return this.readParts('base')
  }

  /** Size and save time of the Kalka file, without reading it. */
  fileInfo(): { size: number; savedAt: number } | null {
    const row = this.sql.exec('SELECT COUNT(*) AS parts, COALESCE(SUM(LENGTH(data)), 0) AS size FROM file').toArray()[0]
    if (!row || Number(row.parts) === 0) return null
    return { size: Number(row.size), savedAt: this.numberMeta('fileSavedAt') }
  }

  /** Keeps the saved file as a version; null when no file has been saved yet. */
  keepVersion(kind: VersionKind, label: string | null = null, by: string | null = null): VersionInfo | null {
    const data = this.readParts('file')
    if (!data) return null
    const info: VersionInfo = { id: randomId(16), createdAt: Date.now(), kind, label, by, size: data.byteLength }
    const bytes = new Uint8Array(data)
    this.ctx.storage.transactionSync(() => {
      const count = Math.max(1, Math.ceil(bytes.length / PART_BYTES))
      for (let part = 0; part < count; part++) {
        const chunk = bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)
        this.sql.exec('INSERT INTO version (id, part, data) VALUES (?, ?, ?)', info.id, part, chunk)
      }
      this.sql.exec(
        'INSERT INTO version_info (id, created_at, kind, label, by, size) VALUES (?, ?, ?, ?, ?, ?)',
        info.id,
        info.createdAt,
        kind,
        label,
        by,
        info.size
      )
    })
    return info
  }

  /** Deletes the automatic versions the policy no longer keeps; the others are never touched. */
  private pruneVersions(policy: VersionPolicy): void {
    const autos = this.sql
      .exec("SELECT id, created_at FROM version_info WHERE kind = 'auto'")
      .toArray()
      .map((row) => ({ id: String(row.id), createdAt: Number(row.created_at) }))
    const stale = staleAutoVersions(autos, policy, Date.now())
    if (stale.length === 0) return
    this.ctx.storage.transactionSync(() => {
      for (const id of stale) {
        this.sql.exec('DELETE FROM version WHERE id = ?', id)
        this.sql.exec('DELETE FROM version_info WHERE id = ?', id)
      }
    })
  }

  /** The document's versions, newest first, those past the server's policy gone. */
  listVersions(policy?: VersionPolicy | number | null): VersionInfo[] {
    this.pruneVersions(policyOf(policy))
    return this.sql
      .exec('SELECT id, created_at, kind, label, by, size FROM version_info ORDER BY created_at DESC')
      .toArray()
      .map((row) => ({
        id: String(row.id),
        createdAt: Number(row.created_at),
        kind: String(row.kind) as VersionKind,
        label: row.label === null ? null : String(row.label),
        by: row.by === null ? null : String(row.by),
        size: Number(row.size)
      }))
  }

  /**
   * What the document keeps, in bytes: its saved file, and its versions, of which those kept
   * automatically may be dropped to make room. For a host that counts storage; nothing here
   * limits it.
   */
  storageUsage(): { fileBytes: number; versionBytes: number; autoVersionBytes: number } {
    const file = this.sql.exec('SELECT COALESCE(SUM(LENGTH(data)), 0) AS size FROM file').toArray()[0]
    const versions = this.sql
      .exec("SELECT COALESCE(SUM(size), 0) AS size, COALESCE(SUM(CASE WHEN kind = 'auto' THEN size ELSE 0 END), 0) AS auto FROM version_info")
      .toArray()[0]
    return { fileBytes: Number(file?.size ?? 0), versionBytes: Number(versions?.size ?? 0), autoVersionBytes: Number(versions?.auto ?? 0) }
  }

  /**
   * Makes room: drops automatic versions, the oldest first, until `bytes` are freed or none is
   * left. Named versions and those kept before a restore are never dropped. Returns the bytes freed.
   */
  dropOldestAutoVersions(bytes: number): number {
    let freed = 0
    const autos = this.sql.exec("SELECT id, size FROM version_info WHERE kind = 'auto' ORDER BY created_at").toArray()
    this.ctx.storage.transactionSync(() => {
      for (const row of autos) {
        if (freed >= bytes) break
        this.sql.exec('DELETE FROM version WHERE id = ?', row.id)
        this.sql.exec('DELETE FROM version_info WHERE id = ?', row.id)
        freed += Number(row.size)
      }
    })
    return freed
  }

  getVersion(id: string): ArrayBuffer | null {
    const parts = this.sql
      .exec('SELECT data FROM version WHERE id = ? ORDER BY part', id)
      .toArray()
      .map((row) => row.data as ArrayBuffer)
    return parts.length ? (joinParts(parts).buffer as ArrayBuffer) : null
  }

  /**
   * Puts a version back: the file as it is now is kept first, under `before`, then the version
   * becomes the file and waits, as any version from outside Kalka does, for its editors to apply.
   */
  restoreVersion(id: string, documentId: string, before: string | null, by: string | null): boolean {
    const data = this.getVersion(id)
    if (!data) return false
    this.keepVersion('restore', before, by)
    this.putFile(data, documentId, undefined, true)
    return true
  }

  /** The version waiting to be applied, with its id, or null. */
  getPending(): { data: ArrayBuffer; version: string } | null {
    const data = this.readParts('pending')
    const version = this.pendingVersion()
    return data && version ? { data, version } : null
  }

  /**
   * Dismisses the waiting version; with `version`, only if it is still that one, so the Kalka
   * window that applies a version is the one whose dismissal went through. Returns whether a
   * version was dismissed.
   */
  clearPending(version?: string): boolean {
    const current = this.pendingVersion()
    if (!current || (version !== undefined && version !== current)) return false
    this.sql.exec('DELETE FROM pending')
    return true
  }

  /**
   * Someone lost access, or their role changed: their sockets close now, so nothing they send
   * afterwards is relayed or stored. With a new role they reconnect and take it from a new ticket.
   */
  revokeUser(userId: string, role: Role | null): void {
    for (const { ws, info } of this.sockets()) {
      if (info.userId !== userId || info.role === role) continue
      this.leave(ws)
      try {
        ws.close(role ? CLOSE_ROLE_CHANGED : CLOSE_REVOKED, role ? 'Role changed' : 'Access revoked')
      } catch {
        // Already closed.
      }
    }
  }

  /**
   * How the document is shared changed: every connection closes as when a role changes, and
   * reconnects with a ticket that gives the role the new setting allows.
   */
  reopenAll(): void {
    for (const { ws } of this.sockets()) {
      this.leave(ws)
      try {
        ws.close(CLOSE_ROLE_CHANGED, 'Sharing changed')
      } catch {
        // Already closed.
      }
    }
  }

  /** Closes every connection, as when the document goes to the trash; its content stays. */
  closeAll(): void {
    for (const { ws } of this.sockets()) {
      try {
        ws.close(4404, 'Document deleted')
      } catch {
        // Already closed.
      }
    }
  }

  // ---------- The client link: a prototype copy and what clients wrote on it ----------

  /** Keeps the prototype a client link serves, as JSON, replacing the one before. */
  putClientPrototype(data: ArrayBuffer, pageId: string, screenIds: string[]): void {
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM client_prototype')
      this.writeParts('client_prototype', new Uint8Array(data))
      // What a client's comment is pinned to, without reading the whole copy again.
      this.setMeta('clientPage', pageId)
      this.setMeta('clientScreens', JSON.stringify(screenIds))
    })
  }

  clientPrototype(): ArrayBuffer | null {
    return this.readParts('client_prototype')
  }

  /** The link is off: its prototype goes, and what clients wrote stays only in the document. */
  clearClientLink(): void {
    this.sql.exec('DELETE FROM client_prototype')
    this.sql.exec('DELETE FROM client_comments')
    this.sql.exec("DELETE FROM meta WHERE key IN ('clientPage', 'clientScreens')")
  }

  /** What clients wrote on the link, oldest first; `visitor`'s own are marked. */
  clientComments(visitor?: string): ClientComment[] {
    return this.sql
      .exec('SELECT * FROM client_comments ORDER BY created_at, id')
      .toArray()
      .map((row) => {
        const comment: ClientComment = {
          id: String(row.id),
          createdAt: Number(row.created_at),
          name: String(row.name),
          screenId: String(row.screen_id),
          x: Number(row.x),
          y: Number(row.y),
          text: String(row.text)
        }
        if (visitor && row.visitor === visitor) comment.mine = true
        return comment
      })
  }

  /**
   * A client's comment: kept for the link's page, and queued for the editors as a viewer's
   * comment is, stamped as a client's, so their Kalka writes it into the document. Null once
   * the link holds as many as it keeps.
   */
  addClientComment(request: ClientCommentRequest): ClientComment | null {
    const pageId = this.meta('clientPage')
    const screens: unknown = JSON.parse(this.meta('clientScreens') ?? '[]')
    if (!pageId || !Array.isArray(screens) || !screens.includes(request.screenId)) return null
    const row = this.sql.exec('SELECT COUNT(*) AS count FROM client_comments').toArray()[0]
    if (Number(row?.count ?? 0) >= MAX_CLIENT_COMMENTS) return null
    const comment: ClientComment = {
      id: randomId(16),
      createdAt: Date.now(),
      name: request.name,
      screenId: request.screenId,
      x: request.x,
      y: request.y,
      text: request.text
    }
    const queued = this.comments.add(clientUserId(request.visitor), request.name, clientCommentOps(comment, pageId))
    if (!queued) return null
    this.sql.exec(
      'INSERT INTO client_comments (id, created_at, visitor, name, screen_id, x, y, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      comment.id,
      comment.createdAt,
      request.visitor,
      comment.name,
      comment.screenId,
      comment.x,
      comment.y,
      comment.text
    )
    // Everyone in the room gets it now; whoever opens the file later gets it on load.
    const frame = this.commentFrame(queued)
    for (const { ws } of this.sockets()) ws.send(frame)
    return { ...comment, mine: true }
  }

  /** Closes every connection and erases the document. */
  async destroy(): Promise<void> {
    this.closeAll()
    await this.ctx.storage.deleteAll()
    this.sql.exec(SCHEMA)
    this.sql.exec(COMMENT_SCHEMA)
    this.sql.exec(CLIENT_ROOM_SCHEMA)
  }
}
