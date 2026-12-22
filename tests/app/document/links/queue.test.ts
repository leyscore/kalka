import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { localeSetting } from '@kalka/vue'

import { openQueuedFiles, type QueuedFile } from '@/app/document/links/queue'
import { toast } from '@/app/shell/ui'

afterEach(() => {
  toast.toasts.value = []
  localeSetting.set(undefined)
})

/** Opens the queue; `broken` names the paths that fail. Returns what was opened, and how. */
async function open(files: QueuedFile[], broken: string[] = []): Promise<string[]> {
  const opened: string[] = []
  const take = async (how: string, path: string) => {
    if (broken.includes(path)) throw new Error('Not a Pencil file')
    opened.push(`${how} ${path}`)
  }
  await openQueuedFiles(
    files,
    { openPaths: () => [], selectByName: () => true, notify: () => undefined },
    {
      openPath: (path) => take('file', path),
      openLink: ({ path, node }) => take(`link to ${node} in`, path)
    }
  )
  return opened
}

describe('files the desktop was asked to open', () => {
  test('open in order, a link as a link and a file as a file', async () => {
    const files = [
      { path: '/work/first.pen', deepLink: false },
      { path: 'design/second.pen', node: 'Card', deepLink: true },
      { path: '\\\\?\\C:\\work\\third.pen', deepLink: false }
    ]
    expect(await open(files)).toEqual([
      'file /work/first.pen',
      'link to Card in design/second.pen',
      'file \\\\?\\C:\\work\\third.pen'
    ])
  })

  test('one that fails is reported by its name, and the next still opens', async () => {
    localeSetting.set('en')
    const logged = spyOn(console, 'error').mockImplementation(() => undefined)
    const files = [
      { path: 'C:\\work\\broken.pen', deepLink: false },
      { path: '/work/whole.pen', deepLink: false }
    ]
    expect(await open(files, ['C:\\work\\broken.pen'])).toEqual(['file /work/whole.pen'])
    logged.mockRestore()
    const messages = toast.toasts.value.map(({ message }) => message)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('broken.pen')
    expect(messages[0]).not.toContain('C:\\work')
  })
})
