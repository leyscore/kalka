import { describe, expect, test } from 'bun:test'

import { createExitApproval } from '@/app/document/close/exit'

/** An approval whose question gets these answers in turn; an Error is a question that fails. */
function approvalAnswered(...answers: (boolean | Error)[]) {
  const asked = { times: 0 }
  const approval = createExitApproval(async () => {
    const answer = answers[asked.times++]
    if (answer instanceof Error) throw answer
    return answer
  })
  return { approval, asked }
}

describe('approving the end of the app', () => {
  test('asks once for requests that come together, and never again once agreed', async () => {
    const { approval, asked } = approvalAnswered(true)
    const together = await Promise.all([approval.confirm(), approval.confirm()])
    expect(together).toEqual([true, true])
    expect(await approval.confirm()).toBe(true)
    expect(approval.isApproved()).toBe(true)
    expect(asked.times).toBe(1)
  })

  test('asks again after a refusal and after a failure', async () => {
    const { approval, asked } = approvalAnswered(false, new Error('Could not write'), true)
    expect(await approval.confirm()).toBe(false)
    expect(approval.isApproved()).toBe(false)
    await expect(approval.confirm()).rejects.toThrow('Could not write')
    expect(approval.isApproved()).toBe(false)
    expect(await approval.confirm()).toBe(true)
    expect(asked.times).toBe(3)
  })

  test('asks again when another window kept its documents', async () => {
    const { approval, asked } = approvalAnswered(true, true)
    await approval.confirm()
    approval.reset()
    expect(approval.isApproved()).toBe(false)
    await approval.confirm()
    expect(asked.times).toBe(2)
  })
})
