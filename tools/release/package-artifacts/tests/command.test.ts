import { expect, test } from 'bun:test'

import { CommandError, run, type RunOptions } from '#package-artifacts/command'

const script = (code: string, options: Partial<RunOptions> = {}) =>
  run([process.execPath, '--eval', code], { cwd: process.cwd(), ...options })

async function failureOf(running: Promise<unknown>): Promise<CommandError> {
  const reason = await running.then(
    () => 'it succeeded',
    (error: unknown) => error
  )
  if (reason instanceof CommandError) return reason
  throw new Error(`Expected a command error, got: ${String(reason)}`)
}

test('returns everything a program prints, even more than a pipe holds', async () => {
  const code = "process.stdout.write('x'.repeat(2 ** 18)); process.stderr.write('done')"
  const { stderr, stdout } = await script(code, { timeoutMs: 10_000 })
  expect(stdout).toHaveLength(2 ** 18)
  expect(stderr).toBe('done')
})

test('a failing program reports its exit code and output', async () => {
  const failure = await failureOf(script("console.error('broken'); process.exit(7)"))
  expect(failure).toMatchObject({ exitCode: 7, timedOut: false })
  expect(failure.output.stderr).toBe('broken\n')
  expect(failure.message).toEndWith('failed: exit code 7')
})

test('a slow program is killed and keeps what it printed', async () => {
  const failure = await failureOf(
    script("process.stdout.write('started'); setInterval(() => {}, 1000)", { timeoutMs: 700 })
  )
  expect(failure.timedOut).toBe(true)
  expect(failure.message).toEndWith('timed out after 700ms')
  expect(failure.output.stdout).toBe('started')
})

test('a missing program is an error', async () => {
  await expect(run(['/nonexistent/kalka'], { cwd: '/', timeoutMs: 1000 })).rejects.toThrow()
})
