import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { fontManager } from '@kalka/core/text'

import { listFamilies, listFonts, loadFont, preloadFonts } from '@/app/editor/fonts'
import { clearDownloadedFontCache, downloadedFontCacheSummary } from '@/app/editor/fonts/cache'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

describe('fonts installed on the computer', () => {
  test('are listed by the desktop app', async () => {
    const installed = [{ family: 'Desk Sans', styles: ['Regular', 'Bold'] }]
    await fakeDesktop({ list_system_fonts: installed })
    const online = spyOn(fontManager, 'listFamilyOptions').mockResolvedValue([])
    try {
      expect(await listFamilies()).toEqual([{ family: 'Desk Sans', source: 'local' }])
      expect(await listFonts()).toEqual(installed)
    } finally {
      online.mockRestore()
    }
  })

  test('are loaded, ready to draw with', async () => {
    const desktop = await fakeDesktop({ load_system_font: Uint8Array.of(1, 2, 3).buffer })
    const font = await loadFont('Desk Sans', 'Bold Italic')
    expect(font && new Uint8Array(font)).toEqual(Uint8Array.of(1, 2, 3))
    expect(desktop.calls[0].args).toEqual({ family: 'Desk Sans', style: 'Bold Italic' })
    expect(fontManager.isStyleLoaded('Desk Sans', 'Bold Italic')).toBe(true)
  })

  test('are looked for elsewhere when the computer has none', async () => {
    await fakeDesktop({})
    const found = Uint8Array.of(9).buffer
    const elsewhere = spyOn(fontManager, 'loadFont').mockResolvedValue(found)
    try {
      expect(await loadFont('Absent Sans', 'Regular')).toBe(found)
      expect(elsewhere.mock.calls).toEqual([['Absent Sans', 'Regular', '', undefined]])
    } finally {
      elsewhere.mockRestore()
    }
  })

  test('say so when their outlines cannot be drawn', async () => {
    await fakeDesktop({
      list_system_fonts: [],
      load_system_font: () => {
        throw { code: 'unsupported-format', message: 'Font outlines are in an unsupported format' }
      }
    })
    preloadFonts()
    expect(await fontManager.loadLocalFont('Odd Sans', 'Regular')).toBeNull()
    expect(fontManager.unavailableReason('Odd Sans', 'Regular')).toBe('unsupported-format')
    expect(fontManager.unavailableReason('Odd Sans', 'Bold')).toBeNull()
  })
})

describe('fonts kept after a download', () => {
  const FOLDER = 'cache/v1/font-cache/v1'

  test('are counted, with their weight and the date of the last one', async () => {
    const kept = (family: string, byteLength: number, updatedAt: number) => ({
      family,
      style: 'Regular',
      file: `${family}.ttf`,
      sha256: '',
      byteLength,
      updatedAt
    })
    const list = {
      updatedAt: 300,
      value: { version: 1, entries: { a: kept('Late', 10, 250), b: kept('Early', 25, 100) } }
    }
    const desktop = await fakeDesktop({
      'plugin:fs|read_file': [...new TextEncoder().encode(JSON.stringify(list))]
    })
    expect(await downloadedFontCacheSummary()).toEqual({
      count: 2,
      byteLength: 35,
      updatedAt: 250
    })
    expect(desktop.calls[0].args).toMatchObject({ path: `${FOLDER}/manifest` })
  })

  test('are none when nothing was ever kept', async () => {
    await fakeDesktop({})
    expect(await downloadedFontCacheSummary()).toEqual({
      count: 0,
      byteLength: 0,
      updatedAt: null
    })
  })

  test('are all removed at once', async () => {
    const desktop = await fakeDesktop({ 'plugin:fs|remove': null })
    await clearDownloadedFontCache()
    const { BaseDirectory } = await import('@tauri-apps/plugin-fs')
    expect(desktop.calls).toEqual([
      {
        command: 'plugin:fs|remove',
        args: { path: FOLDER, options: { baseDir: BaseDirectory.AppLocalData, recursive: true } }
      }
    ])
  })
})
