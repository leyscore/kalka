import { expect, test } from 'bun:test'

import { createCredentialAccessCheck } from '@/app/settings/credentials/preferences/access-check'

/** A check whose questions the test answers itself, in any order. */
function askedByHand() {
  const questions: ReturnType<typeof Promise.withResolvers<boolean>>[] = []
  const { check, invalidate, paused, checkFailed } = createCredentialAccessCheck(() => {
    const question = Promise.withResolvers<boolean>()
    questions.push(question)
    return question.promise
  })
  return {
    invalidate,
    ask: () => ({ done: check(), question: questions[questions.length - 1] }),
    seen: () => ({ paused: paused.value, failed: checkFailed.value })
  }
}

test('no answer is not a refusal, and the next answer replaces it', async () => {
  const access = askedByHand()
  const first = access.ask()
  first.question.reject(new Error('The app did not answer'))
  await first.done
  expect(access.seen()).toEqual({ paused: false, failed: true })
  const second = access.ask()
  second.question.resolve(true)
  await second.done
  expect(access.seen()).toEqual({ paused: true, failed: false })
})

test('an answer counts only when nothing was asked since', async () => {
  const access = askedByHand()
  const [slow, quick] = [access.ask(), access.ask()]
  quick.question.resolve(true)
  await quick.done
  slow.question.resolve(false)
  await slow.done
  expect(access.seen().paused).toBe(true)
})

test('an answer to a page that closed changes nothing', async () => {
  const access = askedByHand()
  const { done, question } = access.ask()
  access.invalidate()
  question.resolve(true)
  await done
  expect(access.seen()).toEqual({ paused: false, failed: false })
})
