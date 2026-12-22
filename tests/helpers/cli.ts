import { cliSourcePath } from './paths'

/** Runs `kalka` with `args`, with the same Bun as the tests: another one may be on the PATH. */
export async function runKalkaCLI(args: string[]) {
  const command = [process.execPath, cliSourcePath('index.ts'), ...args]
  const cli = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr] = await Promise.all(
    [cli.stdout, cli.stderr].map(async (said) => (await new Response(said).text()).trim())
  )
  return { stdout, stderr, exitCode: await cli.exited }
}
