import type { FigArchiveRecordInfo, FigSessionCheckpoint } from '@kalka/fig'
import type { FigPageManifestEntry } from '@kalka/kiwi/fig'

import type { ParseFigFileOptions } from '#core/io/formats/fig/read'
import type { SerializedSceneGraph } from '#core/kiwi/fig/parse/transfer'
import type { FigPopulationDelta } from '#core/kiwi/fig/population/delta'
import type {
  FigArchiveCall,
  FigArchiveCalls,
  FigArchiveQuestion
} from '#core/kiwi/fig/session/archive'

/** The first message to the worker that reads a file. Everything after it goes through `port`. */
export interface FigSessionOpenRequest {
  type: 'open'
  /** The file, handed over: the worker makes the second copy it needs itself. */
  buffer: ArrayBuffer
  port: MessagePort
  options?: Pick<ParseFigFileOptions, 'populate' | 'conversionWorkers'>
}

/** Asks for the layers of a page. */
export interface FigSessionPopulateRequest {
  type: 'populate'
  requestId: string
  pageId: string
  /** Only the next few artboards, not all that is left of the page. */
  step?: boolean
  /** The document keeps its layers packed, so they can come that way. */
  packs?: boolean
}

export type FigSessionRequest =
  | FigSessionPopulateRequest
  | { type: 'archive'; requestId: string; question: FigArchiveQuestion }
  /** Pages are loaded elsewhere from now on, so only the file is still needed. */
  | { type: 'retire' }
  | { type: 'dispose' }

/** What opening the file sends: its pages, its layers in parts, then the document around them. */
type Opened =
  | { type: 'page-manifest'; pages: FigPageManifestEntry[] }
  | { type: 'graph-nodes'; nodes: SerializedSceneGraph['nodes'] }
  | {
      type: 'graph'
      /** Without its layers, which came before it. Absent when the file cannot be read. */
      graph?: SerializedSceneGraph
      checkpoint?: FigSessionCheckpoint
      /** Known while the records are decoded, and needed to write the file back later. */
      archiveInfo?: FigArchiveRecordInfo
      error?: string
    }

/** What asking for a page sends. */
export type FigPopulationAnswer = { requestId: string } & (
  | {
      type: 'population-result'
      /** Whether this added any layer. */
      populated: boolean
      /** Whether the page now has them all. */
      pageComplete: boolean
      checkpoint: FigSessionCheckpoint
      delta: FigPopulationDelta
    }
  /** Sent about every second while the page loads, so that a long load is not taken for a stuck one. */
  | { type: 'population-progress' }
  | { type: 'population-error'; error: string }
)

type ArchiveAnswer = { type: 'archive-answer'; requestId: string } & (
  | { answer: FigArchiveCalls[FigArchiveCall]['answer'] }
  | { error: string }
)

export type FigSessionResponse = Opened | FigPopulationAnswer | ArchiveAnswer | { type: 'disposed' }
