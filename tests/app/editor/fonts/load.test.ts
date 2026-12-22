import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { fontManager } from '@kalka/core/text'

import { listFamilies, listFonts, loadFont } from '@/app/editor/fonts'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const restore: (() => void)[] = []
afterEach(async () => {
  for (const undo of restore.splice(0)) undo()
  await clearTauriMocks()
})

function stub<Method extends 'listFamilyOptions' | 'loadFont'>(method: Method) {
  const spy = spyOn(fontManager, method)
  restore.push(() => spy.mockRestore())
  return spy
}

describe('the fonts of the computer, in the desktop app', () => {
  test('join the others, and count as installed when they are in both', async () => {
    await mockTauriIPC((command) =>
      command === 'list_system_fonts' ? [{ family: 'Geist', styles: ['Regular', 'Bold'] }] : null
    )
    stub('listFamilyOptions').mockResolvedValue([
      { family: 'Zilla', source: 'fontsource' },
      { family: 'Geist', source: 'fontsource' },
      { family: 'Abel', source: 'fontsource' }
    ])
    expect(await listFamilies()).toEqual([
      { family: 'Abel', source: 'fontsource' },
      { family: 'Geist', source: 'local' },
      { family: 'Zilla', source: 'fontsource' }
    ])
    expect(await listFonts()).toEqual([{ family: 'Geist', styles: ['Regular', 'Bold'] }])
  })

  test('are loaded by family and style', async () => {
    const asked: unknown[] = []
    await mockTauriIPC((command, args) => {
      asked.push([command, args])
      return new Uint8Array([1, 2, 3, 4]).buffer
    })
    const data = await loadFont('Installed Sans', 'Bold Italic')
    expect(data).toEqual(new Uint8Array([1, 2, 3, 4]).buffer)
    expect(asked).toEqual([
      ['load_system_font', { family: 'Installed Sans', style: 'Bold Italic' }]
    ])
    expect(fontManager.isStyleLoaded('Installed Sans', 'Bold Italic')).toBe(true)
  })

  test('are told apart from missing ones when they cannot be drawn', async () => {
    await mockTauriIPC(() =>
      Promise.reject(Object.assign(new Error('No outlines'), { code: 'unsupported-format' }))
    )
    expect(await fontManager.loadLocalFont('Bitmap Sans', 'Regular')).toBeNull()
    expect(fontManager.unavailableReason('Bitmap Sans', 'Regular')).toBe('unsupported-format')
    expect(fontManager.unavailableReason('Bitmap Sans', 'Bold')).toBeNull()
  })

  test('are looked for elsewhere when the computer has none', async () => {
    await mockTauriIPC(() => Promise.reject(new Error('No such font')))
    expect(await fontManager.loadLocalFont('Absent Sans', 'Regular')).toBeNull()
    expect(fontManager.unavailableReason('Absent Sans', 'Regular')).toBeNull()
  })
})

test('in a browser there are only those of the font manager', async () => {
  const options = [{ family: 'Geist', source: 'fontsource' }] as const
  stub('listFamilyOptions').mockResolvedValue([...options])
  expect(await listFamilies()).toEqual([...options])
  expect(await listFonts()).toEqual([])
  const load = stub('loadFont').mockResolvedValue(null)
  const { signal } = new AbortController()
  await loadFont('Geist', undefined, { characters: 'abc', signal })
  expect(load).toHaveBeenCalledWith('Geist', 'Regular', { characters: 'abc', signal })
})
