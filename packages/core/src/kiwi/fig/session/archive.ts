import {
  figArchiveComponentUsePages,
  patchFigArchive,
  type FigArchiveRecordInfo,
  type FigPatchedArchiveInput,
  type FigRecordPatch
} from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

import type { FigSessionResponse } from '#core/kiwi/fig/session/protocol'

/** What can be asked of the `.fig` file a document was opened from: the terms, and the answer. */
export interface FigArchiveCalls {
  /** The file itself, in bytes of the caller's own. */
  original: { about: []; answer: Uint8Array }
  info: { about: []; answer: FigArchiveRecordInfo }
  /** The pages, by GUID, whose instances use these components, given by theirs. */
  componentPages: { about: [componentIds: string[]]; answer: string[] }
  /** The file with only some records replaced. */
  patch: { about: [patch: FigRecordPatch, input: FigPatchedArchiveInput]; answer: Uint8Array }
}
export type FigArchiveCall = keyof FigArchiveCalls

type Answers = { [Call in FigArchiveCall]: FigArchiveCalls[Call]['answer'] }

/** A call as it goes to the worker that holds the file. */
export type FigArchiveQuestion = {
  [Call in FigArchiveCall]: { call: Call; about: FigArchiveCalls[Call]['about'] }
}[FigArchiveCall]

/** The file in this thread's memory, which nothing writes to. */
export type FigArchive = {
  [Call in FigArchiveCall]: (...about: FigArchiveCalls[Call]['about']) => Answers[Call]
}

type RemoteCalls = {
  [Call in FigArchiveCall]: (...about: FigArchiveCalls[Call]['about']) => Promise<Answers[Call]>
}

/** The file, wherever it is kept, until the document closes. */
export interface FigArchiveAccess extends RemoteCalls {
  close(): void
}

const archives = new WeakMap<SceneGraph, FigArchiveAccess>()

export const figArchive = (graph: SceneGraph) => archives.get(graph)

export function registerFigArchive(graph: SceneGraph, archive: FigArchiveAccess): void {
  archives.set(graph, archive)
}

export function releaseFigArchive(graph: SceneGraph): void {
  const archive = archives.get(graph)
  archives.delete(graph)
  archive?.close()
}

/** The file in `bytes`. A reader takes `info` as it decodes the records, so it comes from there. */
export function openFigArchive(bytes: ArrayBuffer, info: FigArchiveRecordInfo): FigArchive {
  return {
    original: () => new Uint8Array(bytes.slice(0)),
    info: () => info,
    componentPages: (componentIds) => figArchiveComponentUsePages(bytes, componentIds),
    patch: (patch, input) => patchFigArchive(bytes, patch, input)
  }
}

/** Answers a call that came as a message. */
export function answerFigArchive<Call extends FigArchiveCall>(
  archive: FigArchive,
  { call, about }: { call: Call; about: FigArchiveCalls[Call]['about'] }
): Answers[Call] {
  return archive[call](...about)
}

/** A file held by this thread, where there is no worker or it is gone. */
export function localFigArchive(bytes: ArrayBuffer, info: FigArchiveRecordInfo): FigArchiveAccess {
  const archive = openFigArchive(bytes, info)
  return {
    original: async () => archive.original(),
    info: async () => archive.info(),
    componentPages: async (...about) => archive.componentPages(...about),
    patch: async (...about) => archive.patch(...about),
    close: () => undefined
  }
}

export interface WorkerFigArchiveAccess extends FigArchiveAccess {
  /** Stops the worker now, as giving up on a page does, and goes on without it. */
  dropWorker(): void
}

const askThread = <Call extends FigArchiveCall>(
  thread: RemoteCalls,
  call: Call,
  about: FigArchiveCalls[Call]['about']
): Promise<Answers[Call]> => thread[call](...about)

/** A call the worker has yet to answer. */
interface OpenCall {
  settle(reply: Extract<FigSessionResponse, { type: 'archive-answer' }>): void
  /** Asks this thread instead. */
  askHere(here: FigArchiveAccess): void
  refuse(reason: Error): void
}

/**
 * A file held by the worker that reads its pages, which goes on answering for it once there are
 * none left to read. When the worker fails or is stopped, `takeOver` gives the file to this
 * thread, which then also answers what the worker still owed.
 */
export function workerFigArchive(
  port: Pick<MessagePort, 'postMessage' | 'addEventListener' | 'close'>,
  worker: Pick<Worker, 'terminate' | 'addEventListener'>,
  takeOver: () => FigArchiveAccess
): WorkerFigArchiveAccess {
  const open = new Map<string, OpenCall>()
  let here: FigArchiveAccess | undefined
  let closed = false

  function takeAll(): OpenCall[] {
    const calls = [...open.values()]
    open.clear()
    return calls
  }

  function dropWorker() {
    if (here || closed) return
    here = takeOver()
    worker.terminate()
    for (const call of takeAll()) call.askHere(here)
  }

  worker.addEventListener('error', dropWorker)
  port.addEventListener('message', ({ data }: MessageEvent<FigSessionResponse>) => {
    if (data.type !== 'archive-answer') return
    const call = open.get(data.requestId)
    open.delete(data.requestId)
    call?.settle(data)
  })

  function ask<Call extends FigArchiveCall>(
    call: Call,
    ...about: FigArchiveCalls[Call]['about']
  ): Promise<Answers[Call]> {
    if (closed) return Promise.reject(new Error('The document closed'))
    if (here) return askThread(here, call, about)
    return new Promise((resolve, reject) => {
      const requestId = randomHex()
      open.set(requestId, {
        settle(reply) {
          if ('error' in reply) reject(new Error(reply.error))
          // The worker answers each call by its id, so this is the answer to this one.
          else resolve(reply.answer as Answers[Call])
        },
        askHere: (thread) => void askThread(thread, call, about).then(resolve, reject),
        refuse: reject
      })
      port.postMessage({ type: 'archive', requestId, question: { call, about } })
    })
  }

  return {
    original: () => ask('original'),
    info: () => ask('info'),
    componentPages: (...about) => ask('componentPages', ...about),
    patch: (...about) => ask('patch', ...about),
    dropWorker,
    close() {
      if (closed) return
      closed = true
      for (const call of takeAll()) call.refuse(new Error('The document closed'))
      if (here) return
      port.postMessage({ type: 'dispose' })
      port.close()
      worker.terminate()
    }
  }
}
