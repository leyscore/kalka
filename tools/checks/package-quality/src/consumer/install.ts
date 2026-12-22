import { run } from '@kalka/package-artifacts-tools'

/** Installs archives in an empty project, as someone who downloads the packages would. */
export async function installArchives(project: string, archives: string[]): Promise<void> {
  await run(['npm', 'init', '-y'], { cwd: project, timeoutMs: 60_000 })
  await run(['npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', ...archives], {
    cwd: project,
    timeoutMs: 120_000
  })
}
