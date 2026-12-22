import { expect, test } from 'bun:test'

import { groupDiagnostics } from '#visual/document/diagnostics'

import type { InstancePathDiagnostic } from '@kalka/fig/instance-overrides'

const missing = (
  ownerId: string,
  localID: number,
  mainComponentId?: string
): InstancePathDiagnostic => ({
  ownerId,
  mainComponentId,
  path: [{ sessionID: 1, localID }],
  reason: 'missing-target'
})

test('counts repeats of one path, and keeps every distinct one', () => {
  const groups = groupDiagnostics([
    missing('1:1', 3),
    missing('1:1', 2),
    missing('1:1', 2),
    missing('1:9', 2),
    missing('1:1', 2, '1:3'),
    missing('1:1', 2, '1:4')
  ])
  expect(groups.map(({ occurrences }) => occurrences)).toEqual([2, 1, 1, 1, 1])
  expect(groups[0]).toEqual({ ...missing('1:1', 2), occurrences: 2 })
})
