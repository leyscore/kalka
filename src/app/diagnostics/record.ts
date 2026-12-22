import * as v from 'valibot'

import { diagnosticEventKind, type AttributesOf, type DiagnosticEventName } from './catalog'
import { describeDiagnosticError, type DiagnosticErrorInfo } from './error'
import { addToJournal } from './journal'
import { isDiagnosticsEnabled } from './settings'
import type { AIDiagnosticContext, DiagnosticLevel } from './types'

interface EventOptions extends AIDiagnosticContext {
  /** When the event is worse, or less bad, than its kind usually is. */
  level?: DiagnosticLevel
}

/** Writes an event down with the facts its schema names, unless diagnostics are switched off. */
function write(name: DiagnosticEventName, facts: unknown, options: EventOptions = {}): void {
  if (!isDiagnosticsEnabled()) return
  const { category, level, attributes } = diagnosticEventKind(name)
  const known = v.safeParse(attributes, facts)
  if (!known.success) {
    console.warn(`[Diagnostics] ${name} was not recorded: its facts are not as expected`)
    return
  }
  addToJournal({
    level,
    ...options,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    category,
    name,
    attributes: known.output
  })
}

export function recordDiagnostic<Name extends DiagnosticEventName>(
  name: Name,
  facts: AttributesOf<Name>,
  options?: EventOptions
): void {
  write(name, facts, options)
}

type FailureName = {
  [Name in DiagnosticEventName]: 'operation' extends keyof AttributesOf<Name> ? Name : never
}[DiagnosticEventName]

/** Writes down that something failed: what was being done, and the kind of error, not its text. */
export function recordFailure<Name extends FailureName>(
  name: Name,
  doing: Omit<AttributesOf<Name>, keyof DiagnosticErrorInfo>,
  error: unknown
): void {
  write(name, { ...doing, ...describeDiagnosticError(error) })
}
