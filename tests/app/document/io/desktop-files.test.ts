import { afterEach, describe, expect, test } from 'bun:test'

import { ensureTauriParentDirectory } from '@/app/automation/bridge/file-handlers'
import { saveExportedFile } from '@/app/document/export/files'
import { readReloadSource } from '@/app/document/io/reload-source'
import { chooseTauriFigSavePath } from '@/app/document/io/save-targets'
import { watchTauriFile } from '@/app/document/io/watch-targets'
import { createDocumentWriter } from '@/app/document/io/write'
import { chooseTauriOpenPaths, readTauriDesignFile } from '@/app/shell/menu/files'

import { repoPath } from '#tests/helpers/paths'
import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

describe('files the desktop app opens', () => {
  test('are chosen among the formats Kalka reads, several at once', async () => {
    const chosen = ['/work/a.fig', '/work/b.pen']
    const desktop = await fakeDesktop({ 'plugin:dialog|open': chosen })
    expect(await chooseTauriOpenPaths()).toEqual(chosen)
    expect(desktop.calls[0].args).toEqual({
      options: {
        multiple: true,
        filters: [
          {
            name: 'Design file',
            extensions: ['fig', 'kalka', 'pen', 'html', 'htm', 'xhtml', 'zip']
          }
        ]
      }
    })
  })

  test('are read under their own name, unless Kalka cannot read them', async () => {
    await memoryFileSystem({ '/work/b.pen': '{"a":1}', '/work/c.sketch': 'x' })
    const file = await readTauriDesignFile('/work/b.pen')
    expect([file.name, await file.text()]).toEqual(['b.pen', '{"a":1}'])
    await expect(readTauriDesignFile('/work/c.sketch')).rejects.toThrow(
      'Unsupported document format: /work/c.sketch'
    )
  })

  test('are read again from the same place', async () => {
    const files = await memoryFileSystem()
    files.set('/work/a.fig', await Bun.file(repoPath('tests/fixtures/circle-text.fig')).bytes())
    const source = { documentName: 'a', format: 'fig', fileHandle: null } as const
    const graph = await readReloadSource({ ...source, filePath: '/work/a.fig' })
    expect(graph?.getPages().map(({ name }) => name)).toEqual(['Page 1'])
    expect(await readReloadSource({ ...source, filePath: null })).toBeNull()
  })
})

describe('files the desktop app writes', () => {
  test('hold the document, whose saved version is noted', async () => {
    const files = await memoryFileSystem()
    const saved: number[] = []
    const writeWith = (onWriteSuccess?: () => Promise<void>) =>
      createDocumentWriter({
        state: { documentName: 'Poster' },
        getFilePath: () => '/work/poster été.fig',
        getFileHandle: () => null,
        getStorageBinding: () => null,
        setSavedVersion: (version) => saved.push(version),
        setLastWriteTime: () => undefined,
        onWriteSuccess
      })
    expect(await writeWith()(Uint8Array.of(1, 2, 3), 42)).toBe(true)
    expect(files.get('/work/poster été.fig')).toEqual(Uint8Array.of(1, 2, 3))

    // The file is written: that its recovery copy cannot be cleaned up changes nothing.
    const blocked = writeWith(() => Promise.reject(new Error('Storage is blocked')))
    expect(await blocked(Uint8Array.of(4), 43)).toBe(true)
    expect(saved).toEqual([42, 43])
  })

  test('go where the person chooses, as .fig or .kalka', async () => {
    const desktop = await fakeDesktop({ 'plugin:dialog|save': '/work/poster.fig' })
    expect(await chooseTauriFigSavePath()).toBe('/work/poster.fig')
    expect(desktop.calls[0].args).toEqual({
      options: {
        defaultPath: 'Untitled.fig',
        filters: [
          { name: 'Figma file', extensions: ['fig'] },
          { name: 'Kalka file', extensions: ['kalka'] }
        ]
      }
    })
  })

  test.each([
    ['/work/logo.png', true],
    [null, false]
  ])('are exports, saved at %p', async (chosen, saved) => {
    const desktop = await fakeDesktop({
      'plugin:dialog|save': chosen,
      'plugin:fs|write_file': null
    })
    const image = Uint8Array.of(1, 2, 3)
    const download = () => {
      throw new Error('Downloaded as a browser does')
    }
    expect(await saveExportedFile(image, 'Logo@1x.png', 'PNG', '.png', 'image/png', download)).toBe(
      saved
    )

    const [dialog, ...writes] = desktop.calls
    expect(dialog.args).toEqual({
      options: { defaultPath: 'Logo@1x.png', filters: [{ name: 'PNG', extensions: ['png'] }] }
    })
    expect(writes).toHaveLength(saved ? 1 : 0)
    for (const { args, options } of writes) {
      expect(new Uint8Array(args as ArrayBuffer)).toEqual(image)
      expect(options).toMatchObject({ headers: { path: encodeURIComponent('/work/logo.png') } })
    }
  })

  test.each([
    ['/work/new/folder', '/work/new/folder/a.fig'],
    // The system knows where a Windows folder ends, whatever its alphabet.
    ['C:\\Работа\\Новая', 'C:\\Работа\\Новая\\макет.fig']
  ])('get the folder %s made for them', async (folder, file) => {
    const desktop = await fakeDesktop({ 'plugin:path|dirname': folder, 'plugin:fs|mkdir': null })
    await ensureTauriParentDirectory(file)
    expect(desktop.calls).toEqual([
      { command: 'plugin:path|dirname', args: { path: file } },
      { command: 'plugin:fs|mkdir', args: { path: folder, options: { recursive: true } } }
    ])
  })
})

describe('a file the desktop app watches', () => {
  async function watching(lastWrite: () => number) {
    const desktop = await fakeDesktop({ 'plugin:fs|watch': 7, 'plugin:resources|close': null })
    let reloads = 0
    const stop = await watchTauriFile('/work/a.fig', lastWrite, () => reloads++)
    const changed = (type: unknown) => {
      desktop.send({ type })
      return reloads
    }
    return { desktop, stop, changed }
  }

  test('is read again when another program changes it', async () => {
    const { desktop, stop, changed } = await watching(() => 0)
    expect(desktop.calls[0].args).toMatchObject({
      paths: ['/work/a.fig'],
      options: { delayMs: 500 }
    })
    expect(changed({ modify: { kind: 'data' } })).toBe(1)
    expect(changed({ access: { kind: 'open' } })).toBe(1)
    expect(changed('any')).toBe(1)
    expect(stop).not.toThrow()
  })

  test('is not when Kalka itself just wrote it', async () => {
    const { changed } = await watching(Date.now)
    expect(changed({ modify: { kind: 'data' } })).toBe(0)
  })
})
