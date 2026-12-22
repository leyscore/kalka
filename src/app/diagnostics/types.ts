import type { DiagnosticEventName } from './catalog'

/** The part of the app an event is about; Settings filters by it. Some are only in old events. */
export type DiagnosticCategory =
  | 'ai'
  | 'document'
  | 'mcp'
  | 'performance'
  | 'recovery'
  | 'renderer'
  | 'runtime'
  | 'storage'
  | 'sync'

export type DiagnosticLevel = 'debug' | 'info' | 'warning' | 'error'
export type DiagnosticValue = string | number | boolean | null
/** Short facts, never what the person wrote or drew. */
export type DiagnosticAttributes = Readonly<Record<string, DiagnosticValue>>

/** The conversation and the reply an event belongs to, for events of the agent. */
export interface AIDiagnosticContext {
  sessionId?: string
  runId?: string
}

/** One thing that happened, as it is stored and exported. */
export interface DiagnosticEvent extends AIDiagnosticContext {
  id: string
  /** When it happened, in epoch milliseconds. */
  timestamp: number
  category: DiagnosticCategory
  level: DiagnosticLevel
  /** A `DiagnosticEventName`, or one an older version of Kalka recorded. */
  name: DiagnosticEventName | (string & {})
  attributes: DiagnosticAttributes
  /** Only in events of older versions, which kept it apart from the attributes. */
  durationMs?: number
}
