import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { toast, toastDuration } from '@/app/shell/ui'

function entryAt(index = 0) {
  const entry = toast.toasts.value[index]
  if (!entry) throw new Error(`Missing toast at index ${index}`)
  return entry
}

/** Toasts belong to the whole app, so another test may have left some. */
function clearToasts() {
  for (const entry of toast.toasts.value) toast.remove(entry.id)
  toast.clearHistory()
}
beforeEach(clearToasts)
afterEach(clearToasts)

describe('toast progress', () => {
  test('keeps a reported-progress toast open until progress clears', () => {
    const handle = toast.startProgress('Downloading Kalka 0.15.1')

    expect(entryAt().progress).toEqual({})
    expect(toastDuration(entryAt())).toBe(0)

    handle.update({ progress: { value: 5, max: 10 }, progressLabel: '50%' })
    expect(entryAt().progressLabel).toBe('50%')
    expect(toastDuration(entryAt())).toBe(0)

    handle.update({ progress: null, progressLabel: null })
    expect(entryAt().progress).toBeUndefined()
    expect(entryAt().progressLabel).toBeUndefined()
    expect(toastDuration(entryAt())).toBe(toast.TOAST_DURATION)
  })

  test('updates one toast in place instead of stacking every chunk', () => {
    const handle = toast.startProgress('Downloading Kalka 0.15.1')

    handle.update({ message: 'Downloading Kalka 0.15.1' })
    handle.update({ progressLabel: '42% · 9.6 MiB of 22.9 MiB' })

    expect(toast.toasts.value).toHaveLength(1)
    expect(entryAt().progressLabel).toBe('42% · 9.6 MiB of 22.9 MiB')
  })

  test('does not merge a repeated message into a progress toast', () => {
    const handle = toast.startProgress('Downloading Kalka 0.15.1')

    toast.info('Downloading Kalka 0.15.1')

    expect(toast.toasts.value).toHaveLength(2)
    expect(entryAt().progress).toEqual({})
    handle.dismiss()
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('errors keep their longer duration only without reported progress', () => {
    toast.warning('Storage workspace is offline')
    expect(toastDuration(entryAt())).toBe(toast.TOAST_DURATION)

    toast.error('Could not save the document')
    expect(toastDuration(entryAt())).toBe(toast.ERROR_TOAST_DURATION)
  })

  test('ignores updates to a toast that was trimmed away', () => {
    const dropped = toast.startProgress('First download')
    for (let index = 0; index < 5; index += 1) toast.startProgress(`Download ${index}`)

    expect(toast.toasts.value.map((entry) => entry.message)).not.toContain('First download')

    dropped.update({ progressLabel: 'ignored' })

    expect(toast.toasts.value.map((entry) => entry.progressLabel)).not.toContain('ignored')
  })
})

describe('toast duration', () => {
  test('a toast offering an action stays longer than a plain confirmation', () => {
    toast.info('Plain')
    const plain = toastDuration(entryAt())
    toast.info('With undo', { label: 'Undo', run: () => undefined })
    expect(toastDuration(entryAt())).toBeGreaterThan(plain)
  })
})

describe('notification bell', () => {
  test('shows one message at a time and keeps the others in the bell, newest first', () => {
    const progress = toast.startProgress('Downloading')
    toast.info('Link copied.')
    toast.info('Exported.')

    expect(toast.toasts.value.map((entry) => entry.message)).toEqual(['Downloading', 'Exported.'])
    expect(toast.history.value.map((entry) => entry.message)).toEqual(['Exported.', 'Link copied.'])
    expect(toast.unread.value).toBe(2)

    toast.markAllRead()
    expect(toast.unread.value).toBe(0)
    progress.dismiss()
  })

  test('keeps an offer answerable in the bell, but not an Undo that only means something now', () => {
    const answers: string[] = []
    toast.notify({
      message: 'Design system ready.',
      actions: [
        { label: 'Use for new designs', primary: true, run: () => answers.push('use') },
        { label: 'Undo', run: () => answers.push('undo') }
      ]
    })
    toast.info('Something else.')

    const [, offer] = toast.history.value
    expect(offer?.actions.map((action) => action.label)).toEqual(['Use for new designs'])

    if (offer?.actions[0]) toast.act(offer.id, offer.actions[0])
    expect(answers).toEqual(['use'])
    expect(toast.history.value[1]?.actions).toEqual([])
  })

  test('forgets an offer answered another way', () => {
    const id = toast.notify({
      message: 'Make the design system?',
      actions: [{ label: 'Make', primary: true, run: () => undefined }]
    })
    toast.forget(id)

    expect(toast.toasts.value).toEqual([])
    expect(toast.history.value).toEqual([])
  })

  test('a repeated message moves up as one unread entry', () => {
    toast.info('Offline.')
    toast.markAllRead()
    toast.info('Saved.')
    toast.info('Saved.')

    expect(toast.history.value.map((entry) => [entry.message, entry.read])).toEqual([
      ['Saved.', false],
      ['Offline.', true]
    ])
  })
})
