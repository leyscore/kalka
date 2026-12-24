import { describe, expect, test } from 'bun:test'

import type { CanvasKit, TypefaceFontProvider } from 'canvaskit-wasm'

import { FontManager } from '#core/text/fonts'

const fontFile = (size: number) => new ArrayBuffer(size)

/** A manager drawing with a provider, and the fonts that provider was given. */
function drawing(manager = new FontManager()) {
  const registered: Array<[family: string, size: number]> = []
  const provider: Partial<TypefaceFontProvider> = {
    registerFont: (data, family) => {
      if (data instanceof ArrayBuffer) registered.push([family, data.byteLength])
    }
  }
  manager.attachProvider({} as CanvasKit, provider as TypefaceFontProvider)
  return { manager, provider: provider as TypefaceFontProvider, registered }
}

describe('loaded fonts', () => {
  test('are known by family and style', () => {
    const manager = new FontManager()
    expect(manager.isLoaded('Example')).toBe(false)
    const file = fontFile(8)
    manager.markLoaded('Example', 'Bold', file, 'local')
    expect(manager.isLoaded('Example')).toBe(true)
    expect(manager.isStyleLoaded('Example', 'Bold')).toBe(true)
    expect(manager.isStyleLoaded('Example', 'Regular')).toBe(false)
    expect(manager.loadedData('Example', 'Bold')).toBe(file)
    expect(manager.loadedFontSource('Example', 'Bold')).toBe('local')
  })

  test('go to every provider, the ones attached later too', () => {
    const first = drawing()
    const { manager } = first
    manager.markLoaded('One', 'Regular', fontFile(12))
    const second = drawing(manager)
    manager.markLoaded('Two', 'Regular', fontFile(16))
    expect(first.registered).toEqual([
      ['One', 12],
      ['Two', 16]
    ])
    expect(second.registered).toEqual(first.registered)

    manager.detachProvider(first.provider)
    expect(manager.provider()).toBe(second.provider)
    manager.detachProvider(second.provider)
    expect(manager.provider()).toBeNull()
  })

  test('start a new generation only when the fonts to draw with change', () => {
    const { manager, registered } = drawing()
    const file = fontFile(12)
    const attached = manager.generation()
    expect(attached).toBeGreaterThan(0)
    manager.markLoaded('Example', 'Regular', file)
    const loaded = manager.generation()
    expect(loaded).toBeGreaterThan(attached)
    manager.markLoaded('Example', 'Regular', file)
    expect(manager.generation()).toBe(loaded)
    // More characters of the same face.
    manager.markLoaded('Example', 'Regular', fontFile(20))
    expect(manager.generation()).toBeGreaterThan(loaded)
    expect(registered).toEqual([
      ['Example', 12],
      ['Example', 20]
    ])
  })
})

describe('loading a font', () => {
  test('takes the installed one before a kept download', async () => {
    const manager = new FontManager()
    let reads = 0
    manager.setHostFontLoader(() => Promise.resolve(fontFile(20)))
    manager.setDownloadedFontCache({
      read: () => {
        reads++
        return Promise.resolve(fontFile(16))
      },
      write: () => Promise.resolve()
    })
    expect((await manager.loadFont('Example', 'Regular'))?.byteLength).toBe(20)
    expect(reads).toBe(0)
  })

  test('takes a kept download without keeping it again', async () => {
    const { manager, registered } = drawing()
    const kept = fontFile(16)
    const writes: string[] = []
    manager.setDownloadedFontCache({
      read: (family, style) =>
        Promise.resolve(family === 'Example' && style === 'Regular' ? kept : null),
      write: (family) => {
        writes.push(family)
        return Promise.resolve()
      }
    })
    expect(await manager.loadFont('Example', 'Regular')).toBe(kept)
    expect(registered).toEqual([['Example', 16]])
    expect(writes).toEqual([])
  })

  test('downloads again for characters a kept download was not made for', async () => {
    const manager = new FontManager()
    const kept = fontFile(16)
    manager.setDownloadedFontCache({
      read: (_family, _style, characters) => Promise.resolve(characters === 'A' ? kept : null),
      write: () => Promise.resolve()
    })
    const requested: Array<string | undefined> = []
    manager.loadRemoteFont = (_family, _style, { characters } = {}) => {
      requested.push(characters)
      return Promise.resolve(kept)
    }
    expect(await manager.loadFont('Example', 'Regular', { characters: 'A' })).toBe(kept)
    expect(requested).toEqual([])
    await manager.loadFont('Example', 'Regular', { characters: 'B' })
    expect(requested).toHaveLength(1)
    expect(requested[0]).toContain('B')
  })

  test('stops the downloads of a fallback when it is no longer wanted', async () => {
    const manager = new FontManager()
    const abort = new AbortController()
    manager.loadRemoteFont = (_family, _style, { signal } = {}) => {
      queueMicrotask(() => abort.abort())
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason))
      })
    }
    const loading = manager.ensureFallbackPack(['cjk'], { characters: '字', signal: abort.signal })
    await expect(loading).rejects.toHaveProperty('name', 'AbortError')
  })

  test('has every Inter weight without the network', async () => {
    const { manager, registered } = drawing()
    manager.setWebFontFetch(() => Promise.reject(new Error('No network')))
    for (const style of ['Regular', 'ExtraBold']) {
      const file = await manager.loadFont('Inter', style)
      expect(file?.byteLength).toBeGreaterThan(100_000)
      expect(registered.at(-1)).toEqual(['Inter', file?.byteLength ?? 0])
    }
  })

  test('reads bundled files, and fails for one that does not exist', async () => {
    const manager = new FontManager()
    const file = await manager.fetchBundledFont('/Inter-Bold.ttf')
    const TRUETYPE = 0x00010000
    expect(new DataView(file).getUint32(0)).toBe(TRUETYPE)
    await expect(manager.fetchBundledFont('/Nonexistent-Font.ttf')).rejects.toThrow()
  })
})

test('layers wait for their fonts until told otherwise', () => {
  const manager = new FontManager()
  manager.blockNodesUntilFontsResolve(['first', 'second'])
  manager.unblockNodes(['first'])
  expect(['first', 'second', 'third'].map((id) => manager.isNodeBlocked(id))).toEqual([
    false,
    true,
    false
  ])
})
