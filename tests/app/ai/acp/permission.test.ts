import { afterEach, describe, expect, jest, test } from 'bun:test'

import type { PermissionOptionKind, RequestPermissionRequest } from '@agentclientprotocol/sdk'

import {
  currentPermission,
  permissionQueue,
  rejectCurrentPermission,
  requestPermissionFromUser,
  respondToPermission
} from '@/app/ai/acp/permission'
import { ACP_PERMISSION_TIMEOUT_MS } from '@/constants'

afterEach(() => {
  while (currentPermission.value) rejectCurrentPermission()
  jest.useRealTimers()
})

/** An agent asking to run a tool, offering answers named after their kind. */
function ask(toolCallId: string, ...kinds: PermissionOptionKind[]) {
  return askDuring(undefined, toolCallId, ...kinds)
}

/** The same, while `reply` is being written. */
function askDuring(
  reply: AbortSignal | undefined,
  toolCallId: string,
  ...kinds: PermissionOptionKind[]
) {
  const request: RequestPermissionRequest = {
    sessionId: 'session',
    options: kinds.map((kind) => ({ optionId: `${toolCallId}/${kind}`, kind, name: kind })),
    toolCall: { toolCallId, status: 'pending' }
  }
  return requestPermissionFromUser(request, reply).then(({ outcome }) =>
    outcome.outcome === 'selected' ? outcome.optionId : outcome.outcome
  )
}

const shown = () => currentPermission.value?.request.toolCall.toolCallId ?? null

describe('what an agent asks to be allowed', () => {
  test('is shown until it is answered, one at a time', async () => {
    expect(shown()).toBeNull()
    const first = ask('draw', 'allow_once', 'reject_once')
    const second = ask('erase', 'allow_once')
    expect(permissionQueue.value).toHaveLength(2)
    expect(shown()).toBe('draw')

    respondToPermission('draw/allow_once')
    expect(await first).toBe('draw/allow_once')
    expect(shown()).toBe('erase')

    respondToPermission('erase/allow_once')
    expect(await second).toBe('erase/allow_once')
    expect(shown()).toBeNull()
  })

  test('is refused with the answer that says no', async () => {
    const asked = ask('draw', 'allow_once', 'allow_always', 'reject_always')
    rejectCurrentPermission()
    expect(await asked).toBe('draw/reject_always')
  })

  test('is refused with the first answer when none says no, and an empty one when there is none', async () => {
    const asked = [ask('draw', 'allow_once', 'allow_always'), ask('erase')]
    rejectCurrentPermission()
    rejectCurrentPermission()
    expect(await Promise.all(asked)).toEqual(['draw/allow_once', ''])
  })

  test('is refused when nobody answers in time, and only then', async () => {
    jest.useFakeTimers()
    const answered = ask('draw', 'allow_once', 'reject_once')
    respondToPermission('draw/allow_once')
    const ignored = ask('erase', 'allow_once', 'reject_once')

    jest.advanceTimersByTime(ACP_PERMISSION_TIMEOUT_MS - 1)
    expect(shown()).toBe('erase')
    jest.advanceTimersByTime(1)
    expect(shown()).toBeNull()
    expect(await Promise.all([answered, ignored])).toEqual(['draw/allow_once', 'erase/reject_once'])
  })

  test('goes away with the reply it was asked in, and is not asked once that is over', async () => {
    const reply = new AbortController()
    const asked = askDuring(reply.signal, 'draw', 'allow_once')
    const other = ask('erase', 'allow_once')
    reply.abort()
    expect(await asked).toBe('cancelled')
    expect(shown()).toBe('erase')

    expect(await askDuring(reply.signal, 'draw', 'allow_once')).toBe('cancelled')
    respondToPermission('erase/allow_once')
    expect(await other).toBe('erase/allow_once')
  })

  test('answering nothing does nothing', () => {
    respondToPermission('draw/allow_once')
    rejectCurrentPermission()
    expect(permissionQueue.value).toEqual([])
  })
})
