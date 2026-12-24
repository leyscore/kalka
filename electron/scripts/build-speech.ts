/**
 * Builds the dictation helpers the app runs on speech models already on the computer, into
 * `native/bin` (shipped as `resources/native`):
 *
 * - `kalka-speech` (`native/speech/main.swift`), on a Mac: the speech model macOS 26 ships.
 *   It needs Xcode 26.
 * - `whisper-cli`, from whisper.cpp at a pinned release, everywhere: the Whisper models other
 *   dictation apps downloaded (`src/handlers/speech/installed.ts`). It needs git and CMake.
 * - `parakeet-cli`, from the same build: the Parakeet model Kalka offers to download
 *   (`src/handlers/speech/catalog.ts`).
 *
 * A helper that cannot build is left out with a warning: the chat then dictates with its own
 * model, which needs neither.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WHISPER_CPP = 'https://github.com/ggml-org/whisper.cpp'
const WHISPER_CPP_TAG = 'v1.9.6'

/**
 * The first macOS with the Accelerate functions whisper.cpp calls. Left out, CMake builds for the
 * macOS of the machine that packages, and the helpers start on no older one.
 */
const OLDEST_MACOS = '13.3'

const electron = join(dirname(fileURLToPath(import.meta.url)), '..')
const native = join(electron, 'native')
const outdir = join(native, 'bin')
const MAC_ARCHES = ['arm64', 'x86_64']

function run(command: string, args: string[], cwd = electron): boolean {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  return result.status === 0
}

async function buildSystemHelper(): Promise<void> {
  const output = join(outdir, 'kalka-speech')
  const slices = MAC_ARCHES.map((arch) => `${output}-${arch}`)
  const built = MAC_ARCHES.every((arch, index) =>
    run('xcrun', [
      'swiftc',
      '-O',
      '-target',
      `${arch}-apple-macos${OLDEST_MACOS}`,
      join(native, 'speech', 'main.swift'),
      '-o',
      slices[index] ?? output
    ])
  )
  const joined = built && run('lipo', ['-create', ...slices, '-output', output])
  for (const slice of slices) await rm(slice, { force: true })
  if (joined) console.log(`Built ${output}`)
  else {
    await rm(output, { force: true })
    console.warn('kalka-speech was not built (it needs Xcode 26): no macOS speech model.')
  }
}

async function buildWhisper(): Promise<void> {
  const source = join(native, 'whisper.cpp')
  const build = join(source, 'build')
  const cloned =
    existsSync(join(source, 'CMakeLists.txt')) ||
    run('git', [
      'clone',
      '--quiet',
      '--depth',
      '1',
      '--branch',
      WHISPER_CPP_TAG,
      WHISPER_CPP,
      source
    ])
  const configured =
    cloned &&
    run('cmake', [
      '-S',
      source,
      '-B',
      build,
      '-DCMAKE_BUILD_TYPE=Release',
      '-DBUILD_SHARED_LIBS=OFF',
      // One binary for every machine of the platform, not tuned to the one that builds it.
      '-DGGML_NATIVE=OFF',
      '-DWHISPER_BUILD_TESTS=OFF',
      '-DWHISPER_BUILD_SERVER=OFF',
      '-DWHISPER_SDL2=OFF',
      ...(process.platform === 'darwin'
        ? [
            '-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64',
            `-DCMAKE_OSX_DEPLOYMENT_TARGET=${OLDEST_MACOS}`
          ]
        : []),
      ...(process.platform === 'win32' ? ['-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : [])
    ])
  // whisper-cli runs Whisper models, parakeet-cli the Parakeet model Kalka offers to download.
  for (const target of ['whisper-cli', 'parakeet-cli']) {
    const built =
      configured &&
      run('cmake', ['--build', build, '--config', 'Release', '--target', target, '--parallel'])
    const file = process.platform === 'win32' ? `${target}.exe` : target
    const binary = [join(build, 'bin', file), join(build, 'bin', 'Release', file)].find((path) =>
      existsSync(path)
    )
    if (built && binary) {
      await copyFile(binary, join(outdir, file))
      console.log(`Built ${join(outdir, file)}`)
    } else {
      console.warn(`${target} was not built (it needs git and CMake): its models go unused.`)
    }
  }
}

await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })
if (process.platform === 'darwin') await buildSystemHelper()
await buildWhisper()
