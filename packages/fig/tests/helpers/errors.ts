import { expect } from 'bun:test'

import { InstancePathError } from '#fig/instance-overrides/occurrence/path'
import type { InstancePathDiagnostic } from '#fig/instance-overrides/occurrence/types'
import { attempt } from 'es-toolkit/util'

/** Runs `find`, which must fail to follow a path for `reason`, and gives what the error tells of it. */
export function expectPathError(
  find: () => unknown,
  reason: InstancePathDiagnostic['reason']
): InstancePathDiagnostic {
  const failure = attempt<unknown, unknown>(find)[0]
  if (!(failure instanceof InstancePathError)) throw failure ?? new Error('The path was followed')
  expect(failure.diagnostic).toMatchObject({ reason })
  return failure.diagnostic
}
