import { afterEach, describe, expect, test } from 'bun:test'

import { chooseTauriOpenPaths, readTauriDesignFile } from '@/app/shell/menu/files'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

describe('opening files on the desktop', () => {
  test('offers every format it reads, several at once, and takes a closed dialog as none', async () => {
    let answer: string[] | null = ['/work/a.fig', '/work/b.pen']
    await mockTauriIPC((command, args) => {
      expect(command).toBe('plugin:dialog|open')
      const extensions = ['fig', 'kalka', 'pen', 'html', 'htm', 'xhtml', 'zip']
      expect(args).toEqual({
        options: { filters: [{ name: 'Design file', extensions }], multiple: true }
      })
      return answer
    })
    expect(await chooseTauriOpenPaths()).toEqual(['/work/a.fig', '/work/b.pen'])
    answer = null
    expect(await chooseTauriOpenPaths()).toEqual([])
  })

  test('reads a file by its path, and leaves one it does not know unread', async () => {
    const read: unknown[] = []
    await mockTauriIPC((command, args) => {
      read.push([command, args])
      return [...new TextEncoder().encode('{"version":1}')]
    })
    const file = await readTauriDesignFile('/work/poster.pen')
    expect([file.name, await file.text()]).toEqual(['poster.pen', '{"version":1}'])
    expect(read).toEqual([
      ['plugin:fs|read_file', { path: '/work/poster.pen', options: undefined }]
    ])
    await expect(readTauriDesignFile('/work/poster.sketch')).rejects.toThrow(
      'Unsupported document format: /work/poster.sketch'
    )
    expect(read).toHaveLength(1)
  })
})
