import { pick } from 'es-toolkit'

import type { AttributesOf } from '../catalog'
import { describeDiagnosticError, diagnosticErrorDetails, isInternalError } from '../error'
import { recordDiagnostic } from '../record'
import { isUsageEnabled } from '../settings'
import type { AIDiagnosticContext } from '../types'

export type { AIDiagnosticContext }

/** One request to a model and the tokens it took, which Settings › Usage adds up. */
export function recordModelStepCompleted(
  step: AttributesOf<'model.step.completed'>,
  context?: AIDiagnosticContext
): void {
  if (isUsageEnabled()) recordDiagnostic('model.step.completed', step, context)
}

export function recordChatCompleted(
  reply: AttributesOf<'chat.completed'>,
  context?: AIDiagnosticContext
): void {
  recordDiagnostic('chat.completed', reply, context)
}

/** The person stopped the reply before it finished. */
export function recordChatStopped(context?: AIDiagnosticContext): void {
  recordDiagnostic('chat.stopped', {}, context)
}

export function recordChatFailed(
  failure: AttributesOf<'chat.failed'>,
  context?: AIDiagnosticContext
): void {
  recordDiagnostic('chat.failed', failure, context)
}

type ToolCall = Pick<AttributesOf<'tool.completed'>, 'tool' | 'durationMs' | 'mutates' | 'failed'>

/**
 * One call of a tool, with what it threw, if anything. Models often call a tool wrongly: that is
 * a warning that keeps the error's name only, as its message quotes the call. A bug in Kalka is
 * an error, whose message and stack name code.
 */
export function recordToolCompleted(
  call: ToolCall,
  context?: AIDiagnosticContext,
  thrown?: unknown
): void {
  if (!call.failed) {
    recordDiagnostic('tool.completed', call, context)
  } else if (isInternalError(thrown)) {
    const words = pick(diagnosticErrorDetails(thrown), ['errorName', 'message', 'stack'])
    recordDiagnostic('tool.completed', { ...call, ...words }, { ...context, level: 'error' })
  } else {
    // A tool that answered `{ error }` threw nothing.
    const kind = thrown === undefined ? {} : pick(describeDiagnosticError(thrown), ['errorName'])
    recordDiagnostic('tool.completed', { ...call, ...kind }, { ...context, level: 'warning' })
  }
}
