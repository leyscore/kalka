import { APP_VERSION } from '@/app/runtime/version'

/** The part of a version a companion shares with its app; undefined when it cannot be read. */
function release(version: string): string | undefined {
  return /^\d+\.\d+/.exec(version)?.[0]
}

/**
 * Whether an installed Kalka companion (MCP server, Harness) is from another release than this
 * app. One that reports no version predates `--version`, which the desktop app asks every
 * installed companion, so it is outdated too.
 */
export function isOutdatedCompanion(
  version: string | null | undefined,
  appVersion: string = APP_VERSION
): boolean {
  return !version || release(version) !== release(appVersion)
}

/** The command that replaces a global package with the package manager that installed it. */
export function globalInstallCommand(target: string, executablePath?: string | null): string {
  const installedByBun = /[\\/]\.bun[\\/]/.test(executablePath ?? '')
  return `${installedByBun ? 'bun add' : 'npm i'} -g ${target}`
}
