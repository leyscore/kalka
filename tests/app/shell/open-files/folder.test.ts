import { afterEach, describe, expect, test } from 'bun:test'

import { holdsProject } from '@/app/shell/open-files/path'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

/** Folders on the disk, each with what is in it; a name that ends in `/` is a folder. */
async function disk(folders: Record<string, string[]>) {
  await mockTauriIPC((command, args) => {
    expect(command).toBe('plugin:fs|read_dir')
    const path = args && typeof args === 'object' && 'path' in args ? String(args.path) : ''
    return (folders[path] ?? []).map((entry) => ({
      name: entry.replace('/', ''),
      isDirectory: entry.endsWith('/'),
      isFile: !entry.endsWith('/'),
      isSymlink: false
    }))
  })
}

describe('whether a folder holds a project to open', () => {
  test('a Kalka folder does, also when a crash cut its first save short', async () => {
    await disk({ '/work': ['project.json', 'pages/'], '/cut': ['.kalka-save/'] })
    expect(await holdsProject('/work')).toBe(true)
    expect(await holdsProject('/cut')).toBe(true)
  })

  test('an unpacked Claude Design project does, also one folder down', async () => {
    const project = ['canvas.json', 'Home.dc.html']
    await disk({ '/design': project, '/up': ['site/'], '/up/site': project })
    expect(await holdsProject('/design')).toBe(true)
    expect(await holdsProject('/up')).toBe(true)
  })

  test('a folder of code or an empty one does not', async () => {
    await disk({
      '/code': ['package.json', 'apps/', 'node_modules/', '.git/', 'src/'],
      '/code/src': ['main.ts'],
      // Nx names its files so.
      '/code/apps': ['project.json'],
      '/code/node_modules': ['project.json'],
      '/code/.git': ['project.json']
    })
    expect(await holdsProject('/code')).toBe(false)
    expect(await holdsProject('/empty')).toBe(false)
  })
})
