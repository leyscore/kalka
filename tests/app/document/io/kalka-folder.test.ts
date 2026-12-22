import { afterEach, describe, expect, test } from 'bun:test'

import {
  keepUnchangedKalkaFiles,
  readKalkaArchive,
  writeKalkaFolder
} from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

import {
  finishInterruptedFolderSave,
  canHoldKalkaFolder,
  isKalkaFolderPath,
  readKalkaFolderAsFile,
  readKalkaFolderBeforeSave,
  writeKalkaFolderFiles
} from '@/app/document/io/kalka-folder'

import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
})

describe('Kalka folders on desktop', () => {
  test('saves into the folder, dropping pages it no longer has, and opens it again', async () => {
    const files = await memoryFileSystem({
      '/work/doc/pages/old-page.html': '<!doctype html><body></body>',
      '/work/doc/README.md': '# Notes'
    })
    const graph = new SceneGraph()
    graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Artboard', width: 320, height: 200 })
    await writeKalkaFolderFiles('/work/doc', await writeKalkaFolder(graph))

    expect(files.has('/work/doc/pages/old-page.html')).toBe(false)
    expect(files.has('/work/doc/README.md')).toBe(true)
    expect(files.has('/work/doc/project.json')).toBe(true)

    const file = await readKalkaFolderAsFile('/work/doc')
    expect(file.name).toBe('doc.kalka')
    const opened = readKalkaArchive(new Uint8Array(await file.arrayBuffer()))
    expect([...opened.getAllNodes()].map((node) => node.name)).toContain('Artboard')
  })

  test('a save keeps a page edited by hand that the document did not change', async () => {
    const files = await memoryFileSystem()
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('FRAME', page.id, { name: 'Artboard', width: 320, height: 200 })
    await writeKalkaFolderFiles('/work/doc', await writeKalkaFolder(graph))
    const pagePath = [...files.keys()].find((path) => path.startsWith('/work/doc/pages/'))
    if (!pagePath) throw new Error('No page')
    const edited = text(files, pagePath).replace('<body', '<!-- by hand -->\n<body')
    files.set(pagePath, new TextEncoder().encode(edited))

    const opened = readKalkaArchive(
      new Uint8Array(await (await readKalkaFolderAsFile('/work/doc')).arrayBuffer())
    )
    const written = await writeKalkaFolder(opened)
    const previous = await readKalkaFolderBeforeSave('/work/doc', written)
    const project = files.get('/work/doc/project.json')
    await writeKalkaFolderFiles('/work/doc', keepUnchangedKalkaFiles(opened, written, previous))

    expect(text(files, pagePath)).toBe(edited)
    // An unchanged file is left in place, not written again.
    expect(files.get('/work/doc/project.json')).toBe(project)
  })

  test('a save cut short before it is complete leaves the last save as it was', async () => {
    const files = await memoryFileSystem({
      '/work/doc/project.json': 'old project',
      '/work/doc/pages/home.html': 'old page',
      '/work/doc/.kalka-save/project.json': 'new project'
    })
    await finishInterruptedFolderSave('/work/doc')

    expect(text(files, '/work/doc/project.json')).toBe('old project')
    expect(text(files, '/work/doc/pages/home.html')).toBe('old page')
    expect([...files.keys()].some((path) => path.includes('.kalka-save'))).toBe(false)
  })

  test('a save cut short once all of it was written is finished when the folder opens', async () => {
    const files = await memoryFileSystem({
      '/work/doc/project.json': 'old project',
      '/work/doc/pages/home.html': 'old page',
      '/work/doc/pages/gone.html': 'old page',
      '/work/doc/.kalka-save/project.json': 'new project',
      '/work/doc/.kalka-save/pages/home.html': 'new page',
      '/work/doc/.kalka-save/.complete': JSON.stringify({
        files: ['project.json', 'pages/home.html']
      })
    })
    await finishInterruptedFolderSave('/work/doc')

    expect(text(files, '/work/doc/project.json')).toBe('new project')
    expect(text(files, '/work/doc/pages/home.html')).toBe('new page')
    expect(files.has('/work/doc/pages/gone.html')).toBe(false)
    expect([...files.keys()].some((path) => path.includes('.kalka-save'))).toBe(false)
  })

  test('opening the folder during a save waits for the save to end', async () => {
    const files = await memoryFileSystem({ '/work/doc/project.json': 'old project' })
    const graph = new SceneGraph()
    graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Artboard', width: 320, height: 200 })
    const open = async () => {
      await finishInterruptedFolderSave('/work/doc')
      return readKalkaFolderAsFile('/work/doc')
    }
    let opening: Promise<File> | undefined
    const set = files.set.bind(files)
    files.set = (path, value) => {
      // The folder opens as soon as the save writes its first file.
      if (path.includes('/.kalka-save/')) opening ??= open()
      return set(path, value)
    }
    await writeKalkaFolderFiles('/work/doc', await writeKalkaFolder(graph))
    const opened = await opening
    if (!opened) throw new Error('Not opened')

    const saved = readKalkaArchive(new Uint8Array(await opened.arrayBuffer()))
    expect([...saved.getAllNodes()].map((node) => node.name)).toContain('Artboard')
    expect([...files.keys()].some((path) => path.includes('.kalka-save'))).toBe(false)
  })

  test('a folder whose name ends in .kalka is a folder once read', async () => {
    await memoryFileSystem()
    await writeKalkaFolderFiles('/work/made.kalka', await writeKalkaFolder(new SceneGraph()))
    await readKalkaFolderAsFile('/work/made.kalka')
    expect(isKalkaFolderPath('/work/made.kalka')).toBe(true)
    expect(isKalkaFolderPath('/work/file.kalka')).toBe(false)
  })

  test('saving writes every file before it replaces any', async () => {
    const files = await memoryFileSystem({
      '/work/doc/project.json': 'old project'
    })
    const order: string[] = []
    const set = files.set.bind(files)
    files.set = (path, value) => {
      order.push(path)
      return set(path, value)
    }
    const graph = new SceneGraph()
    graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Artboard', width: 320, height: 200 })
    await writeKalkaFolderFiles('/work/doc', await writeKalkaFolder(graph))

    const firstInPlace = order.findIndex((path) => !path.includes('/.kalka-save/'))
    const lastStaged = order.findLastIndex((path) => path.includes('/.kalka-save/'))
    expect(firstInPlace).toBeGreaterThan(lastStaged)
  })
})

function text(files: Map<string, Uint8Array>, path: string): string {
  return new TextDecoder().decode(files.get(path))
}
describe('canHoldKalkaFolder', () => {
  test('takes a folder that does not exist yet', async () => {
    await memoryFileSystem({ '/home/Downloads/photo.png': 'x' })
    expect(await canHoldKalkaFolder('/home/Downloads/Landing')).toBe(true)
  })

  test('takes a folder that already holds a Kalka document', async () => {
    await memoryFileSystem({ '/home/Landing/project.json': '{}', '/home/Landing/pages/a.html': '' })
    expect(await canHoldKalkaFolder('/home/Landing')).toBe(true)
  })

  test('takes a folder whose only files are hidden', async () => {
    await memoryFileSystem({ '/home/Landing/.DS_Store': '' })
    expect(await canHoldKalkaFolder('/home/Landing')).toBe(true)
  })

  test('refuses a folder holding other files, such as Downloads', async () => {
    await memoryFileSystem({ '/home/Downloads/photo.png': 'x', '/home/Downloads/app.dmg': 'x' })
    expect(await canHoldKalkaFolder('/home/Downloads')).toBe(false)
  })
})
