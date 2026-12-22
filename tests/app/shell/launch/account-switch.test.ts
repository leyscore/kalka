import { expect, test } from 'bun:test'

import type { ServerAccountSummary } from '@/app/collab/server/account'
import { accountSwitch, askAccountSwitch } from '@/app/shell/launch/account-switch'

import { expectDefined } from '#tests/helpers/assert'

test('waits for the answer, and only the first one counts', async () => {
  const current = { email: 'ada@example.com', serverName: 'Studio' } as ServerAccountSummary
  const next = { email: 'eve@example.com', serverName: 'Elsewhere' } as ServerAccountSummary
  const agreed = askAccountSwitch(current, next)
  const request = expectDefined(accountSwitch.value, 'the question')
  expect(request.next.email).toBe('eve@example.com')
  // The confirm button answers, then the dialog it closes says no.
  request.answer(true)
  request.answer(false)
  expect(await agreed).toBe(true)
  expect(accountSwitch.value).toBeNull()
})
