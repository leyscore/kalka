import { run } from '@kalka/package-artifacts-tools'

const IDENTITY = {
  'user.name': 'CI test',
  'user.email': 'ci@example.invalid',
  'commit.gpgsign': 'false',
  'core.hooksPath': '/dev/null'
}

/** Runs Git in `cwd` with none of the settings of this machine that matter to commits. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
  const settings = Object.entries(IDENTITY).flatMap(([key, value]) => ['-c', `${key}=${value}`])
  return (await run(['git', ...settings, ...args], { cwd })).stdout.trim()
}

/** Commits everything in the folder, or nothing, and returns the commit. */
export async function commit(cwd: string, message: string): Promise<string> {
  await git(cwd, 'add', '--all')
  await git(cwd, 'commit', '--quiet', '--allow-empty', '--message', message)
  return git(cwd, 'rev-parse', 'HEAD')
}
