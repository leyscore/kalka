import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const manifest: unknown = JSON.parse(
  readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')
)
type AfterPack = (context: unknown) => Promise<void>
// A CommonJS hook, as electron-builder loads it: its `module.exports` is the import's default.
const hook = (await import(join(import.meta.dir, '..', 'scripts', 'after-pack.cjs'))) as {
  default: { default: AfterPack }
}
const afterPack = hook.default.default

/** The fuses `afterPack` flips for a platform, with packaging and signing stubbed out. */
async function fusesFor(
  electronPlatformName: string,
  appOutDir?: string
): Promise<Record<string, unknown>> {
  let asked: Record<string, unknown> = {}
  let flipped = false
  await afterPack({
    electronPlatformName,
    appOutDir,
    packager: {
      generateFuseConfig: async (options: Record<string, unknown>) => {
        asked = options
        return options
      },
      addElectronFuses: async () => {
        flipped = true
      }
    }
  })
  expect(flipped).toBe(true)
  return asked
}

describe('Electron fuses', () => {
  test('are flipped by the afterPack hook, before the bundle is signed', () => {
    expect(manifest).toMatchObject({ build: { afterPack: 'scripts/after-pack.cjs' } })
  })

  test('refuse NODE_OPTIONS and --inspect, and load the app only from its archive', async () => {
    const fuses = await fusesFor('linux')
    expect(fuses).toMatchObject({
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      onlyLoadAppFromAsar: true,
      enableCookieEncryption: true,
      enableEmbeddedAsarIntegrityValidation: false
    })
  })

  test('keep ELECTRON_RUN_AS_NODE, which the bundled MCP server runs with', async () => {
    expect((await fusesFor('win32')).runAsNode).toBe(true)
  })

  test('check the archive against its hash on macOS', async () => {
    // With a certificate named, the macOS signing step leaves the bundle to electron-builder.
    const named = process.env.CSC_NAME
    process.env.CSC_NAME = 'test'
    try {
      expect((await fusesFor('darwin')).enableEmbeddedAsarIntegrityValidation).toBe(true)
    } finally {
      if (named === undefined) delete process.env.CSC_NAME
      else process.env.CSC_NAME = named
    }
  })

  /** What is left of a packaged macOS app holding `files` once `afterPack` ran. */
  async function packedMac(files: string[]): Promise<string[]> {
    const out = mkdtempSync(join(tmpdir(), 'kalka-after-pack-'))
    const contents = join(out, 'Kalka.app', 'Contents')
    for (const file of files) {
      mkdirSync(dirname(join(contents, file)), { recursive: true })
      writeFileSync(join(contents, file), '')
    }
    const named = process.env.CSC_NAME
    process.env.CSC_NAME = 'test'
    try {
      await fusesFor('darwin', out)
      return files.filter((file) => existsSync(join(contents, file)))
    } finally {
      if (named === undefined) delete process.env.CSC_NAME
      else process.env.CSC_NAME = named
      rmSync(out, { recursive: true, force: true })
    }
  }

  test('leave SwiftShader out of the macOS bundle', async () => {
    const libraries = 'Frameworks/Electron Framework.framework/Versions/A/Libraries'
    expect(
      await packedMac([
        `${libraries}/libvk_swiftshader.dylib`,
        `${libraries}/vk_swiftshader_icd.json`,
        `${libraries}/libffmpeg.dylib`
      ])
    ).toEqual([`${libraries}/libffmpeg.dylib`])
  })

  test('leave the page’s speech runtime out of the macOS bundle only when whisper-cli replaces it', async () => {
    const runtime = 'Resources/renderer/assets/ort-wasm-simd-threaded.asyncify-abc.wasm'
    const canvas = 'Resources/renderer/canvaskit.wasm'
    const whisper = 'Resources/native/whisper-cli'
    expect(await packedMac([runtime, canvas])).toEqual([runtime, canvas])
    expect(await packedMac([runtime, canvas, whisper])).toEqual([canvas, whisper])
  })
})
