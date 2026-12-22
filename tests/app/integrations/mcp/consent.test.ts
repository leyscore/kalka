import { afterEach, describe, expect, test } from 'bun:test'

import { currentPermission, permissionQueue, respondToPermission } from '@/app/ai/acp/permission'
import { mayCall, needsConsent } from '@/app/integrations/mcp/consent'

const call = { server: 'Notion', tool: 'create_page', args: { title: 'Brief' } }

afterEach(() => {
  permissionQueue.value = []
})

describe('a tool of an outside server', () => {
  test('is asked about unless its server says it is safe for what the person allows', () => {
    expect(needsConsent(undefined, 'ask')).toBe(true)
    expect(needsConsent(undefined, 'auto')).toBe(true)
    expect(needsConsent({ destructiveHint: false }, 'auto')).toBe(false)
    expect(needsConsent({ destructiveHint: false }, 'ask')).toBe(true)
    expect(needsConsent({ readOnlyHint: true }, 'read')).toBe(false)
    expect(needsConsent(undefined, 'full')).toBe(false)
  })

  test('allowed until Kalka closes, it is not asked about again', async () => {
    const first = mayCall(call, 'ask')
    expect(currentPermission.value?.request.toolCall.rawInput).toEqual({ title: 'Brief' })
    respondToPermission('always')
    expect(await first).toBe(true)
    expect(await mayCall(call, 'ask')).toBe(true)
  })

  test('refused, it does not run', async () => {
    const asked = mayCall({ ...call, tool: 'delete_page' }, 'ask')
    respondToPermission('no')
    expect(await asked).toBe(false)
  })

  test('stopping the reply takes its question away', async () => {
    const stop = new AbortController()
    const asked = mayCall({ ...call, tool: 'move_page' }, 'ask', stop.signal)
    stop.abort()
    expect(await asked).toBe(false)
    expect(currentPermission.value).toBeNull()
  })
})
