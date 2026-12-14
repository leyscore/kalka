import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import {
  createDisplayRenderers,
  RENDERER_IDLE_MS,
  shareImageWrites
} from '@/app/storage/display-lists/renderers'

function renderer() {
  return { destroy: jest.fn(), trimImages: jest.fn() }
}

describe('display list renderer lifetime', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  test('keeps workers through overlapping reads, then retires and recreates them independently', async () => {
    const use = createDisplayRenderers(renderer)
    const pending = Promise.withResolvers<boolean>()
    const slow = use('4', async (drawer) => {
      await pending.promise
      return drawer
    })
    const fast = await use('4', async (drawer) => drawer)
    const old = await use('3.19', async (drawer) => drawer)
    expect(old).not.toBe(fast)
    jest.advanceTimersByTime(RENDERER_IDLE_MS)
    expect(fast.destroy).not.toHaveBeenCalled()
    expect(fast.trimImages).not.toHaveBeenCalled()
    expect(old.destroy).toHaveBeenCalledTimes(1)
    pending.resolve(true)
    expect(await slow).toBe(fast)
    expect(fast.trimImages).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(RENDERER_IDLE_MS - 1)
    expect(await use('4', async (drawer) => drawer)).toBe(fast)
    jest.advanceTimersByTime(1)
    expect(fast.destroy).not.toHaveBeenCalled()
    jest.advanceTimersByTime(RENDERER_IDLE_MS)
    expect(fast.destroy).toHaveBeenCalledTimes(1)
    expect(await use('4', async (drawer) => drawer)).not.toBe(fast)
    jest.advanceTimersByTime(RENDERER_IDLE_MS)
  })

  test('also retires a renderer after a failed draw', async () => {
    const drawer = renderer()
    const use = createDisplayRenderers(() => drawer)
    await expect(
      use('4', async () => {
        throw new Error('missing image')
      })
    ).rejects.toThrow('missing image')
    jest.advanceTimersByTime(RENDERER_IDLE_MS)
    expect(drawer.destroy).toHaveBeenCalledTimes(1)
  })
})

test('coalesces concurrent image writes and releases data URLs after both failure and success', async () => {
  const save = jest.fn(async (_source: string): Promise<string | null> => 'saved')
  save.mockResolvedValueOnce(null)
  const keep = shareImageWrites(save)
  const first = keep('data:image/png,large')
  expect(keep('data:image/png,large')).toBe(first)
  expect(await first).toBeNull()
  expect(await keep('data:image/png,large')).toBe('saved')
  expect(await keep('data:image/png,large')).toBe('saved')
  expect(save).toHaveBeenCalledTimes(3)
})
