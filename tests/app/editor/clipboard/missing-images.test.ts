import { afterEach, beforeEach, expect, test } from 'bun:test'

import { notifyClipboardImageResolution } from '@/app/editor/clipboard/notifications'
import { toast } from '@/app/shell/ui'

const clear = () => void (toast.toasts.value = [])
beforeEach(clear)
afterEach(clear)

test.each([
  [
    { total: 2, missing: 2, fetchAttempted: false },
    'warning',
    '2 images of the pasted design can’t load in the browser. The desktop app can bring them in.'
  ],
  [
    { total: 3, missing: 1, fetchAttempted: true },
    'error',
    'Figma didn’t give Kalka one of the images. See if you can still open the file it comes from, then try again.'
  ]
])('a paste with %o shows one %s that says what to do', (images, variant, message) => {
  notifyClipboardImageResolution(images)
  expect(toast.toasts.value.map((shown) => [shown.variant, shown.message])).toEqual([
    [variant, message]
  ])
})
