import { resolveCommand } from 'package-manager-detector/commands'
import { detect, getUserAgent } from 'package-manager-detector/detect'

async function findInstallCommand(version: string): Promise<string> {
  const target = `@kalka-design/mcp-http@${version}`
  const detected =
    getUserAgent() ??
    (
      await detect({
        strategies: ['install-metadata', 'lockfile', 'packageManager-field', 'devEngines-field']
      })
    )?.agent
  const install = detected && resolveCommand(detected, 'global', [target])
  return install ? [install.command, ...install.args].join(' ') : `npm install -g ${target}`
}

let found: Promise<string> | undefined

/** The command that installs this version globally, with the package manager in use here. */
export function installCommand(version: string): Promise<string> {
  found ??= findInstallCommand(version)
  return found
}
