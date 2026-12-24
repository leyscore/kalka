import type { UIMessage } from 'ai'
import { isEqual } from 'es-toolkit'
import { shallowReactive } from 'vue'

import type { UndoneCalls } from '@/app/ai/chat/context'
import { undoOf, type ReplyUndo } from '@/app/ai/chat/metadata'
import { currentRun } from '@/app/ai/tools'
import type { RunUndoCall } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'

interface TurnRecord {
  store: EditorStore
  /** The reply's edits, oldest first. */
  calls: readonly RunUndoCall[]
  /** The calls whose edit is undone, as the undo history last showed them. */
  undone: ReadonlySet<string>
}

/** By reply id. Kept in memory only, like the undo stacks these records point into. */
const turns = shallowReactive(new Map<string, TurnRecord>())
const undoListeners = new Set<(messageId: string, undone: readonly string[]) => void>()

/** How often each document's undo stack changed, for what reads it to be read again. */
const stackChanges = shallowReactive(new WeakMap<EditorStore, number>())

/** Hears of every undo and redo in a document, for as long as its store lives. */
function followStack(store: EditorStore): void {
  if (stackChanges.has(store)) return
  stackChanges.set(store, 0)
  store.onEditorEvent('history:changed', () => {
    stackChanges.set(store, (stackChanges.get(store) ?? 0) + 1)
    noticeUndoneCalls(store)
  })
}

/**
 * The calls whose edit is undone now. An edit that left the history keeps what it was last:
 * undone and then dropped by a later edit stays undone, applied and trimmed stays applied.
 */
function undoneNow({ store, calls, undone }: TurnRecord): Set<string> {
  return new Set(
    calls
      .filter(({ entry, toolCallId }) => {
        const state = store.undo.stateOf(entry)
        return state === 'undone' || (state === null && undone.has(toolCallId))
      })
      .map(({ toolCallId }) => toolCallId)
  )
}

/** Undo, Redo, or the chat's Revert and Restore changed which of a store's AI edits apply. */
function noticeUndoneCalls(store: EditorStore): void {
  for (const [messageId, turn] of turns) {
    if (turn.store !== store) continue
    const undone = undoneNow(turn)
    if (isEqual(undone, turn.undone)) continue
    turns.set(messageId, { ...turn, undone })
    for (const listener of undoListeners) listener(messageId, [...undone])
  }
}

/** Calls `listener` with a reply and its undone calls whenever the history changes them. */
export function onTurnUndoChanged(
  listener: (messageId: string, undone: readonly string[]) => void
): () => void {
  undoListeners.add(listener)
  return () => undoListeners.delete(listener)
}

export function recordTurn(
  messageId: string,
  store: EditorStore,
  calls: readonly RunUndoCall[]
): void {
  if (calls.length === 0) {
    turns.delete(messageId)
    return
  }
  followStack(store)
  const record: TurnRecord = {
    store,
    calls: [...calls],
    undone: new Set()
  }
  turns.set(messageId, { ...record, undone: undoneNow(record) })
}

/**
 * Records a reply's turn from its run once the run's last edit landed, so an edit a stopped
 * reply's tool finishes afterwards still belongs to it. Returns what the reply's message
 * keeps: its edits, those undone already, and those the run told the model about.
 */
export async function recordReplyTurn(
  messageId: string,
  store: EditorStore
): Promise<ReplyUndo | null> {
  const run = currentRun(store)
  await run.settled()
  recordTurn(messageId, store, run.undoCalls)
  const turn = turns.get(messageId)
  if (!turn) return null
  return {
    edits: turn.calls.map(({ tool, toolCallId }) => ({ tool, toolCallId })),
    undone: [...turn.undone],
    reported:
      run.reportedUndone.size > 0 ? { undone: [...run.reportedUndone], in: messageId } : undefined
  }
}

export interface TurnEdits {
  count: number
  undone: number
  /** Whether the edits still applied are the newest on the undo stack, so undoing them touches nothing else. */
  revertable: boolean
  /** Whether Redo would bring back exactly the undone edits next. */
  restorable: boolean
}

function split(turn: TurnRecord) {
  const undone = turn.calls.filter((call) => turn.undone.has(call.toolCallId))
  const applied = turn.calls.filter((call) => !turn.undone.has(call.toolCallId))
  return { undone, applied }
}

/**
 * What a reply edited and how much of it is still applied. It is computed again when the turn or
 * the document's undo stack changes.
 */
export function turnEdits(messageId: string): TurnEdits | null {
  const turn = turns.get(messageId)
  if (!turn) return null
  stackChanges.get(turn.store)
  const { undone, applied } = split(turn)
  const { undo } = turn.store
  // Undo takes the newest edit first, redo the oldest.
  const newestFirst = applied.toReversed()
  const isNext = (calls: RunUndoCall[], peek: (depth: number) => unknown) =>
    calls.length > 0 && calls.every(({ entry }, depth) => peek(depth) === entry)
  return {
    count: turn.calls.length,
    undone: undone.length,
    revertable: isNext(newestFirst, (depth) => undo.peekUndo(depth)),
    restorable: isNext(undone, (depth) => undo.peekRedo(depth))
  }
}

/** Takes a turn's edits back or forth, one entry of the undo stack each, if they are next on it. */
function replay(messageId: string, way: 'undo' | 'redo'): boolean {
  const turn = turns.get(messageId)
  const edits = turnEdits(messageId)
  if (!turn || !edits) return false
  if (way === 'undo' ? !edits.revertable : !edits.restorable) return false
  // Counted first: each step moves an edit from one side to the other.
  const steps = way === 'undo' ? edits.count - edits.undone : edits.undone
  for (let taken = 0; taken < steps; taken++) {
    if (way === 'undo') turn.store.undoAction()
    else turn.store.redoAction()
  }
  return true
}

/** Does nothing and returns false if other edits came after the reply's. */
export const revertTurn = (messageId: string): boolean => replay(messageId, 'undo')

/** Redoes the turn's undone edits while nothing has been edited since they were undone. */
export const restoreTurn = (messageId: string): boolean => replay(messageId, 'redo')

export function clearTurns(): void {
  turns.clear()
}

/** A reply whose undone edits changed since the model last heard, and how. */
export interface UndoReport {
  messageId: string
  undone: readonly string[]
  calls: UndoneCalls
}

/**
 * What a request after `messages` must tell the model about undone edits: for each reply,
 * those undone or redone since the model last heard. A report counts while the message that
 * carried it is still in `messages`; one being sent again is left out, so it is made again.
 */
export function undoToReport(messages: readonly UIMessage[]): UndoReport[] {
  const ids = new Set(messages.map((message) => message.id))
  return messages.flatMap((message) => {
    const undo = undoOf(message)
    if (!undo) return []
    const known = new Set(undo.reported && ids.has(undo.reported.in) ? undo.reported.undone : [])
    const now = new Set(undo.undone)
    const undone = undo.edits.filter(
      (call) => now.has(call.toolCallId) && !known.has(call.toolCallId)
    )
    const redone = undo.edits.filter(
      (call) => !now.has(call.toolCallId) && known.has(call.toolCallId)
    )
    if (undone.length === 0 && redone.length === 0) return []
    return [{ messageId: message.id, undone: undo.undone, calls: { undone, redone } }]
  })
}
