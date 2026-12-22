import { describe, expect, test } from 'bun:test'

import {
  afterFailure,
  newJob,
  NOT_BEFORE_REPAIRED,
  queued,
  StorageSyncBlockedError,
  untilNextAttempt,
  type SyncJob
} from '@/app/storage/sync/job'

const NOW = 1_000_000
const upload = (revision = 1, canvasId = 'a') => newJob('putCanvas', canvasId, revision, NOW)

describe('queueing a job', () => {
  test('replaces the upload of an older save of the same document only', () => {
    const [older, newer, other] = [upload(1), upload(3), upload(1, 'b')]
    const picture = newJob('putThumb', 'a', 1, NOW)
    const job = upload(2)
    expect(queued([older, newer, other, picture], job)).toEqual([newer, other, picture, job])
  })

  test('keeps one picture and one deletion a document', () => {
    for (const type of ['putThumb', 'deleteCanvas'] as const) {
      const job = newJob(type, 'a', 1, NOW)
      expect(queued([newJob(type, 'a', 2, NOW), upload()], job).at(-1)).toBe(job)
      expect(queued([newJob(type, 'a', 2, NOW)], job)).toEqual([job])
    }
  })
})

test('the next attempt is when the first job is due, unless each waits for a person', () => {
  const at = (nextAttemptAt: number): SyncJob => ({ ...upload(), nextAttemptAt })
  expect(untilNextAttempt([at(NOW + 900), at(NOW + 400)], NOW)).toBe(400)
  expect(untilNextAttempt([at(NOW - 5)], NOW)).toBe(250)
  expect(untilNextAttempt([at(NOT_BEFORE_REPAIRED)], NOW)).toBeNull()
  expect(untilNextAttempt([], NOW)).toBeNull()
})

describe('after a failure', () => {
  const failed = (attempts: number, message = 'Timed out', type: SyncJob['type'] = 'putCanvas') =>
    afterFailure({ ...newJob(type, 'a', 1, NOW), attempts }, new Error(message), NOW)

  test.each([
    [0, 1_500],
    [1, 3_000],
    [5, 48_000],
    [6, 60_000]
  ])('a job tried %i times before waits %i ms, and up to a fifth more', (attempts, wait) => {
    const next = failed(attempts)
    expect(next?.attempts).toBe(attempts + 1)
    const waited = (next?.nextAttemptAt ?? 0) - NOW
    expect(waited).toBeGreaterThanOrEqual(wait)
    expect(waited).toBeLessThan(wait * 1.2)
  })

  test('a save is never given up, a picture is', () => {
    const parked = { attempts: 8, nextAttemptAt: NOT_BEFORE_REPAIRED }
    expect(failed(7)).toMatchObject(parked)
    expect(failed(7, 'Timed out', 'deleteCanvas')).toMatchObject(parked)
    expect(failed(7, 'Timed out', 'putThumb')).toBeNull()
  })

  test.each([
    'S3 request failed with status 403',
    'Status 401',
    'Access Denied',
    'Invalid access key',
    'Storage is not configured'
  ])('"%s" waits for someone to repair it', (message) => {
    expect(failed(0, message)?.nextAttemptAt).toBe(NOT_BEFORE_REPAIRED)
  })

  test('a workspace that is not set up does not count as an attempt', () => {
    expect(afterFailure(upload(), new StorageSyncBlockedError('Not here'), NOW)).toMatchObject({
      attempts: 0,
      nextAttemptAt: NOT_BEFORE_REPAIRED
    })
  })
})
