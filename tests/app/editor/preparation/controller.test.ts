import { describe, expect, test } from 'bun:test'

import { TimeoutError } from 'es-toolkit/error'

import {
  createEditorPreparationController,
  type PreparationOutcome,
  type PreparationStep,
  type PreparationsOptions
} from '@/app/editor/preparation/controller'
import type { EditorPreparation } from '@/app/editor/preparation/types'
import { createEditorStore } from '@/app/editor/session/create'

function setup(options: PreparationsOptions = {}) {
  const state: { preparation: EditorPreparation | null } = { preparation: null }
  const ended: PreparationOutcome[] = []
  const preparations = createEditorPreparationController(state, {
    onEnd: (outcome) => ended.push(outcome),
    ...options
  })
  return { state, ended, preparations }
}

/** Whether a promise has settled by the time everything already under way has run. */
async function hasSettled(promise: Promise<unknown>): Promise<boolean> {
  const pending = Symbol('pending')
  await Bun.sleep(0)
  return (await Promise.race([promise, Promise.resolve(pending)])) !== pending
}

describe('what a tab shows of its preparation', () => {
  test('says what is prepared and how far it is, then nothing', () => {
    const { state, preparations } = setup()
    const load = preparations.begin({ kind: 'document-open', subject: 'shop.fig' })
    const about = { kind: 'document-open', subject: 'shop.fig' } as const
    expect(state.preparation).toEqual({ ...about, phase: 'reading', detail: null, progress: null })

    load.update({ phase: 'resolving-fonts', detail: 'Geist', completed: 2, total: 7 })
    expect(state.preparation).toEqual({
      ...about,
      phase: 'resolving-fonts',
      detail: 'Geist',
      progress: { completed: 2, total: 7, unit: 'fonts' }
    })

    // A step says all there is to show: what the one before it said is gone.
    load.update({ phase: 'layout' })
    expect(state.preparation).toMatchObject({ phase: 'layout', detail: null, progress: null })

    load.complete()
    expect(state.preparation).toBeNull()
  })

  const counted: [Partial<PreparationStep>, EditorPreparation['progress']][] = [
    [
      { completed: 0, total: 3 },
      { completed: 0, total: 3, unit: 'pages' }
    ],
    [{ completed: 1, total: 0 }, null],
    [{ completed: null, total: 3 }, null],
    [{ total: 3 }, null]
  ]
  test.each(counted)('counts only what has both a count and an end: %j', (counts, progress) => {
    const { state, preparations } = setup()
    const load = preparations.begin({ kind: 'page-switch' })
    load.update({ phase: 'populating-page', unit: 'pages', ...counts })
    expect(state.preparation?.progress).toEqual(progress)
  })
})

describe('how a preparation ends', () => {
  test('only once, with the step it had reached', () => {
    const { ended, preparations } = setup()
    const load = preparations.begin({ kind: 'document-open' })
    load.update({ phase: 'decoding' })
    load.fail('decode-failed')
    load.complete()
    load.cancel()
    load.update({ phase: 'layout' })
    expect(ended).toEqual([
      {
        kind: 'document-open',
        outcome: 'failed',
        terminalPhase: 'decoding',
        failureCode: 'decode-failed',
        cancellationReason: null,
        durationMs: expect.any(Number)
      }
    ])
  })

  test('the next one stops it, and it can no longer touch what is shown', () => {
    const { state, ended, preparations } = setup()
    const first = preparations.begin({ kind: 'document-open' })
    const second = preparations.begin({ kind: 'page-switch', phase: 'populating-page' })
    expect(first.signal.aborted).toBe(true)
    expect(ended).toMatchObject([{ outcome: 'cancelled', cancellationReason: 'superseded' }])

    first.update({ phase: 'layout', detail: 'too late' })
    first.complete()
    expect(state.preparation).toMatchObject({ kind: 'page-switch', phase: 'populating-page' })
    expect(second.signal.aborted).toBe(false)
  })

  test('one that worked or failed is not told to stop', () => {
    const { preparations } = setup()
    const opened = preparations.begin({ kind: 'document-open' })
    opened.complete()
    const failed = preparations.begin({ kind: 'document-reload' })
    failed.fail('read-failed')
    preparations.dispose()
    expect([opened.signal.aborted, failed.signal.aborted]).toEqual([false, false])
  })

  test('the person can stop it, and so does closing its tab', () => {
    const { state, ended, preparations } = setup()
    preparations.begin({ kind: 'font-retry' }).cancel()
    const load = preparations.begin({ kind: 'storage-open' })
    preparations.dispose()
    expect(load.signal.aborted).toBe(true)
    expect(state.preparation).toBeNull()
    expect(ended.map((outcome) => outcome.cancellationReason)).toEqual(['user', 'tab-closed'])
  })

  test('two tabs prepare without a word to each other', () => {
    const [shop, blog] = [createEditorStore(), createEditorStore()]
    const shopLoad = shop.preparationController.begin({ kind: 'page-switch', subject: 'Shop' })
    const blogLoad = blog.preparationController.begin({ kind: 'font-retry', subject: 'Blog' })
    expect(shop.state.preparation?.subject).toBe('Shop')

    shop.dispose()
    expect(shopLoad.signal.aborted).toBe(true)
    expect(shop.state.preparation).toBeNull()
    expect(blogLoad.signal.aborted).toBe(false)
    expect(blog.state.preparation?.subject).toBe('Blog')
    blog.dispose()
  })
})

describe('waiting for the canvas', () => {
  test('lasts until it shows that version of the scene or a newer one', async () => {
    const { preparations } = setup()
    const load = preparations.begin({ kind: 'page-switch' })
    const shown = load.shown(7)
    preparations.acknowledgePresentation(6)
    expect(await hasSettled(shown)).toBe(false)
    preparations.acknowledgePresentation(8)
    expect(await hasSettled(shown)).toBe(true)
    // What was shown stays shown, whichever version the canvas tells of next.
    preparations.acknowledgePresentation(2)
    expect(await hasSettled(load.shown(8))).toBe(true)
  })

  test('ends with the preparation', async () => {
    const { preparations } = setup()
    const stopped = preparations.begin({ kind: 'page-switch' })
    const waits = stopped.shown(3)
    preparations.begin({ kind: 'page-switch' })
    expect(await hasSettled(waits)).toBe(true)
    expect(await hasSettled(stopped.shown(4))).toBe(true)
  })

  test('gives up on a canvas that never shows it', async () => {
    const { preparations } = setup({ showTimeoutMs: 1 })
    const load = preparations.begin({ kind: 'page-switch' })
    await expect(load.shown(1)).rejects.toThrow(TimeoutError)
  })
})
