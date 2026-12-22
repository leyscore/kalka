import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { toast, toastDuration } from '@/app/shell/ui'

/** Toasts belong to the whole app, so another test may have left some. */
function startOver() {
  for (const { id } of toast.toasts.value) toast.remove(id)
  toast.clearHistory()
}
beforeEach(startOver)
afterEach(startOver)

const shown = () => toast.toasts.value.map(({ message }) => message)
const kept = () => toast.history.value.map(({ message }) => message)
/** How long the only toast stays. */
function stays() {
  expect(toast.toasts.value).toHaveLength(1)
  return toastDuration(toast.toasts.value[0])
}
const undo = { label: 'Undo', run: () => undefined }

describe('how long a toast stays', () => {
  test('depends on what there is to read, and to do', () => {
    toast.warning('Working offline')
    expect(stays()).toBe(toast.TOAST_DURATION)
    toast.error('Not saved')
    expect(stays()).toBe(toast.ERROR_TOAST_DURATION)
    expect(toast.ERROR_TOAST_DURATION).toBeGreaterThan(toast.TOAST_DURATION)
    toast.info('Deleted', undo)
    expect(stays()).toBeGreaterThan(toast.TOAST_DURATION)
  })

  test('is until the work it follows ends', () => {
    const work = toast.startProgress('Exporting')
    expect(stays()).toBe(0)
    work.update({ progress: { value: 1, max: 4 }, progressLabel: '25%' })
    expect(toast.toasts.value[0].progress).toEqual({ value: 1, max: 4 })
    expect(stays()).toBe(0)
    work.update({ message: 'Exported', progress: null, progressLabel: null })
    expect(shown()).toEqual(['Exported'])
    expect(toast.toasts.value[0]).toMatchObject({ progress: undefined, progressLabel: undefined })
    expect(stays()).toBe(toast.TOAST_DURATION)
  })
})

describe('work that is followed', () => {
  test('keeps a toast of its own, beside one that says the same', () => {
    const work = toast.startProgress('Exporting')
    toast.info('Exporting')
    expect(shown()).toEqual(['Exporting', 'Exporting'])
    work.dismiss()
    expect(toast.toasts.value.map(({ progress }) => progress)).toEqual([undefined])
  })

  test('is not brought back by an update when newer work took its place', () => {
    const first = toast.startProgress('Export 0')
    for (let index = 1; index <= 5; index++) toast.startProgress(`Export ${index}`)
    expect(shown()).not.toContain('Export 0')
    const before = shown()
    first.update({ message: 'Still here' })
    expect(shown()).toEqual(before)
  })
})

describe('the bell', () => {
  test('keeps the messages that others replaced, but not the work going on', () => {
    toast.startProgress('Exporting')
    toast.info('Copied')
    toast.info('Pasted')
    expect(shown()).toEqual(['Exporting', 'Pasted'])
    expect(kept()).toEqual(['Pasted', 'Copied'])
    expect(toast.unread.value).toBe(2)
    toast.markAllRead()
    expect(toast.unread.value).toBe(0)
  })

  test('has a message said twice in a row once, unread, at the top', () => {
    toast.info('Copied')
    toast.markAllRead()
    toast.info('Pasted')
    toast.info('Pasted')
    expect(kept()).toEqual(['Pasted', 'Copied'])
    expect(toast.unread.value).toBe(1)
  })

  test('still takes an answer, once, but no Undo: that was for the moment', () => {
    const answers: string[] = []
    const use = { label: 'Use it', primary: true, run: () => void answers.push('use') }
    toast.notify({ message: 'Colors found', actions: [use, undo] })
    toast.info('Copied')
    const offer = () => toast.history.value[1]
    const [answer, ...others] = offer().actions
    expect([answer.label, others]).toEqual(['Use it', []])
    toast.act(offer().id, answer)
    expect(answers).toEqual(['use'])
    expect(offer().actions).toEqual([])
  })

  test('lets go of an offer answered elsewhere', () => {
    toast.forget(toast.notify({ message: 'Colors found' }))
    expect([shown(), kept()]).toEqual([[], []])
  })
})
