import { APP_VERSION } from '@/app/runtime/version'

/** The part of a version a companion shares with its app; undefined when it cannot be read. */
function release(version: string): string | undefined {
  return /^\d+\.\d+/.exec(version)?.[0]
}

/**
 * A companion has to come from the same release as the app. The desktop app reads its version with
 * `--version`; companions too old to have that option give nothing, which counts as outdated.
 */
export function isOutdatedCompanion(version: string | null = null, app = APP_VERSION): boolean {
  return version ? release(version) !== release(app) : true
}

/**
 * Updates a package with Bun when its path shows that Bun installed it, and with npm otherwise.
 * Using the other one would leave two copies.
 */
export function globalInstallCommand(target: string, executablePath?: string | null): string {
  const installedByBun = /[\\/]\.bun[\\/]/.test(executablePath ?? '')
  return `${installedByBun ? 'bun add' : 'npm i'} -g ${target}`
}
