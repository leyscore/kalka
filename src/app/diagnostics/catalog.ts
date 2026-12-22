import * as v from 'valibot'

import {
  EDITOR_PREPARATION_CANCEL_REASONS,
  EDITOR_PREPARATION_FAILURE_CODES,
  EDITOR_PREPARATION_KINDS,
  EDITOR_PREPARATION_PHASES
} from '@/app/editor/preparation/types'

import type { DiagnosticAttributes, DiagnosticCategory, DiagnosticLevel } from './types'

/** How long something took, coarse enough to say nothing about the document. */
export const DURATION_BUCKETS = [
  { name: 'under-100ms', belowMs: 100, shown: '< 100 ms' },
  { name: '100ms-1s', belowMs: 1000, shown: '0.1–1 s' },
  { name: '1s-5s', belowMs: 5000, shown: '1–5 s' },
  { name: '5s-30s', belowMs: 30_000, shown: '5–30 s' },
  { name: 'over-30s', belowMs: Infinity, shown: '> 30 s' }
] as const

const textOrNone = v.nullable(v.string())
const countOrNone = v.nullable(v.number())

/** What is kept of an error everywhere: enough to tell failures apart, none of its words. */
const errorKind = {
  errorName: v.string(),
  errorCode: textOrNone,
  retryable: v.nullable(v.boolean())
}

/** An error's own words, only where they are scrubbed and name code rather than content. */
const errorWords = { message: v.exactOptional(textOrNone), stack: v.exactOptional(textOrNone) }

function failureOf<const Operation extends string>(...operations: Operation[]) {
  return { operation: v.picklist(operations), ...errorKind }
}

interface EventKind {
  category: DiagnosticCategory
  level: DiagnosticLevel
  attributes: v.GenericSchema<DiagnosticAttributes>
}

/**
 * Every event the app records, and all that may be written down about it: what an event's schema
 * does not name is dropped before it is stored. Names are in stored events and in the reports
 * people send, so one that changes makes older events lose their label.
 */
export const DIAGNOSTIC_EVENTS = {
  'model.step.completed': {
    category: 'ai',
    level: 'info',
    attributes: v.object({
      provider: v.string(),
      model: v.string(),
      inputTokens: countOrNone,
      outputTokens: countOrNone,
      cacheReadTokens: countOrNone,
      cacheWriteTokens: countOrNone
    })
  },
  'chat.completed': {
    category: 'ai',
    level: 'info',
    attributes: v.object({ finishReason: textOrNone })
  },
  'chat.stopped': { category: 'ai', level: 'info', attributes: v.object({}) },
  'chat.failed': {
    category: 'ai',
    level: 'error',
    attributes: v.object({
      errorName: v.string(),
      errorCode: v.exactOptional(textOrNone),
      ...errorWords
    })
  },
  'tool.completed': {
    category: 'ai',
    level: 'info',
    attributes: v.object({
      tool: v.string(),
      durationMs: v.number(),
      mutates: v.boolean(),
      failed: v.boolean(),
      errorName: v.exactOptional(v.string()),
      ...errorWords
    })
  },
  'runtime.error': {
    category: 'runtime',
    level: 'error',
    attributes: v.object({
      source: v.picklist(['window', 'rejection', 'vue']),
      errorName: v.string(),
      errorCode: textOrNone,
      ...errorWords,
      info: textOrNone
    })
  },
  'editor.preparation.finished': {
    category: 'document',
    level: 'info',
    attributes: v.object({
      kind: v.picklist(EDITOR_PREPARATION_KINDS),
      outcome: v.picklist(['completed', 'cancelled', 'failed']),
      cancellationReason: v.nullable(v.picklist(EDITOR_PREPARATION_CANCEL_REASONS)),
      failureCode: v.nullable(v.picklist(EDITOR_PREPARATION_FAILURE_CODES)),
      terminalPhase: v.picklist(EDITOR_PREPARATION_PHASES),
      durationBucket: v.picklist(DURATION_BUCKETS.map(({ name }) => name))
    })
  },
  'document.operation.failed': {
    category: 'document',
    level: 'error',
    attributes: v.object({
      operation: v.picklist(['open', 'save', 'import', 'export']),
      format: v.picklist(['fig', 'kalka', 'pen', 'svg', 'dom-css', 'unknown']),
      ...errorKind
    })
  },
  'storage.operation.failed': {
    category: 'storage',
    level: 'error',
    attributes: v.object(failureOf('upload', 'download', 'delete', 'list'))
  },
  'mcp.connection.failed': {
    category: 'mcp',
    level: 'error',
    attributes: v.object(failureOf('connect', 'request', 'disconnect'))
  },
  'acp.transport.failed': {
    category: 'mcp',
    level: 'error',
    attributes: v.object(failureOf('start', 'message', 'settings', 'stop'))
  }
} satisfies Record<string, EventKind>

export type DiagnosticEventName = keyof typeof DIAGNOSTIC_EVENTS

/** What an event of this name says. */
export type AttributesOf<Name extends DiagnosticEventName> = v.InferOutput<
  (typeof DIAGNOSTIC_EVENTS)[Name]['attributes']
>

export function isDiagnosticEventName(name: string): name is DiagnosticEventName {
  return Object.hasOwn(DIAGNOSTIC_EVENTS, name)
}

/** The kind of an event, its schema known only as one that gives attributes. */
export function diagnosticEventKind(name: DiagnosticEventName): EventKind {
  return DIAGNOSTIC_EVENTS[name]
}
