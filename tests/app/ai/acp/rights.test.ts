import { describe, expect, test } from 'bun:test'

import type { RequestPermissionRequest, ToolKind } from '@agentclientprotocol/sdk'

import { sessionModeFor, standingAnswer } from '@/app/ai/acp/rights'

const wanting = (kind: ToolKind): RequestPermissionRequest => ({
  sessionId: 'session',
  toolCall: { toolCallId: 'call', kind },
  options: [
    { optionId: 'always', name: 'Always', kind: 'allow_always' },
    { optionId: 'once', name: 'Once', kind: 'allow_once' },
    { optionId: 'no', name: 'No', kind: 'reject_once' }
  ]
})

describe('what the person already answered', () => {
  test('asking first leaves every question to them', () => {
    const rights = { access: 'ask', web: 'ask' } as const
    for (const kind of ['read', 'edit', 'execute', 'fetch', 'other'] as const) {
      expect(standingAnswer(wanting(kind), rights)).toBeNull()
    }
  })

  test('full access allows once, so a change of mind counts from the next call', () => {
    expect(standingAnswer(wanting('execute'), { access: 'full', web: 'ask' })).toBe('once')
  })

  test('looking only refuses whatever is not reading, also a call of no known kind', () => {
    const rights = { access: 'read', web: 'on' } as const
    expect(standingAnswer(wanting('edit'), rights)).toBe('no')
    expect(standingAnswer(wanting('execute'), rights)).toBe('no')
    expect(standingAnswer(wanting('other'), rights)).toBe('no')
    const unnamed = { ...wanting('edit'), toolCall: { toolCallId: 'call' } }
    expect(standingAnswer(unnamed, rights)).toBe('no')
    expect(standingAnswer(wanting('read'), rights)).toBeNull()
  })

  test('the web follows its own choice, whatever the access', () => {
    expect(standingAnswer(wanting('fetch'), { access: 'full', web: 'off' })).toBe('no')
    expect(standingAnswer(wanting('fetch'), { access: 'full', web: 'ask' })).toBeNull()
    expect(standingAnswer(wanting('fetch'), { access: 'read', web: 'on' })).toBe('once')
  })
})

test('a session keeps its own mode when the agent does not offer the wanted one', () => {
  const offered = [{ id: 'default', name: 'Manual' }]
  expect(sessionModeFor('claude-code', 'ask', offered)).toBe('default')
  expect(sessionModeFor('claude-code', 'full', offered)).toBeNull()
})
