import { describe, expect, test } from 'bun:test'

import { readDesktopRunStatus } from '@/app/ai/chat/progress/desktop'

const status = {
  title: 'Building',
  detail: 'Hero',
  clock: '0:42',
  tokens: '',
  sections: '1 of 4 sections',
  remaining: '',
  short: '1/4  0:42',
  fraction: 0.25,
  soon: false,
  menu: { open: 'Show Kalka', float: 'Keep on top', unfloat: 'Hide', stop: 'Stop' }
}

describe('the floating progress', () => {
  test('reads the status the editor sent', () => {
    expect(readDesktopRunStatus(status)).toEqual(status)
  })

  test('shows nothing for what is not a status', () => {
    expect(readDesktopRunStatus(null)).toBeNull()
    expect(readDesktopRunStatus({ ...status, menu: undefined })).toBeNull()
  })
})
