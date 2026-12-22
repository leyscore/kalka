import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { orderKeyBetween } from '@kalka/scene-graph/order-keys'

import { patchedRecord, type FigRecordFieldPatch } from './fields'

/**
 * What an edited document changes in the archive it was opened from: the records to write, by
 * GUID, and the records to drop. Records nobody touched stay as the archive saved them.
 */
export interface FigRecordPatch {
  /** Written in place of the archive's record with the same GUID, or added after the rest. */
  records: NodeChange[]
  /** Changed fields of records the archive holds, merged into them. */
  fields?: FigRecordFieldPatch[]
  /** Blobs the records add; their indices continue after the archive's. */
  blobs: Uint8Array[]
  /** Dropped together with every record below them. */
  removed: GUID[]
  /** The records hold every variable and collection, so the archive's are dropped. */
  replaceVariables: boolean
}

/** The part of a patch that concerns records rather than the blobs beside them. */
export type RecordChanges = Omit<FigRecordPatch, 'blobs'>

type Place = NodeChange['parentIndex']

/** What merging needs to know of a record: which one it is, where it goes and its type. */
export interface RecordHead {
  id: string | undefined
  type: string | undefined
  parentIndex: Place
}

/** A record of the archive, in whatever form its reader keeps records. */
export interface ArchivedRecord<Saved> extends RecordHead {
  saved: Saved
  record?: undefined
}

interface WrittenRecord extends RecordHead {
  record: NodeChange
}

/** A record of the merged document: one the archive saved, or one to write. */
export type MergedRecord<Saved> = ArchivedRecord<Saved> | WrittenRecord

export function idOfGuid(guid: GUID | undefined): string | undefined {
  return guid && guidToString(guid)
}

export function headOf(record: NodeChange): RecordHead {
  return { id: idOfGuid(record.guid), type: record.type, parentIndex: record.parentIndex }
}

function toWrite(record: NodeChange): WrittenRecord {
  return { ...headOf(record), record }
}

function parentOf(head: RecordHead): string | undefined {
  return idOfGuid(head.parentIndex?.guid)
}

function isVariable({ type }: RecordHead): boolean {
  return type === 'VARIABLE' || type === 'VARIABLE_SET'
}

/** The records at `roots` and below them, short of those in `staying` and what is below those. */
function recordsBelow(
  records: readonly RecordHead[],
  roots: readonly GUID[],
  staying: ReadonlySet<string>
): Set<string> {
  const below = new Set<string>()
  if (roots.length === 0) return below
  const childrenOf = new Map<string, string[]>()
  for (const record of records) {
    const parent = parentOf(record)
    if (!record.id || !parent) continue
    const siblings = childrenOf.get(parent)
    if (siblings) siblings.push(record.id)
    else childrenOf.set(parent, [record.id])
  }
  let level = roots.map(guidToString)
  while (level.length > 0) {
    const reached = level.filter((id) => !below.has(id) && !staying.has(id))
    for (const id of reached) below.add(id)
    level = reached.flatMap((id) => childrenOf.get(id) ?? [])
  }
  return below
}

/**
 * The records in the order given, save that one inside a record new to the document comes after
 * it, as readers expect parents first. Those whose new parents hold each other come last.
 */
function afterNewParents<Head extends RecordHead>(
  records: readonly Head[],
  isNew: (id: string) => boolean
): Head[] {
  const ordered: Head[] = []
  const placed = new Set<string>()
  const waitingFor = new Map<string, Head[]>()
  for (const record of records) {
    const next = [record]
    for (let current = next.pop(); current; current = next.pop()) {
      const parent = parentOf(current)
      if (parent && isNew(parent) && !placed.has(parent)) {
        const waiting = waitingFor.get(parent)
        if (waiting) waiting.push(current)
        else waitingFor.set(parent, [current])
        continue
      }
      ordered.push(current)
      if (!current.id) continue
      placed.add(current.id)
      const released = waitingFor.get(current.id) ?? []
      waitingFor.delete(current.id)
      for (const child of released.reverse()) next.push(child)
    }
  }
  return [...ordered, ...[...waitingFor.values()].flat()]
}

/**
 * The records with their variables placed: those the archive had go back to their places there,
 * and new ones follow the last child their parent then has, so no two share a position.
 */
function withVariablesPlaced<Saved>(
  records: ReadonlyArray<MergedRecord<Saved>>,
  savedPlaces: ReadonlyMap<string, Place>
): Array<MergedRecord<Saved>> {
  const lastUnder = new Map<string, string>()
  const added = new Set<MergedRecord<Saved>>()
  const kept = records.map((entry) => {
    if (entry.record && isVariable(entry)) {
      const place = entry.id ? savedPlaces.get(entry.id) : undefined
      if (!place) {
        added.add(entry)
        return entry
      }
      entry = toWrite({ ...entry.record, parentIndex: structuredClone(place) })
    }
    const parent = parentOf(entry)
    const position = entry.parentIndex?.position
    if (parent && position && position > (lastUnder.get(parent) ?? ''))
      lastUnder.set(parent, position)
    return entry
  })
  return kept.map((entry) => {
    const parent = parentOf(entry)
    if (!entry.record || !added.has(entry) || !parent || !entry.parentIndex) return entry
    const position = orderKeyBetween(lastUnder.get(parent) ?? null, null)
    lastUnder.set(parent, position)
    return toWrite({ ...entry.record, parentIndex: { ...entry.parentIndex, position } })
  })
}

/**
 * The archive's records with a patch merged in. Those it leaves alone keep their places, a
 * written one takes the place of the archive's, and new ones follow. `decode` reads a saved
 * record in full, which only those with patched fields need.
 */
export function mergeRecords<Saved>(
  archive: ReadonlyArray<ArchivedRecord<Saved>>,
  changes: RecordChanges,
  decode: (saved: Saved) => NodeChange
): Array<MergedRecord<Saved>> {
  const written = new Map<string, WrittenRecord>()
  for (const record of changes.records) {
    const entry = toWrite(record)
    if (entry.id) written.set(entry.id, entry)
  }
  const patches = new Map((changes.fields ?? []).map((patch) => [guidToString(patch.guid), patch]))

  // A record given a new place has left what is removed; one that was not goes with it.
  const staying = new Set(written.keys())
  for (const [id, { set }] of patches) if ('parentIndex' in set) staying.add(id)
  const removed = recordsBelow(archive, changes.removed, staying)

  const archived = new Set<string>()
  const savedPlaces = new Map<string, Place>()
  const merged: Array<MergedRecord<Saved>> = []
  for (const entry of archive) {
    const { id } = entry
    if (id === undefined) {
      if (!(changes.replaceVariables && isVariable(entry))) merged.push(entry)
      continue
    }
    archived.add(id)
    if (removed.has(id)) continue
    const patch = patches.get(id)
    if (patch && !written.has(id))
      written.set(id, toWrite(patchedRecord(decode(entry.saved), patch)))
    const replacement = written.get(id)
    if (changes.replaceVariables && isVariable(entry)) {
      savedPlaces.set(id, entry.parentIndex)
      if (replacement) merged.push(replacement)
    } else merged.push(replacement ?? entry)
  }

  const isNew = (id: string) => written.has(id) && !archived.has(id)
  for (const [id, entry] of written) if (isNew(id)) merged.push(entry)
  const ordered = afterNewParents(merged, isNew)
  return changes.replaceVariables ? withVariablesPlaced(ordered, savedPlaces) : ordered
}

/** Merge a patch into decoded archive records. */
export function patchFigRecords(
  archive: readonly NodeChange[],
  changes: RecordChanges
): NodeChange[] {
  const heads = archive.map((record) => ({ ...headOf(record), saved: record }))
  const merged = mergeRecords(heads, changes, (record) => record)
  return merged.map((entry) => entry.record ?? entry.saved)
}
