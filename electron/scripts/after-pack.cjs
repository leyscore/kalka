// electron-builder's afterPack: flips Electron's fuses, then signs the macOS bundle. Fuses change
// the Electron binary, so they must be flipped before anything signs it; electron-builder's own
// `electronFuses` runs after this hook and would break the signature `./mac-sign.cjs` makes.
//
// - RunAsNode stays on: the bundled MCP server runs as `Kalka` with ELECTRON_RUN_AS_NODE, and so
//   do the commands one-click setup writes into MCP clients (src/handlers/mcp/bundled.ts).
// - NODE_OPTIONS and --inspect are refused, so nothing else runs code as Kalka through them.
// - The app loads only from app.asar, and on macOS that archive must match the hash
//   electron-builder wrote into Info.plist.
// - Cookies on disk are encrypted with the system's keys.
//
// On macOS it also drops SwiftShader, Chromium's software Vulkan. Every Mac Kalka supports draws
// with Metal, and Chromium no longer falls back to SwiftShader for WebGL unless a flag asks for it,
// which Kalka never passes; it was 16 MB of the bundle nobody ran.
//
// Two more things leave the macOS bundle, which is built for one processor at a time:
// - the other processor's half of the dictation helpers, and their symbols;
// - the browser's speech runtime (ONNX, 27 MB), when `whisper-cli` is there: dictation then
//   downloads a model for it instead (`firstModel` in `src/handlers/speech/index.ts`).
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const macSign = require('./mac-sign.cjs').default

const SWIFTSHADER = ['libvk_swiftshader.dylib', 'vk_swiftshader_icd.json']

const HELPERS = ['kalka-speech', 'whisper-cli', 'parakeet-cli']

/** electron-builder's `Arch` values, by the names Apple's tools use. */
const APPLE_ARCH = { 1: 'x86_64', 3: 'arm64' }

function dropSwiftShader(contents) {
  const libraries = path.join(
    contents,
    'Frameworks/Electron Framework.framework/Versions/A/Libraries'
  )
  for (const name of SWIFTSHADER) fs.rmSync(path.join(libraries, name), { force: true })
}

function thinHelpers(contents, arch) {
  if (!arch) return
  for (const name of HELPERS) {
    const helper = path.join(contents, 'Resources/native', name)
    if (!fs.existsSync(helper)) continue
    const archs = execFileSync('lipo', ['-archs', helper], { encoding: 'utf8' }).trim().split(/\s+/)
    if (archs.length > 1 && archs.includes(arch)) {
      execFileSync('lipo', [helper, '-thin', arch, '-output', helper])
    }
    execFileSync('strip', ['-x', helper])
    // Stripping voids the linker's signature, without which Apple silicon runs nothing.
    execFileSync('codesign', ['--force', '--sign', '-', helper])
  }
}

function dropBrowserSpeech(contents) {
  if (!fs.existsSync(path.join(contents, 'Resources/native/whisper-cli'))) return
  const assets = path.join(contents, 'Resources/renderer/assets')
  if (!fs.existsSync(assets)) return
  for (const name of fs.readdirSync(assets)) {
    if (/^ort-wasm-.*\.wasm$/.test(name)) fs.rmSync(path.join(assets, name))
  }
}

function lightenMac(context) {
  const out = context.appOutDir
  if (!out || !fs.existsSync(out)) return
  for (const app of fs.readdirSync(out).filter((name) => name.endsWith('.app'))) {
    const contents = path.join(out, app, 'Contents')
    dropSwiftShader(contents)
    thinHelpers(contents, APPLE_ARCH[context.arch])
    dropBrowserSpeech(contents)
  }
}

exports.default = async function afterPack(context) {
  const fuses = await context.packager.generateFuseConfig({
    runAsNode: true,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: context.electronPlatformName === 'darwin',
    onlyLoadAppFromAsar: true
  })
  if (context.electronPlatformName === 'darwin') lightenMac(context)
  await context.packager.addElectronFuses(context, fuses)
  await macSign(context)
}
