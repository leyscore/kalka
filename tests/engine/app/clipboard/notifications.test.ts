import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { notifyClipboardImageResolution } from '@/app/editor/clipboard/notifications'
import { toast } from '@/app/shell/ui'

beforeEach(() => {
  toast.toasts.value = []
})

afterEach(() => {
  toast.toasts.value = []
})

describe('clipboard image notifications', () => {
  test('warns web users when pasted images cannot be fetched', () => {
    notifyClipboardImageResolution({ total: 2, missing: 2, fetchAttempted: false })

    expect(toast.toasts.value).toHaveLength(1)
    expect(toast.toasts.value[0]).toMatchObject({
      variant: 'warning',
      message:
        '2 images of the pasted design can’t load in the browser. The desktop app can bring them in.'
    })
  })

  test('shows an actionable desktop error for partial failures', () => {
    notifyClipboardImageResolution({ total: 3, missing: 1, fetchAttempted: true })

    expect(toast.toasts.value).toHaveLength(1)
    expect(toast.toasts.value[0]).toMatchObject({
      variant: 'error',
      message:
        'Figma didn’t give Kalka one of the images. See if you can still open the file it comes from, then try again.'
    })
  })
})
