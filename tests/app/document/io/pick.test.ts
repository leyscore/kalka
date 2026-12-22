import { afterEach, describe, expect, test } from 'bun:test'

import { pickSavePlace } from '@/app/document/io/pick'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  for (const name of ['window', 'prompt']) Reflect.deleteProperty(globalThis, name)
})

describe('choosing where to save', () => {
  test("offers both formats in the desktop's dialog, and takes the one the path names", async () => {
    let answer: string | null = '/work/Poster.kalka'
    await mockTauriIPC((command, args) => {
      expect([command, args]).toEqual([
        'plugin:dialog|save',
        {
          options: {
            defaultPath: 'Untitled.fig',
            filters: [
              { name: 'Figma file', extensions: ['fig'] },
              { name: 'Kalka file', extensions: ['kalka'] }
            ]
          }
        }
      ])
      return answer
    })
    expect(await pickSavePlace({ kind: 'none' })).toMatchObject({
      kind: 'file',
      format: 'kalka',
      path: '/work/Poster.kalka'
    })
    answer = null
    expect(await pickSavePlace({ kind: 'none' })).toBeNull()
  })

  test("stops at a cancelled browser's picker, without asking for a name next", async () => {
    let failure = new DOMException('The user aborted a request.', 'AbortError')
    let prompts = 0
    Object.assign(globalThis, {
      window: { showSaveFilePicker: () => Promise.reject(failure) },
      prompt: () => {
        prompts++
        return null
      }
    })
    expect(await pickSavePlace({ kind: 'none' })).toBeNull()
    failure = new DOMException('Not allowed here', 'SecurityError')
    await expect(pickSavePlace({ kind: 'none' })).rejects.toThrow('Not allowed here')
    expect(prompts).toBe(0)
  })

  test('asks for the name of a download where files cannot be written', async () => {
    const suggested: string[] = []
    Object.assign(globalThis, {
      prompt: (_: string, name: string) => {
        suggested.push(name)
        return 'Copy.kalka'
      }
    })
    const place = await pickSavePlace({ kind: 'download', format: 'fig', name: 'page.fig' })
    expect(place).toEqual({ kind: 'download', format: 'kalka', name: 'Copy.kalka' })
    await pickSavePlace({ kind: 'none' })
    expect(suggested).toEqual(['page.fig', 'Untitled.fig'])
  })
})
