/** OpenPencil's `master` on the day Kalka forked it, 9 October 2026. */
export const OPENPENCIL_COMMIT = '44625e02a46817c26f61f96b2c121386afd8a6ee'
const OPENPENCIL_REPOSITORY = 'https://github.com/open-pencil/open-pencil'
/** Keeps the fetched commit from garbage collection, so later runs read it without the network. */
const LOCAL_REF = 'refs/openpencil/fork'

async function git(cwd: string, args: string[]): Promise<boolean> {
  const child = Bun.spawn(['git', ...args], { cwd, stdout: 'ignore', stderr: 'ignore' })
  return (await child.exited) === 0
}

/**
 * Makes the pinned OpenPencil commit readable in this repository: one shallow fetch of the public
 * repository the first time, nothing afterwards. Git LFS objects are not fetched; they are not
 * source.
 */
export async function ensureUpstream(repoRoot: string): Promise<string> {
  if (await git(repoRoot, ['cat-file', '-e', `${OPENPENCIL_COMMIT}^{commit}`])) {
    return OPENPENCIL_COMMIT
  }
  const fetched = await git(repoRoot, [
    'fetch',
    '--no-tags',
    '--depth=1',
    OPENPENCIL_REPOSITORY,
    OPENPENCIL_COMMIT
  ])
  if (!fetched) throw new Error(`Could not fetch OpenPencil ${OPENPENCIL_COMMIT}`)
  await git(repoRoot, ['update-ref', LOCAL_REF, OPENPENCIL_COMMIT])
  return OPENPENCIL_COMMIT
}
