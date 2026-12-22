import { mayHoldAssetReferences } from '@kalka/kiwi/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { deduplicateNodeChangePluginData } from '@kalka/kiwi/fig/parse'
import { decodeWhole } from '@kalka/kiwi/schema-runtime'

import { createSourceIndex, parentIdOf, type SourceIndex } from '../instance-overrides/source-index'
import { symbolOverridesOf } from '../instance-overrides/types'
import {
  assetIdsByKey,
  createTextStyleLookup,
  type TextStyleLookup
} from '../node-change/style/lookup'
import { applyStyleRefsToRecord } from '../node-change/style/refs'
import {
  createBindingNormalizer,
  resolveDocumentBindingReferences,
  type BindingReferenceDiagnostic
} from './bindings/references'
import { decodedLookup } from './decoded-lookup'
import { inheritComponentPropertyDefinitions, inheritFromAncestors } from './property-inheritance'

/** Gives the whole of a record that a document lists, which may list only its header. */
export type ReadWhole = (record: NodeChange) => NodeChange

/**
 * The records of a document, without those deleted from it. Whole, a record is ready to build
 * layers from: it names variables and styles by GUID, holds what its styles say, and has all of
 * the property definitions it takes from the layers around it.
 */
export interface DocumentRecords {
  listed: readonly NodeChange[]
  index: SourceIndex
  /** The variables the file names and has no copy of. */
  bindingDiagnostics: BindingReferenceDiagnostic[]
  textStyle: TextStyleLookup
  /** Reads records into a memory that lasts as long as the document, as components need. */
  keep: ReadWhole
  /** Makes a reader whose memory goes with it, for the pages of one step. */
  borrow(): ReadWhole
  /** Every record but variables, whole when it is read, to build components from. */
  components(): SourceIndex
}

export function isResource({ type }: NodeChange): boolean {
  return type === 'VARIABLE' || type === 'VARIABLE_SET'
}

function isLive({ phase }: NodeChange): boolean {
  return phase !== 'REMOVED'
}

/** Puts what styles say on a record, and on what an instance changes of its layers. */
function applyStyles(
  record: NodeChange,
  styles: SourceIndex['sources'],
  assets: ReturnType<typeof assetIdsByKey>
): void {
  applyStyleRefsToRecord(styles, record, assets)
  for (const override of symbolOverridesOf(record))
    applyStyles(override as NodeChange, styles, assets)
}

/** Records that are whole from the start, as those of a clipboard are. */
export function recordsInMemory(source: readonly NodeChange[]): DocumentRecords {
  const bindingDiagnostics: BindingReferenceDiagnostic[] = []
  const listed = resolveDocumentBindingReferences(source.filter(isLive), (diagnostic) =>
    bindingDiagnostics.push(diagnostic)
  )
  const index = createSourceIndex(listed)
  const { sources } = index
  inheritComponentPropertyDefinitions(listed, sources)
  const assets = assetIdsByKey(listed)
  for (const record of listed) applyStyles(record, sources, assets)
  const textStyle = createTextStyleLookup(sources, assets)
  const itself: ReadWhole = (record) => record
  return {
    listed,
    index,
    bindingDiagnostics,
    textStyle,
    keep: itself,
    borrow: () => itself,
    components: () => ({
      ...createSourceIndex(listed.filter((record) => !isResource(record))),
      textStyle
    })
  }
}

function decode(header: NodeChange): NodeChange {
  const record = decodeWhole(header) as NodeChange | undefined
  // A copy of a header is no longer tied to its bytes: it would pass for an empty record.
  if (!record) throw new Error('Record header has no archive bytes to read it whole')
  deduplicateNodeChangePluginData([record])
  return record
}

/**
 * Records left in the archive's bytes, of which the document lists the headers. Most records of a
 * design kit are never needed: a record is decoded when it is, each time a memory asks for it.
 */
class ArchiveRecords implements DocumentRecords {
  readonly listed: readonly NodeChange[]
  readonly index: SourceIndex
  readonly bindingDiagnostics: BindingReferenceDiagnostic[] = []
  readonly textStyle: TextStyleLookup
  readonly keep: ReadWhole

  private readonly kept = new Map<NodeChange, NodeChange>()
  private readonly nameVariables: ReturnType<typeof createBindingNormalizer>
  private readonly assets: ReturnType<typeof assetIdsByKey>
  private readonly styles: SourceIndex['sources']
  /** Records being made whole. One comes up again only when it is inside itself. */
  private readonly unfinished = new Set<NodeChange>()

  constructor(headers: readonly NodeChange[]) {
    this.listed = headers.filter(isLive)
    this.index = createSourceIndex(this.listed)
    this.nameVariables = createBindingNormalizer(this.listed)
    this.assets = assetIdsByKey(this.listed)
    this.keep = this.remembering(this.kept)
    this.styles = decodedLookup(this.index.sources, (header) =>
      header.styleType ? this.keep(header) : header
    )
    this.textStyle = createTextStyleLookup(this.styles, this.assets)
    // What a file lacks is known on opening. Only names of library variables may lack something,
    // so just the records that may hold one are read, and forgotten.
    for (const header of this.listed)
      if (mayHoldAssetReferences(header))
        this.nameVariables(decode(header), (diagnostic) => this.bindingDiagnostics.push(diagnostic))
  }

  borrow(): ReadWhole {
    return this.remembering(new Map())
  }

  components(): SourceIndex {
    const { sources, children } = createSourceIndex(
      this.listed.filter((record) => !isResource(record))
    )
    const siblings = new WeakMap<readonly NodeChange[], NodeChange[]>()
    const keepAll = (headers: readonly NodeChange[]) => {
      const records = siblings.get(headers) ?? headers.map(this.keep)
      siblings.set(headers, records)
      return records
    }
    return {
      sources: decodedLookup(sources, this.keep),
      children: decodedLookup(children, keepAll),
      textStyle: this.textStyle
    }
  }

  private remembering(memory: Map<NodeChange, NodeChange>): ReadWhole {
    const read: ReadWhole = (header) => {
      const known = this.kept.get(header) ?? memory.get(header)
      if (known) return known
      const record = this.prepare(header, read)
      memory.set(header, record)
      return record
    }
    return read
  }

  private prepare(header: NodeChange, read: ReadWhole): NodeChange {
    if (this.unfinished.has(header)) throw new Error('Cyclic component-property ancestry')
    this.unfinished.add(header)
    try {
      const record = decode(header)
      this.nameVariables(record)
      const around: NodeChange[] = []
      let parent = this.parentOf(header)
      while (parent) {
        around.push(read(parent))
        parent = this.parentOf(parent)
      }
      inheritFromAncestors(record, around)
      applyStyles(record, this.styles, this.assets)
      return record
    } finally {
      this.unfinished.delete(header)
    }
  }

  private parentOf(header: NodeChange): NodeChange | undefined {
    return this.index.sources.get(parentIdOf(header) ?? '')
  }
}

export function recordsInArchive(headers: readonly NodeChange[]): DocumentRecords {
  return new ArchiveRecords(headers)
}
